#!/usr/bin/env bash
# Fill the generated half of the sbx kit in sbx-kit/.
#
#   ./build-kit.sh
#   sbx run --kit ~/github/aabedraba/ghost-in-the-shell/sbx-kit claude .
#
# sbx-kit/spec.yaml, the dotfiles in sbx-kit/files/home, and the scripts under
# sbx-kit/files/home/.local/lib are written by hand. This script writes only what must track another source:
#
#   files/home/.claude/CLAUDE.md          a copy of AGENTS.md
#   files/home/.claude/rules/*.md         copies of rules/
#   files/home/.gitconfig-unikraft        the signing config, with the host's public key
#   files/home/.gitconfig-ghost-in-the-shell    the includeIf that selects the work repositories,
#                                               and the host's pull, push, and init habits
#   files/home/.config/ghost-in-the-shell/allowed_signers   the host's signers file
#   files/home/.config/ghost-in-the-shell/common.zsh   a copy of shell/common.zsh
#   files/home/.local/share/ghost-in-the-shell/terminfo/  the host terminfo entries
#   files/home/.local/share/ghost-in-the-shell/bin/       copies of bin/
#   files/home/.aws/config                 a copy of the host's AWS profiles
#
# Everything under files/home/ lands in /home/agent at sandbox create. The
# files are copies and not symlinks, because sbx rejects a symlink that
# resolves outside the kit directory.
#
# Why a kit at all: sbx carries skills and the mounted workspace, nothing else.
# ~/.claude/rules and ~/.claude/CLAUDE.md are host-only, and I have no approval
# to commit them to a work repository. A kit injects them per sandbox instead,
# from outside the repository.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
KIT="$REPO/sbx-kit"
KIT_HOME="$KIT/files/home"   # /home/agent, verified: `sbx exec <name> -- sh -lc 'echo $HOME'`

# A rule keeps its `paths:` frontmatter, so a path-scoped rule still loads only
# when the agent reads a matching file.
rm -rf "$KIT_HOME/.claude/rules"
mkdir -p "$KIT_HOME/.claude/rules"
cp "$REPO/AGENTS.md" "$KIT_HOME/.claude/CLAUDE.md"
cp "$REPO"/rules/*.md "$KIT_HOME/.claude/rules/"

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
SANDBOX_WORK_CONFIG="/home/agent/$(basename "$WORK_INCLUDE_TARGET")"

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

rm -f "$KIT_HOME/.gitconfig-unikraft" "$KIT_HOME/.gitconfig-ghost-in-the-shell"
mkdir -p "$KIT_HOME/.config/ghost-in-the-shell"
rm -f "$KIT_HOME/.config/ghost-in-the-shell/allowed_signers"

# The habits that are not about identity follow the host. git reads them from
# / so that no repository config takes part, and a system value such as the
# init.defaultBranch of the Apple git comes along.
for name in init.defaultBranch pull.rebase push.autoSetupRemote; do
  value="$(cd / && git config --get "$name" || true)"
  if [[ -n "$value" ]]; then
    git config --file "$KIT_HOME/.gitconfig-ghost-in-the-shell" "$name" "$value"
  fi
done

if [[ -n "$work_pattern" && -f "$SIGNING_PUBKEY" ]]; then
  key="$(awk '{print $1" "$2}' "$SIGNING_PUBKEY")"
  printf '[commit]\n\tgpgsign = true\n[tag]\n\tgpgsign = true\n[gpg]\n\tformat = ssh\n[user]\n\tsigningkey = key::%s\n' \
    "$key" > "$KIT_HOME/.gitconfig-unikraft"
  # Without the signers file, `git log --show-signature` and %G? cannot
  # verify a commit that the sandbox signed.
  signers="$(git config --file "$WORK_INCLUDE_TARGET" --get gpg.ssh.allowedSignersFile ||
    git config --file "$HOME/.gitconfig" --get gpg.ssh.allowedSignersFile || true)"
  signers="${signers/#\~/$HOME}"
  if [[ -f "$signers" ]]; then
    cp "$signers" "$KIT_HOME/.config/ghost-in-the-shell/allowed_signers"
    git config --file "$KIT_HOME/.gitconfig-unikraft" gpg.ssh.allowedSignersFile \
      /home/agent/.config/ghost-in-the-shell/allowed_signers
  fi
  git config --file "$KIT_HOME/.gitconfig-ghost-in-the-shell" \
    "includeIf.$work_pattern.path" "$SANDBOX_WORK_CONFIG"
else
  printf 'skip signing: no work includeIf in ~/.gitconfig, or no %s\n' "$SIGNING_PUBKEY" >&2
fi

# The shell. shell.sh compiles each terminfo entry at create, because an SSH
# login and `sbx exec -it` pass the host TERM into the sandbox, and Ubuntu has
# no entry for xterm-ghostty. The TERM of this run is carried too, so another
# terminal gets the same fix when build-kit.sh runs inside it.
mkdir -p "$KIT_HOME/.config/ghost-in-the-shell"
cp "$REPO/shell/common.zsh" "$KIT_HOME/.config/ghost-in-the-shell/common.zsh"
terminfo_dir="$KIT_HOME/.local/share/ghost-in-the-shell/terminfo"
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
    printf 'skip terminfo: this host has no entry for %s\n' "$term" >&2
  fi
done

bin_dir="$KIT_HOME/.local/share/ghost-in-the-shell/bin"
rm -rf "${bin_dir:?}"
mkdir -p "$bin_dir"
cp "$REPO"/bin/* "$bin_dir/"

# The profiles only. The SSO token stays on the host, and each machine logs
# in on its own, so a token here never outlives its session there.
rm -rf "$KIT_HOME/.aws"
if [[ -f "$HOME/.aws/config" ]]; then
  mkdir -p "$KIT_HOME/.aws"
  cp "$HOME/.aws/config" "$KIT_HOME/.aws/config"
fi

sbx kit validate "$KIT"
printf 'wrote %s\n' "${KIT_HOME#$REPO/}"
(cd "$KIT_HOME" && find . -type f | sort | sed 's|^\./|  /home/agent/|')
