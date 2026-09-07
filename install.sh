#!/usr/bin/env bash
# Link this repository into the places agent tools look, then push the skills
# into the Docker Sandboxes store.
#
#   ./install.sh            apply
#   ./install.sh --dry-run  print what would change, touch nothing
#
# Idempotent. Run it again after you add a skill or a rule.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DRY=0
[[ "${1:-}" == "--dry-run" ]] && DRY=1

STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP="$HOME/.agents/skills-backup-$STAMP"

info() { printf '  %s\n' "$*"; }
step() { printf '\n\033[1m%s\033[0m\n' "$*"; }
run() {
  if [[ $DRY -eq 1 ]]; then
    printf '  would run: %s\n' "$*"
  else
    "$@"
  fi
}

if [[ $DRY -eq 1 ]]; then
  printf '\033[1mDRY RUN\033[0m nothing is written\n'
fi

# ---------------------------------------------------------------------------
# 1. Skills
#
# Two sets live here. `skills/` holds the ones I wrote or vendored and edit by
# hand. `.claude/skills/` and `.agents/skills/` hold third-party ones the
# skills.sh CLI installed, pinned in skills-lock.json.
#
# Both sets link into ~/.agents/skills, because that is the first directory
# `sbx skills import` scans, and it follows a top-level symlink to a directory.
# ~/.claude/skills then mirrors it the way the skills CLI does, so Claude Code
# picks the skills up in every project.
# ---------------------------------------------------------------------------
step "Skills"
run mkdir -p "$HOME/.agents/skills" "$HOME/.claude/skills"

# Upstream skills ship a manifest per agent under <skill>/agents/. I use Claude
# only, and Claude reads the SKILL.md frontmatter instead, so those files are
# inert here. `skills update` restores them, so prune on every run.
# This targets the yaml manifests by name. It never touches SKILL.md or a
# reference file.
for stale in $(find "$REPO/.claude/skills" "$REPO/.agents/skills" -path '*/agents/*' -name '*.yaml' 2>/dev/null); do
  info "prune ${stale#$REPO/}"
  run rm -f "$stale"
done
if [[ $DRY -eq 0 ]]; then
  find "$REPO/.claude/skills" "$REPO/.agents/skills" -type d -name agents -empty -delete 2>/dev/null || true
fi

declare -a SOURCES=()
for root in "$REPO/skills" "$REPO/.agents/skills" "$REPO/.claude/skills"; do
  [[ -d "$root" ]] || continue
  for dir in "$root"/*/; do
    [[ -f "${dir}SKILL.md" ]] || continue
    SOURCES+=("${dir%/}")
  done
done

declare -a SEEN=()
seen() { local n; for n in ${SEEN[@]+"${SEEN[@]}"}; do [[ "$n" == "$1" ]] && return 0; done; return 1; }

for src in ${SOURCES[@]+"${SOURCES[@]}"}; do
  name="$(basename "$src")"

  # `skills/` wins over `.agents/skills/`, which wins over `.claude/skills/`.
  # This also collapses .claude/skills/nub, which is a symlink to the .agents copy.
  if seen "$name"; then
    info "skip $name (already linked from a higher-priority source)"
    continue
  fi
  SEEN+=("$name")

  target="$HOME/.agents/skills/$name"

  if [[ -L "$target" ]]; then
    current="$(readlink "$target")"
    if [[ "$current" == "$src" ]]; then
      info "ok   $name"
    else
      info "move $name (was a link to $current)"
      run rm -f "$target"
      run ln -s "$src" "$target"
    fi
  elif [[ -e "$target" ]]; then
    # A real directory somebody installed globally. Never delete it outright,
    # because it is the only copy. Move it aside, then link.
    info "back up $name -> ${BACKUP/#$HOME/~}/$name"
    run mkdir -p "$BACKUP"
    run mv "$target" "$BACKUP/$name"
    run ln -s "$src" "$target"
  else
    info "link $name"
    run ln -s "$src" "$target"
  fi

  # Mirror into ~/.claude/skills as a relative link, matching the skills CLI.
  mirror="$HOME/.claude/skills/$name"
  if [[ -L "$mirror" ]]; then
    [[ "$(readlink "$mirror")" == "../../.agents/skills/$name" ]] || {
      run rm -f "$mirror"
      run ln -s "../../.agents/skills/$name" "$mirror"
    }
  elif [[ -e "$mirror" ]]; then
    info "back up ~/.claude/skills/$name"
    run mkdir -p "$BACKUP"
    run mv "$mirror" "$BACKUP/claude-$name"
    run ln -s "../../.agents/skills/$name" "$mirror"
  else
    run ln -s "../../.agents/skills/$name" "$mirror"
  fi
done

# ---------------------------------------------------------------------------
# 2. Rules
#
# A plugin cannot carry rules, so a symlink is the only way to share them.
# ~/.claude/rules loads in every project, and a rule with `paths:` frontmatter
# loads only when Claude reads a matching file.
# ---------------------------------------------------------------------------
step "Rules"
run mkdir -p "$HOME/.claude/rules"
rules_link="$HOME/.claude/rules/agent-memory"
if [[ -L "$rules_link" && "$(readlink "$rules_link")" == "$REPO/rules" ]]; then
  info "ok   ~/.claude/rules/agent-memory"
elif [[ -e "$rules_link" ]]; then
  info "replace ~/.claude/rules/agent-memory"
  run rm -rf "$rules_link"
  run ln -s "$REPO/rules" "$rules_link"
else
  info "link ~/.claude/rules/agent-memory -> rules/"
  run ln -s "$REPO/rules" "$rules_link"
fi

# ---------------------------------------------------------------------------
# 3. Subagents
#
# ~/.claude/agents holds user-level subagents, available in every project.
# sbx carries no agents at all, so a subagent never reaches a sandbox.
# ---------------------------------------------------------------------------
step "Subagents"
run mkdir -p "$HOME/.claude/agents"
for src in "$REPO"/agents/*.md; do
  [[ -f "$src" ]] || continue
  name="$(basename "$src")"
  link="$HOME/.claude/agents/$name"
  if [[ -L "$link" && "$(readlink "$link")" == "$src" ]]; then
    info "ok   $name"
  elif [[ -e "$link" ]]; then
    info "back up ~/.claude/agents/$name"
    run mkdir -p "$BACKUP"
    run mv "$link" "$BACKUP/agent-$name"
    run ln -s "$src" "$link"
  else
    info "link $name"
    run ln -s "$src" "$link"
  fi
done

# ---------------------------------------------------------------------------
# 4. Commit attribution
#
# The settings switch stops Claude Code adding its own trailer. AGENTS.md and
# the committing skill cover the agents that do not read this file.
#
# `commit` and `pr` must be the empty string, not `false`. Claude Code types
# them as the attribution text, and an empty string means "no text". A boolean
# is off-schema: a user settings file passes it through and it happens to read
# as falsy, but /etc/claude-code/managed-settings.json rejects the whole block
# ("Failed schema validation"), and the internal check for "the user turned
# this off" tests `commit === ""`. `sessionUrl` is a real boolean.
# ---------------------------------------------------------------------------
step "Commit attribution"
settings="$HOME/.claude/settings.json"
want='{"commit":"","pr":"","sessionUrl":false}'
if [[ -f "$settings" ]] && [[ "$(jq -cS '.attribution // empty' "$settings")" == "$(jq -cS . <<<"$want")" ]]; then
  info "ok   attribution already off"
else
  info "set  empty attribution.commit/pr and sessionUrl = false in ~/.claude/settings.json"
  if [[ $DRY -eq 0 ]]; then
    if [[ -f "$settings" ]]; then
      cp "$settings" "$settings.bak-$STAMP"
      info "backed up to ~/.claude/settings.json.bak-$STAMP"
    else
      echo '{}' > "$settings"
    fi
    tmp="$(mktemp)"
    jq --argjson a "$want" '.attribution = $a' "$settings" > "$tmp"
    mv "$tmp" "$settings"
  fi
fi

# ---------------------------------------------------------------------------
# 4b. Commit signing
#
# The rule itself is not mine to write. Signing decides who is accountable for
# a commit, and `user.signingkey` is git identity, so this step only reports
# what the resolved configuration says. build-kit.sh carries the same rule into
# a sandbox, and it reads this configuration to do it, so a missing piece here
# is a missing signature there.
# ---------------------------------------------------------------------------
step "Commit signing"
work_config="$HOME/.gitconfig-unikraft"
if [[ ! -f "$work_config" ]]; then
  info "none $work_config does not exist, so a sandbox signs nothing"
else
  for key in commit.gpgsign tag.gpgsign; do
    if [[ "$(git config --file "$work_config" --get "$key" 2>/dev/null)" == "true" ]]; then
      info "ok   $key = true"
    else
      info "warn $key is not true in ${work_config/#$HOME/~}"
    fi
  done
  signers="$(git config --file "$work_config" --get gpg.ssh.allowedSignersFile 2>/dev/null || true)"
  if [[ -n "$signers" && -f "${signers/#\~/$HOME}" ]]; then
    info "ok   allowed signers file exists"
  else
    info "warn gpg.ssh.allowedSignersFile is unset or missing, so %G? prints N for your own commits"
  fi
fi

# ---------------------------------------------------------------------------
# 5. Docker Sandboxes
#
# sbx carries skills only. It cannot carry rules, AGENTS.md, or settings, so
# anything a sandbox must obey belongs in a skill, or in the project's own
# committed CLAUDE.md. See templates/project/CLAUDE.md.
# ---------------------------------------------------------------------------
step "Docker Sandboxes"
if command -v sbx >/dev/null 2>&1; then
  if [[ $DRY -eq 1 ]]; then
    info "would rebuild sbx-kit/ from AGENTS.md and rules/"
    sbx skills import --dry-run 2>&1 | sed 's/^/  /' || true
  else
    # The kit carries what the skills store cannot: CLAUDE.md and the rules.
    # Rebuild it here so it cannot drift from AGENTS.md or rules/.
    "$REPO/build-kit.sh" 2>&1 | sed 's/^/  /' || info "kit build failed"
    sbx skills import --force 2>&1 | sed 's/^/  /' || info "sbx import failed; run 'sbx skills import' by hand"
    info ""
    info "For a sandbox that also gets CLAUDE.md and the rules:"
    info "  sbx run --kit $REPO/sbx-kit claude ."
    info "Or add the kit to an existing sandbox (it recreates the container):"
    info "  sbx kit add <sandbox> $REPO/sbx-kit"
  fi
else
  info "sbx not installed, skipping"
fi

step "Done"
info "Verify with: /context and /skills inside Claude Code, and 'sbx skills ls'."
if [[ -d "$BACKUP" ]]; then
  info "Backups: ${BACKUP/#$HOME/~}"
fi
