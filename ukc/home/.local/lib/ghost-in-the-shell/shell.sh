#!/bin/sh
# Install zsh, fzf, and tmux, compile the terminfo entries that
# ukc/build-home.sh copied from the Mac, and make zsh the login shell of
# `agent`. It runs as root.
#
# An SSH login passes the TERM of the Mac terminal to the machine. Ghostty
# sends xterm-ghostty, and Ubuntu has that entry only under the name
# `ghostty`. Without the entry, the line editor and each full-screen program
# guess the terminal, and Backspace, colors, and `clear` break.
#
# Every failure exits 0, for the reason that nub.sh gives.
set -u
export DEBIAN_FRONTEND=noninteractive
packages="zsh fzf tmux"

# The package index can be empty in a new image, so update it only on a miss.
if ! apt-get install -y -qq $packages >/dev/null 2>&1; then
  apt-get update -qq >/dev/null 2>&1
  apt-get install -y -qq $packages >/dev/null 2>&1 || { echo "shell: apt-get install failed" >&2; exit 0; }
fi

for f in /home/agent/.local/share/ghost-in-the-shell/terminfo/*.terminfo; do
  [ -f "$f" ] || continue
  # tic warns about the alias list in Ghostty's own entry, which is harmless.
  tic -x -o /usr/share/terminfo "$f" 2>/dev/null || echo "shell: tic failed for $f" >&2
done

usermod -s /usr/bin/zsh agent || echo "shell: usermod failed" >&2
exit 0
