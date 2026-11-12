#!/usr/bin/env bash
# Copy the config of this repository to the home of the live machine.
#
#   ukc/push-home.sh            copy
#   ukc/push-home.sh --dry-run  list what would go, touch nothing
#
# The entrypoint seeds /home/agent from the image on the first boot only, and
# a new image does not change the root volume. So without this script, a
# change to AGENTS.md, rules/, skills/, agents/, shell/, or bin/ never gets to
# the machine. install.sh runs it in its "Remote dev" step.
#
# What goes:
#   the kit home that build-kit.sh writes, the same files the seed copies,
#   with ~/.aws/config, and with commit signing off in the work git config
#   skills/  to ~/.claude/skills
#   agents/  to ~/.claude/agents
#   the git name and email of the Mac, which sbx writes in a sandbox and
#   nothing writes here
#   the github.com host keys from ~/.ssh/known_hosts
#   git over HTTPS to GitHub, with the gh token as the credential
#
# The repository is the source. ~/.claude/rules, ~/.claude/skills,
# ~/.claude/agents, and ~/.local/share/ghost-in-the-shell are replaced as a
# whole, so a file deleted here is deleted there. A skill that `skills add`
# put on the machine goes too.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"

dry=0
[[ "${1:-}" == --dry-run ]] && dry=1

kit_home="$repo_dir/sbx-kit/files/home"
remote_home=/home/agent

if [[ $dry -eq 0 ]]; then
  "$repo_dir/build-kit.sh" >/dev/null
fi

stage="$(mktemp -d "${TMPDIR:-/tmp}/push-home.XXXXXX")"
trap 'rm -rf "$stage"' EXIT

home="$stage/home"
mkdir -p "$home/.claude"
cp -R "$kit_home/." "$home/"
cp -R "$repo_dir/skills" "$home/.claude/skills"
cp -R "$repo_dir/agents" "$home/.claude/agents"

# The machine does not sign commits. A bb thread has no ssh agent, and no
# person is there to unlock a key, so if gpgsign is on, each commit from a
# thread fails. The work repositories do not require a signature. The rest of
# the work config stays, so that git on the machine can still verify a commit
# that the Mac signed.
work_config="$home/.gitconfig-unikraft"
if [[ -f "$work_config" ]]; then
  git config --file "$work_config" commit.gpgsign false
  git config --file "$work_config" tag.gpgsign false
fi

# The identity follows the Mac: the name and email of ~/.gitconfig, and the
# user keys of the work config for the paths that the kit's includeIf
# selects. The signing half of the work config is in .gitconfig-unikraft.
mac_work_config="$HOME/.gitconfig-unikraft"
identity="$home/.gitconfig-identity"
: > "$identity"
{ git config --file "$HOME/.gitconfig" --get-regexp '^user\.(name|email)$' || true; } | while read -r key value; do
  git config --file "$identity" "$key" "$value"
done
work_pattern="$(git config --file "$kit_home/.gitconfig-ghost-in-the-shell" --name-only --get-regexp '^includeif\..*\.path$' 2>/dev/null | head -1 || true)"
if [[ -n "$work_pattern" && -f "$mac_work_config" ]]; then
  work_identity="$home/.gitconfig-unikraft-identity"
  : > "$work_identity"
  { git config --file "$mac_work_config" --get-regexp '^user\.(name|email)$' || true; } | while read -r key value; do
    git config --file "$work_identity" "$key" "$value"
  done
  work_pattern="${work_pattern#includeif.}"
  git config --file "$identity" "includeIf.${work_pattern%.path}.path" "$remote_home/.gitconfig-unikraft-identity"
fi

ssh-keygen -F github.com | grep -v '^#' > "$stage/github_known_hosts" || true

if [[ $dry -eq 1 ]]; then
  printf 'would copy to %s:%s\n' "$UKC_SSH_ALIAS" "$remote_home"
  (cd "$home" && find . -type f | sort | sed 's|^\./|  ~/|')
  exit 0
fi

# The apply script travels in the same stream, because ssh carries only one
# input. It replaces the files only after the whole stream is unpacked.
cat > "$stage/apply.sh" <<'APPLY'
set -eu
new="$1"
rm -rf ~/.claude/rules ~/.claude/skills ~/.claude/agents ~/.local/share/ghost-in-the-shell
cp -a "$new/." ~/

mkdir -p ~/.local/bin ~/.terminfo
install -m 0755 ~/.local/share/ghost-in-the-shell/bin/* ~/.local/bin/
for f in ~/.local/share/ghost-in-the-shell/terminfo/*.terminfo; do
  [ -f "$f" ] && tic -x -o ~/.terminfo "$f" 2>/dev/null
done
sh ~/.local/lib/ghost-in-the-shell/settings.sh
# The seed ran once, so a tool that the kit adds later is installed here.
sh ~/.local/lib/ghost-in-the-shell/aws.sh

install -d -m 0700 ~/.ssh
touch ~/.ssh/known_hosts
while IFS= read -r line; do
  grep -qxF "$line" ~/.ssh/known_hosts || printf '%s\n' "$line" >> ~/.ssh/known_hosts
done < "$(dirname "$0")/github_known_hosts"

# A bb thread has no ssh agent, and the ssh key of the machine has a
# passphrase. So git goes to GitHub over HTTPS, and the gh credential helper
# gives the token of `gh auth login`. Before that login, setup-git fails, and
# a later push-home.sh adds the helper.
if command -v gh >/dev/null; then
  gh config set git_protocol https
  gh auth setup-git 2>/dev/null || true
fi
git config --global --unset-all url.https://github.com/.insteadOf || true
git config --global --add url.https://github.com/.insteadOf git@github.com:
git config --global --add url.https://github.com/.insteadOf ssh://git@github.com/

for path in ~/.gitconfig-ghost-in-the-shell ~/.gitconfig-identity; do
  git config --global --get-all include.path | grep -qxF "$path" ||
    git config --global --add include.path "$path"
done
APPLY

# bsdtar on the Mac adds AppleDouble files and xattr headers, and GNU tar on
# the machine warns about each one.
COPYFILE_DISABLE=1 tar -C "$stage" --no-xattrs --no-mac-metadata -cf - . |
  ssh -o BatchMode=yes "$UKC_SSH_ALIAS" \
    'set -e; mkdir -p ~/.ukc; d=$(mktemp -d ~/.ukc/push-home.XXXXXX); trap "rm -rf $d" EXIT; tar -C "$d" -xf -; sh "$d/apply.sh" "$d/home"'

printf 'pushed to %s: CLAUDE.md, %s rules, %s skills, %s agents, the kit files, the git identity, the github.com host keys, git over HTTPS\n' \
  "$UKC_SSH_ALIAS" \
  "$(find "$home/.claude/rules" -name '*.md' | wc -l | tr -d ' ')" \
  "$(find "$home/.claude/skills" -mindepth 1 -maxdepth 1 -type d | wc -l | tr -d ' ')" \
  "$(find "$home/.claude/agents" -name '*.md' | wc -l | tr -d ' ')"
