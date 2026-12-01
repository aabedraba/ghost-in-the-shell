#!/usr/bin/env bash
# Link this repository into the places agent tools look, then push the skills
# into the Docker Sandboxes store and the config to the remote dev machine.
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
# `skills/` holds every skill this repository distributes: the ones I wrote or
# vendored, and the third-party ones that skills-lock.json pins. The lock is
# the only boundary between the two. `.claude/skills/` holds the skills about
# this repository itself. Claude Code loads that path when it opens this
# directory, and nothing links it out.
#
# Every skill in `skills/` links into ~/.agents/skills, because that is the
# first directory `sbx skills import` scans, and it follows a top-level symlink
# to a directory. ~/.claude/skills then mirrors it the way the skills CLI does,
# so Claude Code picks the skills up in every project.
#
# The link always lives in the global store and points here. The repository is
# the source. That keeps ~/.agents/skills and ~/.claude/skills in the place the
# skills CLI expects, so `skills add` still works.
# ---------------------------------------------------------------------------
step "Skills"
run mkdir -p "$HOME/.agents/skills" "$HOME/.claude/skills"

MACHINE_LOCK="$HOME/.agents/.skill-lock.json"
REPO_LOCK="$REPO/skills-lock.json"

in_lock() { # in_lock <lockfile> <name>
  [[ -f "$1" ]] || return 1
  jq -e --arg n "$2" '.skills | has($n)' "$1" >/dev/null 2>&1
}

in_list() { # in_list <name> <items...>
  local want="$1" n
  shift
  for n in "$@"; do [[ "$n" == "$want" ]] && return 0; done
  return 1
}

# Land: the CLI-to-repository direction.
#
# A project-scoped `skills add` writes the pin into skills-lock.json and the
# files into .claude/skills/<name>. Without an agent flag it writes them into
# .agents/skills/<name> and links .claude/skills/<name> to that. The CLI has no
# flag for another path. So a name the repository lock holds moves from either
# path into skills/, and it replaces the copy there. An update arrives the same
# way, and `git diff` then shows what changed upstream.
for root in "$REPO/.claude/skills" "$REPO/.agents/skills"; do
  [[ -d "$root" ]] || continue
  for dir in "$root"/*/; do
    dir="${dir%/}"
    name="$(basename "$dir")"
    in_lock "$REPO_LOCK" "$name" || continue
    if [[ -L "$dir" ]]; then
      info "drop ${dir#$REPO/} (a link the skills CLI made)"
      run rm -f "$dir"
      continue
    fi
    [[ -f "$dir/SKILL.md" ]] || continue
    info "land $name -> skills/$name (was ${dir#$REPO/})"
    run rm -rf "$REPO/skills/$name"
    run mv "$dir" "$REPO/skills/$name"
  done
done
if [[ $DRY -eq 0 && -d "$REPO/.agents" ]]; then
  find "$REPO/.agents" -type d -empty -delete 2>/dev/null || true
fi

# Adopt: the machine-to-repository direction.
#
# A global `skills add` writes a new skill as a real directory in the global
# store, and nothing carried it back here, so it lived on one machine only.
# This step moves such a directory into skills/. The link step below then links
# it back, so the round trip closes and a second machine gets the skill from a
# clone. A name the machine lock holds came from upstream, so its pin joins
# skills-lock.json below.
declare -a ADOPTED=()
for store in "$HOME/.agents/skills" "$HOME/.claude/skills"; do
  [[ -d "$store" ]] || continue
  for dir in "$store"/*/; do
    dir="${dir%/}"
    # A symlink already resolves into this repository. Only a real directory is new.
    [[ -L "$dir" ]] && continue
    [[ -f "$dir/SKILL.md" ]] || continue
    name="$(basename "$dir")"
    [[ -e "$REPO/skills/$name" || -e "$REPO/.claude/skills/$name" ]] && continue
    info "adopt $name -> skills/$name (was ${store/#$HOME/~} only)"
    run mv "$dir" "$REPO/skills/$name"
    ADOPTED+=("$name")
  done
done

# Carry the pin forward. A global `skills add` records a third-party skill in
# the machine lock only, and skills-lock.json is what a fresh clone restores
# from. So every pinned skill, and every adopted skill the machine lock knows,
# takes its entry from the machine lock. An entry the machine lock has never
# seen survives untouched. A skill the repository lock does not name is mine,
# whatever the machine lock says, because a vendored skill keeps its old name.
declare -a THEIRS=()
for dir in "$REPO"/skills/*/; do
  [[ -f "${dir}SKILL.md" ]] || continue
  name="$(basename "${dir%/}")"
  if in_lock "$REPO_LOCK" "$name" || in_list "$name" ${ADOPTED[@]+"${ADOPTED[@]}"}; then
    in_lock "$MACHINE_LOCK" "$name" && THEIRS+=("$name")
  fi
done

if [[ ${#THEIRS[@]} -gt 0 ]]; then
  names="$(printf '%s\n' "${THEIRS[@]}" | jq -R . | jq -sc .)"
  merged="$(mktemp)"
  jq -s --argjson names "$names" '
    .[0] as $repo | .[1] as $machine |
    $repo | .skills = (
      $repo.skills
      + ($machine.skills
         | with_entries(select(.key | IN($names[])))
         | with_entries(.value |= (
             {source, sourceType, sourceUrl, skillPath, skillFolderHash}
             | with_entries(select(.value != null)))))
      | to_entries | sort_by(.key) | from_entries)
  ' "$REPO_LOCK" "$MACHINE_LOCK" > "$merged"
  if cmp -s "$merged" "$REPO_LOCK"; then
    info "ok   skills-lock.json"
    rm -f "$merged"
  else
    info "pin  skills-lock.json picks up $(jq -r '.skills | keys | length' "$merged") skills"
    if [[ $DRY -eq 1 ]]; then
      rm -f "$merged"
    else
      mv "$merged" "$REPO_LOCK"
    fi
  fi
fi

# Upstream skills ship a manifest per agent under <skill>/agents/. I use Claude
# only, and Claude reads the SKILL.md frontmatter instead, so those files are
# inert here. A new install restores them, so prune on every run.
# This targets the yaml manifests by name. It never touches SKILL.md or a
# reference file.
for stale in $(find "$REPO/skills" "$REPO/.claude/skills" -path '*/agents/*' -name '*.yaml' 2>/dev/null); do
  info "prune ${stale#$REPO/}"
  run rm -f "$stale"
done
if [[ $DRY -eq 0 ]]; then
  find "$REPO/skills" "$REPO/.claude/skills" -type d -name agents -empty -delete 2>/dev/null || true
fi

# A skill under .claude/skills is about this repository. Its location is the
# whole rule: it loads here and never enters the global store. A name the lock
# holds is a landing that a dry run did not move, so it is not reported here.
for dir in "$REPO"/.claude/skills/*/; do
  [[ -f "${dir}SKILL.md" ]] || continue
  name="$(basename "${dir%/}")"
  in_lock "$REPO_LOCK" "$name" && continue
  info "hold $name in this repository only"
done

for src in "$REPO"/skills/*/; do
  src="${src%/}"
  [[ -f "$src/SKILL.md" ]] || continue
  name="$(basename "$src")"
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

# Sweep: a link into this repository whose skill no longer exists is dead. A
# deleted skill would otherwise stay listed in /skills and in the sbx store.
# Only a link this script or the skills CLI made is touched. ~/.agents comes
# first, because the ~/.claude mirror points at it and dies with it. A name
# that skills/ still holds is not dead, because the link step above re-points
# it, and a dry run has to read the same way as the apply.
for store in "$HOME/.agents/skills" "$HOME/.claude/skills"; do
  for link in "$store"/*; do
    [[ -L "$link" && ! -e "$link" ]] || continue
    [[ -f "$REPO/skills/$(basename "$link")/SKILL.md" ]] && continue
    raw="$(readlink "$link")"
    [[ "$raw" == "$REPO/"* || "$raw" == ../../.agents/skills/* ]] || continue
    info "sweep ${link/#$HOME/~} (dead link to $raw)"
    run rm -f "$link"
  done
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
rules_link="$HOME/.claude/rules/ghost-in-the-shell"
if [[ -L "$rules_link" && "$(readlink "$rules_link")" == "$REPO/rules" ]]; then
  info "ok   ~/.claude/rules/ghost-in-the-shell"
elif [[ -L "$rules_link" || -e "$rules_link" ]]; then
  info "replace ~/.claude/rules/ghost-in-the-shell"
  run rm -rf "$rules_link"
  run ln -s "$REPO/rules" "$rules_link"
else
  info "link ~/.claude/rules/ghost-in-the-shell -> rules/"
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
  elif [[ -L "$link" ]]; then
    info "move $name (was a link to $(readlink "$link"))"
    run rm -f "$link"
    run ln -s "$src" "$link"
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
# 4. Commit attribution and transcript retention
#
# The settings switch stops Claude Code adding its own trailer. AGENTS.md
# covers the agents that do not read this setting.
#
# `commit` and `pr` must be the empty string, not `false`. Claude Code types
# them as the attribution text, and an empty string means "no text". A boolean
# is off-schema: a user settings file passes it through and it happens to read
# as falsy, but /etc/claude-code/managed-settings.json rejects the whole block
# ("Failed schema validation"), and the internal check for "the user turned
# this off" tests `commit === ""`. `sessionUrl` is a real boolean.
#
# Claude Code deletes transcripts after 30 days by default, with no message.
# The minimum value of cleanupPeriodDays is 1 and `0` fails validation, so
# 36500 days is the way to keep them.
# ---------------------------------------------------------------------------
step "Commit attribution and transcript retention"
settings="$HOME/.claude/settings.json"
want='{"attribution":{"commit":"","pr":"","sessionUrl":false},"cleanupPeriodDays":36500}'
if [[ -f "$settings" ]] && [[ "$(jq -cS '{attribution, cleanupPeriodDays}' "$settings")" == "$(jq -cS . <<<"$want")" ]]; then
  info "ok   attribution already off, transcripts kept for 36500 days"
else
  info "set  empty attribution.commit/pr, sessionUrl = false, cleanupPeriodDays = 36500 in ~/.claude/settings.json"
  if [[ $DRY -eq 0 ]]; then
    if [[ -f "$settings" ]]; then
      cp "$settings" "$settings.bak-$STAMP"
      info "backed up to ~/.claude/settings.json.bak-$STAMP"
    else
      echo '{}' > "$settings"
    fi
    tmp="$(mktemp)"
    jq --argjson w "$want" '. + $w' "$settings" > "$tmp"
    mv "$tmp" "$settings"
  fi
fi

# ---------------------------------------------------------------------------
# 4a. Claude Code plugins
#
# Each entry is "<plugin>@<marketplace> <marketplace source>". A third-party
# plugin cannot live in skills/, because it brings subagents and skills that
# call each other by the plugin prefix, such as /pstack:no-comments and the
# comment-sicko subagent. So the plugin installs whole from its marketplace.
# Claude Code turns off auto-update for a third-party marketplace, so the
# version stays where the first install put it until
# `claude plugin update <plugin>@<marketplace>`.
# ---------------------------------------------------------------------------
step "Claude Code plugins"
plugins=(
  "pstack@cursor-plugins cursor/plugins"
)
if ! command -v claude >/dev/null 2>&1; then
  info "skip: claude is not on PATH"
else
  for entry in "${plugins[@]}"; do
    id="${entry%% *}"
    market="${entry#* }"
    if [[ -f "$settings" ]] && jq -e --arg id "$id" '.enabledPlugins[$id] == true' "$settings" >/dev/null; then
      info "ok   $id"
    else
      info "install $id from $market"
      run claude plugin marketplace add "$market" >/dev/null \
        && run claude plugin install "$id" --scope user --yes >/dev/null \
        || info "warn: install of $id failed"
    fi
  done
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
  # ~/.gitconfig includes the work file, so a key in ~/.gitconfig applies to
  # the work repositories too.
  signers="$(git config --file "$work_config" --get gpg.ssh.allowedSignersFile 2>/dev/null || true)"
  if [[ -z "$signers" ]]; then
    signers="$(git config --file "$HOME/.gitconfig" --get gpg.ssh.allowedSignersFile 2>/dev/null || true)"
  fi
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

# `sbx skills import` has no quiet flag, and two of its messages are true on
# every run. `--force` replaces each skill that the store holds, and
# ~/.claude/skills mirrors ~/.agents/skills, so sbx finds each name a second
# time. A message about a dead link stays, because it names a link to remove.
# sed does the filter because grep exits 1 when it prints no line, and that
# would read as an import failure.
sbx_import_output() {
  sed -E \
    -e '/^ *Warning: skill "[^"]*" already exists in the store and will be overwritten\.$/d' \
    -e '/^ *Replacing skill "[^"]*"$/d' \
    -e '/^ *Warning: skipping skill "[^"]*" from .*: already imported from an earlier source$/d' \
    -e 's/^/  /'
}

if command -v sbx >/dev/null 2>&1; then
  if [[ $DRY -eq 1 ]]; then
    info "would rebuild sbx-kit/ from AGENTS.md and rules/"
    sbx skills import --dry-run 2>&1 | sbx_import_output || true
  else
    # The kit carries what the skills store cannot: CLAUDE.md and the rules.
    # Rebuild it here so it cannot drift from AGENTS.md or rules/.
    "$REPO/build-kit.sh" 2>&1 | sed 's/^/  /' || info "kit build failed"
    sbx skills import --force 2>&1 | sbx_import_output || info "sbx import failed; run 'sbx skills import' by hand"
  fi

  # `sbx env create` and `sbx env run` with no PATH merge ~/.sbxenv.yaml under
  # every project, so the kit reaches each sandbox with no --kit flag. sbx
  # resolves a relative kit path against this file, so the path is absolute.
  #
  # The file declares no `workspace:`. sbx rejects that key in a user-level
  # file, because the file merges under every project and a workspace names one
  # directory. So a sandbox from this layer alone mounts nothing, and the
  # project declares its own workspace: copy templates/project/sbxenv.yaml into
  # the project root.
  #
  # The marker line says install.sh owns the file. A file without it is yours,
  # and install.sh leaves it alone.
  sbxenv="$HOME/.sbxenv.yaml"
  marker="# Written by ghost-in-the-shell/install.sh. Remove this line to keep your own edits."
  # The repository had the name agent-memory before. A file with that marker
  # holds a kit path that does not exist now, so install.sh must rewrite it.
  old_marker="# Written by agent-memory/install.sh. Remove this line to keep your own edits."
  want="$(printf '%s\n' "$marker" \
    'schemaVersion: "1"' \
    'agent: claude' \
    'kits:' \
    "  - $REPO/sbx-kit")"
  if [[ -f "$sbxenv" ]] && ! grep -qxF -e "$marker" -e "$old_marker" "$sbxenv"; then
    info "keep ~/.sbxenv.yaml: it is not ours. Add this entry under kits: to get the kit:"
    info "  - $REPO/sbx-kit"
  elif [[ -f "$sbxenv" && "$(cat "$sbxenv")" == "$want" ]]; then
    info "ok   ~/.sbxenv.yaml"
  else
    info "write ~/.sbxenv.yaml, so that 'sbx env run' adds the kit in every project"
    if [[ $DRY -eq 1 ]]; then
      printf '%s\n' "$want" | sed 's/^/    /'
    else
      [[ -f "$sbxenv" ]] && cp "$sbxenv" "$sbxenv.bak-$STAMP"
      printf '%s\n' "$want" > "$sbxenv"
    fi
  fi

  info ""
  info "For a sandbox that also gets CLAUDE.md and the rules, give the project a"
  info "workspace file, then run 'sbx env run' in it with no PATH:"
  info "  cp $REPO/templates/project/sbxenv.yaml <project>/sbxenv.yaml"
  info "Or name the kit on one sandbox:"
  info "  sbx run --kit $REPO/sbx-kit claude ."
  info "Or add the kit to an existing sandbox (it recreates the container):"
  info "  sbx kit add <sandbox> $REPO/sbx-kit"
else
  info "sbx not installed, skipping"
fi

# ---------------------------------------------------------------------------
# 5b. bb plugins
#
# bb-plugins/install.sh installs each plugin folder into bb. The git hooks run
# it again after each pull, so a plugin that arrives in a pull is in bb with no
# other step. The hooks are links, so a change to githooks/ needs no new run.
# ---------------------------------------------------------------------------
step "bb plugins"
hooks_dir="$(git -C "$REPO" rev-parse --git-common-dir)/hooks"
[[ "$hooks_dir" == /* ]] || hooks_dir="$REPO/$hooks_dir"
if [[ -n "$(git -C "$REPO" config --get core.hooksPath || true)" ]]; then
  info "skip hooks: core.hooksPath is set, so git does not read $hooks_dir"
else
  for src in "$REPO"/githooks/*; do
    name="$(basename "$src")"
    link="$hooks_dir/$name"
    if [[ -L "$link" && "$(readlink "$link")" == "$src" ]]; then
      info "ok   .git/hooks/$name"
    elif [[ -e "$link" || -L "$link" ]]; then
      info "back up .git/hooks/$name -> ${BACKUP/#$HOME/~}/hook-$name"
      run mkdir -p "$BACKUP"
      run mv "$link" "$BACKUP/hook-$name"
      run ln -s "$src" "$link"
    else
      info "link .git/hooks/$name"
      run ln -s "$src" "$link"
    fi
  done
fi
if [[ $DRY -eq 1 ]]; then
  "$REPO/bb-plugins/install.sh" --dry-run
else
  "$REPO/bb-plugins/install.sh"
fi

# ---------------------------------------------------------------------------
# 6. Remote dev
#
# The Unikraft Cloud machine gets its home from the image on the first boot
# only, so each later change must be pushed. ukc/README.md tells how the
# machine is made. A Mac without the ssh alias skips this step.
# ---------------------------------------------------------------------------
step "Remote dev"
remote_alias="$(source "$REPO/ukc/common.sh" && printf '%s' "$UKC_SSH_ALIAS")"
remote_ok=0
if ! ssh -o BatchMode=yes -o ConnectTimeout=10 "$remote_alias" true >/dev/null 2>&1; then
  info "skip: 'ssh $remote_alias' does not connect"
elif [[ $DRY -eq 1 ]]; then
  remote_ok=1
  info "would push $("$REPO/ukc/push-home.sh" --dry-run | grep -c '^  ~/') files to $remote_alias"
else
  remote_ok=1
  "$REPO/ukc/push-home.sh" 2>&1 | sed 's/^/  /' || info "push failed; run ukc/push-home.sh by hand"
fi

# ---------------------------------------------------------------------------
# 7. bb plugins
#
# The bb server runs on the remote dev machine, so every plugin runs there.
# Each `bb` command here runs on the machine over ssh. Outside a bb thread,
# `bb` on the Mac talks to the old local server, which answers 410. A `path:`
# plugin loads from the same path on the machine, and mutagen syncs this
# repository to it.
# Mutagen does not sync node_modules, because it holds native code for macOS.
# Without node_modules, the server cannot rebuild the UI of the plugin.
#
# So for each plugin in bb-plugins/, and for each `path:` plugin the server
# already has, this step runs `nub install` on the machine. A plugin that had
# no node_modules gets a reload. A plugin in bb-plugins/ that the server does
# not have gets installed.
# ---------------------------------------------------------------------------
step "bb plugins"
remote_bb() { ssh -n -o BatchMode=yes "$remote_alias" bb "$(printf '%q ' "$@")"; }
if [[ $remote_ok -eq 0 ]]; then
  info "skip: 'ssh $remote_alias' does not connect"
elif ! plugins_json="$(remote_bb plugin list --json 2>/dev/null)"; then
  info "skip: 'bb plugin list' failed"
else
  # Each line is "<dir><TAB><id>". Bash 3.2 on macOS has no associative arrays.
  installed="$(jq -r '.plugins[] | select(.source | startswith("path:"))
                      | "\(.source | ltrimstr("path:"))\t\(.id)"' <<<"$plugins_json")"
  dirs=()
  while IFS= read -r dir; do
    [[ -n "$dir" ]] && dirs+=("$dir")
  done < <({
    cut -f1 <<<"$installed"
    for dir in "$REPO"/bb-plugins/*/; do
      [[ -f "$dir/package.json" ]] && printf '%s\n' "${dir%/}"
    done
  } | sort -u)

  # The machine prints one "<state> <dir>" line for each folder.
  remote_script='for d in "$@"; do
    if [ ! -f "$d/package.json" ]; then echo "absent $d"; continue; fi
    state=current; [ -d "$d/node_modules" ] || state=fresh
    if [ "$DRY" = 1 ]; then echo "$state $d"; continue; fi
    if (cd "$d" && nub install >/dev/null 2>&1); then echo "$state $d"; else echo "failed $d"; fi
  done'
  while read -r state dir; do
    id="$(awk -F'\t' -v d="$dir" '$1 == d { print $2 }' <<<"$installed")"
    case "$state" in
      absent)
        info "skip: ${dir/#$HOME/~} is not on $remote_alias yet; wait for mutagen" ;;
      failed)
        info "warn: nub install failed in ${dir/#$HOME/~} on $remote_alias" ;;
      fresh|current)
        if [[ -z "$id" ]]; then
          [[ $DRY -eq 1 ]] && info "would nub install in ${dir/#$HOME/~}"
          run remote_bb plugin install "$dir" --yes </dev/null 2>&1 | sed 's/^/  /' \
            || info "warn: bb plugin install ${dir/#$HOME/~} failed"
        elif [[ "$state" == fresh ]]; then
          [[ $DRY -eq 1 ]] && info "would nub install in ${dir/#$HOME/~}"
          run remote_bb plugin reload "$id" </dev/null 2>&1 | sed 's/^/  /' \
            || info "warn: bb plugin reload $id failed"
        fi ;;
    esac
  done < <(ssh -n -o BatchMode=yes "$remote_alias" "DRY=$DRY sh -c '$remote_script' sh $(printf '%q ' "${dirs[@]}")")
  info "${#dirs[@]} path plugins checked"
fi

step "Done"
info "Verify with: /context and /skills inside Claude Code, and 'sbx skills ls'."
if [[ -d "$BACKUP" ]]; then
  info "Backups: ${BACKUP/#$HOME/~}"
fi
