#!/usr/bin/env bash
# Generate an sbx mixin kit from AGENTS.md and rules/, so a sandbox gets the
# context that `sbx skills import` cannot carry.
#
#   ./build-kit.sh
#   sbx run --kit ~/github/aabedraba/agent-memory/sbx-kit claude .
#
# Why this exists: sbx carries skills and the mounted workspace, nothing else.
# ~/.claude/rules and ~/.claude/CLAUDE.md are host-only. Committing them to a
# work repository needs approval I do not have, so a kit injects them per
# sandbox instead, from outside the repository.
#
# spec.yaml is written as JSON on purpose. YAML is a superset of JSON, the sbx
# parser accepts it, and it removes every indentation and escaping bug that
# hand-built YAML heredocs produce.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT="$REPO/sbx-kit"
SANDBOX_HOME="/home/agent"   # verified: `sbx exec <name> -- sh -lc 'echo $HOME'`

mkdir -p "$OUT"

# One InitFile per rule, written to the sandbox's user-level rules directory.
# A rule keeps its `paths:` frontmatter, so a path-scoped rule still loads only
# when the agent reads a matching file.
files_json="$(
  for f in "$REPO"/rules/*.md; do
    [[ -f "$f" ]] || continue
    jq -n --arg path "$SANDBOX_HOME/.claude/rules/$(basename "$f")" \
          --rawfile content "$f" \
          '{path: $path, content: $content, mode: "0644"}'
  done | jq -s .
)"

# The attribution setting cannot go in as an InitFile. sbx owns
# ~/.claude/settings.json: the claude agent spec rewrites the whole file at
# create time, with the theme, the model, and the bypassPermissions flags. A
# kit file at that path either loses to that write or replaces those flags. So
# a command merges one key into whatever sbx wrote. The jq merge is idempotent,
# and it runs in two places:
#
#   install  runs after the agent spec's seed and finishes before the agent
#            starts, so the first session in a new sandbox is covered.
#   startup  runs on every container start, in case a start re-seeds the file.
#
# /etc/claude-code/managed-settings.json also works, with the same content and
# a root command. This merge keeps the setting in one place, and it leaves the
# sandbox free to change it.
#
# `commit` and `pr` must be the empty string, not `false`. See install.sh for
# the reason: a boolean is off-schema, and managed settings reject the block.
ATTRIBUTION_MERGE=$(cat <<'SH'
set -e
d=/home/agent/.claude
f="$d/settings.json"
mkdir -p "$d"
[ -s "$f" ] || printf '{}' > "$f"
t="$d/.settings.json.kit"
jq '. + {attribution: {commit: "", pr: "", sessionUrl: false}}' "$f" > "$t"
mv "$t" "$f"
SH
)

# Each command runs twice, as install and as startup, from one script.
commands_json="$(jq -n --arg s "$ATTRIBUTION_MERGE" \
  '[{description: "Turn off commit, PR, and session URL attribution", script: $s}]')"

# Commit signing in a sandbox. sbx writes the container's ~/.gitconfig with the
# resolved identity for the workspace, and it writes no signing keys, so a
# commit made in a sandbox carries no signature. Two facts make the host rule
# transferable. The ssh agent is forwarded and holds the key, verified with
# `sbx exec <name> -- ssh-add -l`. A bind-mounted workspace keeps its host path
# inside the container, so the host's own `includeIf` pattern still selects the
# work repositories once the `~` in it becomes the absolute host home.
#
# `user.signingkey` is a literal `key::<public key>` and not a path, because
# the container has no ~/.ssh. git then asks the forwarded agent to sign.
#
# The work config itself is not copied. It carries the work email, which sbx
# already resolves per workspace, and copying it would fight that.
WORK_INCLUDE_TARGET="$HOME/.gitconfig-unikraft"
SIGNING_PUBKEY="$HOME/.ssh/id_ed25519.pub"
# git lowercases a section name, so the key comes back as `includeif.`, and it
# stores the value as written, which keeps the `~`. Expand both before you
# compare them or the match fails.
work_pattern=""
if [[ -f "$HOME/.gitconfig" ]]; then
  while read -r name; do
    value="$(git config --file "$HOME/.gitconfig" --get "$name")"
    [[ "${value//\~\//$HOME/}" == "$WORK_INCLUDE_TARGET" ]] || continue
    work_pattern="${name#includeif.}"
    work_pattern="${work_pattern%.path}"
    work_pattern="${work_pattern//\~\//$HOME/}"
    break
  done < <(git config --file "$HOME/.gitconfig" --name-only --get-regexp '^includeif\..*\.path$' || true)
fi

signing_files_json="[]"
if [[ -n "$work_pattern" && -f "$SIGNING_PUBKEY" ]]; then
  sandbox_work_config="$SANDBOX_HOME/$(basename "$WORK_INCLUDE_TARGET")"
  signing_files_json="$(
    jq -n --arg path "$sandbox_work_config" \
          --arg key "key::$(awk '{print $1" "$2}' "$SIGNING_PUBKEY")" \
          '[{
             path: $path,
             content: "[commit]\n\tgpgsign = true\n[tag]\n\tgpgsign = true\n[gpg]\n\tformat = ssh\n[user]\n\tsigningkey = \($key)\n",
             mode: "0644"
           }]'
  )"
  commands_json="$(
    jq --arg script "git config --global 'includeIf.${work_pattern}.path' '$sandbox_work_config'" \
       '. + [{description: "Sign commits and tags in a work repository", script: $script}]' \
       <<<"$commands_json"
  )"
else
  printf 'skip signing: no work includeIf in ~/.gitconfig, or no %s\n' "$SIGNING_PUBKEY" >&2
fi

# AGENTS.md goes in as ~/.claude/CLAUDE.md, not through the spec's
# `agentInstructions` field. Both exist, but only this one is verified: an
# injected file is visible with `sbx exec`, and `agentInstructions` left nothing
# on disk in either a shell or a claude sandbox, so it presumably reaches the
# agent at launch. Using both would risk loading the text twice.
jq -n \
  --arg claudemd "$SANDBOX_HOME/.claude/CLAUDE.md" \
  --rawfile instructions "$REPO/AGENTS.md" \
  --argjson files "$files_json" \
  --argjson signing "$signing_files_json" \
  --argjson commands "$commands_json" \
  '{
     schemaVersion: "2",
     kind: "mixin",
     name: "agent-memory",
     version: "0.1.0",
     description: "Always-on instructions and path-scoped rules that the skills store cannot carry.",
     setup: {
       files: ([{path: $claudemd, content: $instructions, mode: "0644"}] + $files + $signing),
       install: ($commands | map({command: .script, user: "agent", description: .description})),
       startup: ($commands | map({command: ["sh", "-c", .script], user: "agent", description: .description}))
     }
   }' > "$OUT/spec.yaml"

printf 'wrote %s\n' "${OUT#$REPO/}/spec.yaml"
jq -r '.setup.files[] | "  \(.path)"' "$OUT/spec.yaml"
jq -r '.setup | (.install[], .startup[]) | "  command: \(.description)"' "$OUT/spec.yaml"

sbx kit validate "$OUT"
