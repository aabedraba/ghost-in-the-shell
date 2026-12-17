#!/usr/bin/env bash
# Link this repository into the places agent tools look, then push the config
# to the remote dev machine.
#
#   ./install.sh            apply
#   ./install.sh --dry-run  print what would change, touch nothing
#
# The script is idempotent. Run it again after you add a skill or a rule.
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

# `skills/` holds every skill that this repository distributes. skills-lock.json
# pins the third-party skills, and it is the only boundary between them and
# mine. `.claude/skills/` holds the skills about this repository. Claude Code
# loads them only in this directory, so nothing links them out.
#
# Each skill links into ~/.agents/skills, the store of the skills CLI, and
# ~/.claude/skills mirrors that store. The link lives in the global store and
# points here, so `skills add` still finds the paths it expects.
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

# Land: a project-scoped `skills add` writes the files into
# .claude/skills/<name>. Without an agent flag, it writes them into
# .agents/skills/<name> and links .claude/skills/<name> to that path. The CLI
# has no flag for another path. So each name in the repository lock moves into
# skills/ and replaces the copy there. `git diff` then shows what changed
# upstream.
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

# Adopt: a global `skills add` writes a real directory into the global store,
# and only this machine has it. The directory moves into skills/, and the link
# step below links it back, so a clone on a second machine gets the skill too.
# If the machine lock holds the name, the skill came from upstream, and its pin
# joins skills-lock.json below.
LOCAL_SKILLS="$HOME/.agents/local-skills"
declare -a ADOPTED=()
for store in "$HOME/.agents/skills" "$HOME/.claude/skills"; do
  [[ -d "$store" ]] || continue
  for dir in "$store"/*/; do
    dir="${dir%/}"
    # A link already points into this repository. Only a real directory is new.
    [[ -L "$dir" ]] && continue
    [[ -f "$dir/SKILL.md" ]] || continue
    name="$(basename "$dir")"
    [[ -e "$REPO/skills/$name" || -e "$REPO/.claude/skills/$name" ]] && continue
    if [[ -f "$LOCAL_SKILLS" ]] && grep -qxF "$name" "$LOCAL_SKILLS"; then
      info "local $name (named in ~/.agents/local-skills)"
      continue
    fi
    info "adopt $name -> skills/$name (was ${store/#$HOME/~} only)"
    run mv "$dir" "$REPO/skills/$name"
    ADOPTED+=("$name")
  done
done

# A global `skills add` records a third-party skill in the machine lock only,
# but a fresh clone restores from skills-lock.json. So each pinned or adopted
# skill takes its entry from the machine lock. A skill that the repository lock
# does not name is mine, whatever the machine lock says, because a vendored
# skill keeps its upstream name.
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

# Upstream skills ship a manifest for each agent under <skill>/agents/. Claude
# reads the SKILL.md frontmatter instead, so these files are inert here. A new
# install restores them, so the prune runs each time.
for stale in $(find "$REPO/skills" "$REPO/.claude/skills" -path '*/agents/*' -name '*.yaml' 2>/dev/null); do
  info "prune ${stale#$REPO/}"
  run rm -f "$stale"
done
if [[ $DRY -eq 0 ]]; then
  find "$REPO/skills" "$REPO/.claude/skills" -type d -name agents -empty -delete 2>/dev/null || true
fi

# A skill under .claude/skills loads here only and never enters the global
# store. A name in the lock is a landing that a dry run did not move, so this
# report skips it.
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
    # A real directory here can be the only copy of a global install, so move
    # it aside and never delete it.
    info "back up $name -> ${BACKUP/#$HOME/~}/$name"
    run mkdir -p "$BACKUP"
    run mv "$target" "$BACKUP/$name"
    run ln -s "$src" "$target"
  else
    info "link $name"
    run ln -s "$src" "$target"
  fi

  # The skills CLI makes the mirror a relative link, so this step does too.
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

# Sweep: a dead link into this repository keeps a deleted skill listed in
# /skills. Only a link that this script or the skills CLI made goes. ~/.agents
# comes first, because the ~/.claude mirror points at it. A name that skills/
# still holds is not dead, because the link step above re-points it. That check
# also makes a dry run report the same result as the apply.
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

# A plugin cannot carry rules, so a symlink is the only way to share them.
# ~/.claude/rules loads in every project. A rule with `paths:` frontmatter
# loads only when Claude reads a matching file.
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

# AGENTS.md covers the agents that do not read the attribution setting.
#
# `commit` and `pr` must be the empty string, not `false`. Claude Code types
# them as the attribution text, and its "turned off" check is `commit === ""`.
# /etc/claude-code/managed-settings.json rejects the whole block if it holds a
# boolean there. `sessionUrl` is a real boolean.
#
# Claude Code deletes transcripts after 30 days by default, with no message.
# The minimum of cleanupPeriodDays is 1, so 36500 days is the way to keep them.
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

step "Claude Code hooks"
if [[ $DRY -eq 1 ]]; then
  "$REPO/host/claude-hooks/install.sh" --dry-run
else
  "$REPO/host/claude-hooks/install.sh"
fi

# Each entry is "<plugin>@<marketplace> <marketplace source>". A third-party
# plugin cannot live in skills/, because its subagents and skills call each
# other by the plugin prefix. So the plugin installs whole from its
# marketplace. Claude Code turns off auto-update for a third-party
# marketplace, so the version stays where the first install put it until
# `claude plugin update <plugin>@<marketplace>`.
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

# Signing decides who is accountable for a commit, and `user.signingkey` is
# git identity. So this step only reports the resolved configuration and never
# writes it. ukc/build-home.sh reads the same configuration to give the remote
# dev machine the work includeIf and the signers file.
step "Commit signing"
work_config="$HOME/.gitconfig-unikraft"
if [[ ! -f "$work_config" ]]; then
  info "none $work_config does not exist"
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

# The git hooks run bb-plugins/install.sh after each pull, so a plugin that
# arrives in a pull gets into bb with no other step. The hooks are links, so a
# change to githooks/ needs no new run of this script.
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

# The Unikraft Cloud machine copies its home from the image on the first boot
# only, so each later change needs a push. ukc/README.md tells how to make the
# machine.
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

# The bb server runs on the remote dev machine, so each `bb` command here runs
# there over ssh. Outside a bb thread, `bb` on the Mac talks to the retired
# local server, which answers 410. A `path:` plugin loads from the same path on
# the machine, because mutagen syncs this repository there. Mutagen does not
# sync node_modules, because it holds native code for macOS. Without
# node_modules, the server cannot rebuild the plugin UI, so this step runs
# `nub install` on the machine.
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
info "Verify with: /context and /skills inside Claude Code."
if [[ -d "$BACKUP" ]]; then
  info "Backups: ${BACKUP/#$HOME/~}"
fi
