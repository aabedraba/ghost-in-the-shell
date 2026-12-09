#!/usr/bin/env bash
# Fill the generated half of ukc/home, the /home/agent of remote-dev.
#
#   ukc/build-home.sh
#
# The dotfiles in ukc/home and the scripts under ukc/home/.local/lib are
# written by hand. This script writes only what must track another source:
#
#   .claude/CLAUDE.md          a copy of AGENTS.md
#   .claude/rules/*.md         copies of rules/
#   .gitconfig-unikraft        the signing config, with the public key of the Mac
#   .gitconfig-ghost-in-the-shell    the includeIf that selects the work repositories,
#                                    and the pull, push, and init habits of the Mac
#   .config/ghost-in-the-shell/allowed_signers   the signers file of the Mac
#   .config/ghost-in-the-shell/common.zsh   a copy of shell/common.zsh
#   .local/share/ghost-in-the-shell/terminfo/  the terminfo entries of the Mac
#   .aws/config                 a copy of the AWS profiles of the Mac
#
# ukc/build.sh puts ukc/home in the image as the seed of /home/agent, and
# ukc/push-home.sh copies it to the live machine.
set -euo pipefail

UKC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(dirname "$UKC")"
OUT_HOME="$UKC/home"

# A rule keeps its `paths:` frontmatter, so a path-scoped rule still loads only
# when the agent reads a matching file.
rm -rf "$OUT_HOME/.claude/rules"
mkdir -p "$OUT_HOME/.claude/rules"
cp "$REPO/AGENTS.md" "$OUT_HOME/.claude/CLAUDE.md"
cp "$REPO"/rules/*.md "$OUT_HOME/.claude/rules/"

# mutagen syncs a repository to the same absolute path on the machine, so the
# `includeIf` pattern of the Mac still selects the work repositories once the
# `~` in it becomes the absolute home of the Mac.
#
# `user.signingkey` is a literal `key::<public key>` and not a path, because
# the machine has no copy of the key. push-home.sh turns signing off on the
# machine, and keeps the signers file so that git there can verify a commit.
#
# The work config itself is not copied. push-home.sh copies only its user keys.
WORK_INCLUDE_TARGET="$HOME/.gitconfig-unikraft"
SIGNING_PUBKEY="$HOME/.ssh/id_ed25519.pub"
REMOTE_WORK_CONFIG="/home/agent/$(basename "$WORK_INCLUDE_TARGET")"

# git lowercases a section name, so the key comes back as `includeif.`. git
# stores the value as written, with the `~`, so the compare must expand it.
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

rm -f "$OUT_HOME/.gitconfig-unikraft" "$OUT_HOME/.gitconfig-ghost-in-the-shell"
mkdir -p "$OUT_HOME/.config/ghost-in-the-shell"
rm -f "$OUT_HOME/.config/ghost-in-the-shell/allowed_signers"

# The habits that are not about identity follow the Mac. git reads them from
# / so that no repository config takes part, and a system value such as the
# init.defaultBranch of the Apple git comes along.
for name in init.defaultBranch pull.rebase push.autoSetupRemote; do
  value="$(cd / && git config --get "$name" || true)"
  if [[ -n "$value" ]]; then
    git config --file "$OUT_HOME/.gitconfig-ghost-in-the-shell" "$name" "$value"
  fi
done

if [[ -n "$work_pattern" && -f "$SIGNING_PUBKEY" ]]; then
  key="$(awk '{print $1" "$2}' "$SIGNING_PUBKEY")"
  printf '[commit]\n\tgpgsign = true\n[tag]\n\tgpgsign = true\n[gpg]\n\tformat = ssh\n[user]\n\tsigningkey = key::%s\n' \
    "$key" > "$OUT_HOME/.gitconfig-unikraft"
  # Without the signers file, `git log --show-signature` and %G? cannot
  # verify a commit that the Mac signed.
  signers="$(git config --file "$WORK_INCLUDE_TARGET" --get gpg.ssh.allowedSignersFile ||
    git config --file "$HOME/.gitconfig" --get gpg.ssh.allowedSignersFile || true)"
  signers="${signers/#\~/$HOME}"
  if [[ -f "$signers" ]]; then
    cp "$signers" "$OUT_HOME/.config/ghost-in-the-shell/allowed_signers"
    git config --file "$OUT_HOME/.gitconfig-unikraft" gpg.ssh.allowedSignersFile \
      /home/agent/.config/ghost-in-the-shell/allowed_signers
  fi
  git config --file "$OUT_HOME/.gitconfig-ghost-in-the-shell" \
    "includeIf.$work_pattern.path" "$REMOTE_WORK_CONFIG"
else
  printf 'skip signing: no work includeIf in ~/.gitconfig, or no %s\n' "$SIGNING_PUBKEY" >&2
fi

# shell.sh compiles each terminfo entry, because an SSH login
# passes the TERM of the Mac to the machine, and Ubuntu has no entry for
# xterm-ghostty. The TERM of this run is carried too, so another terminal gets
# the same fix when build-home.sh runs inside it.
mkdir -p "$OUT_HOME/.config/ghost-in-the-shell"
cp "$REPO/shell/common.zsh" "$OUT_HOME/.config/ghost-in-the-shell/common.zsh"
terminfo_dir="$OUT_HOME/.local/share/ghost-in-the-shell/terminfo"
rm -rf "${terminfo_dir:?}"
mkdir -p "$terminfo_dir"
# Ghostty keeps its entry in the app bundle and finds it through TERMINFO,
# which only a Ghostty terminal sets. A run from another shell must find it too.
# An empty part of TERMINFO_DIRS means the system database, so it stays in.
ghostty_terminfo=/Applications/Ghostty.app/Contents/Resources/terminfo
[[ -d "$ghostty_terminfo" ]] && export TERMINFO_DIRS="${TERMINFO_DIRS:-}:$ghostty_terminfo"
for term in xterm-ghostty "${TERM:-}"; do
  case "$term" in ""|dumb|xterm|xterm-256color|screen*|tmux*) continue ;; esac
  [[ -f "$terminfo_dir/$term.terminfo" ]] && continue
  if ! infocmp -x "$term" > "$terminfo_dir/$term.terminfo" 2>/dev/null; then
    rm -f "$terminfo_dir/$term.terminfo"
    printf 'skip terminfo: this Mac has no entry for %s\n' "$term" >&2
  fi
done

# Only the profiles go to the machine. The SSO token stays on the Mac, and each
# machine logs in on its own, so a token here never outlives its session there.
rm -rf "$OUT_HOME/.aws"
if [[ -f "$HOME/.aws/config" ]]; then
  mkdir -p "$OUT_HOME/.aws"
  cp "$HOME/.aws/config" "$OUT_HOME/.aws/config"
fi

printf 'wrote %s\n' "${OUT_HOME#$REPO/}"
(cd "$OUT_HOME" && find . -type f | sort | sed 's|^\./|  /home/agent/|')
