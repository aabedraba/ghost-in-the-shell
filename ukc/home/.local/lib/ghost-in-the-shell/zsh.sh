#!/bin/sh
# Clone oh-my-zsh into ~/.oh-my-zsh, and make ~/.bashrc source
# ~/.local/lib/ghost-in-the-shell/bash-to-zsh.sh, which that file explains.
#
# The upstream oh-my-zsh installer is not used, because it replaces ~/.zshrc,
# which ukc/home holds. The script edits ~/.bashrc with one line and ukc/home
# does not hold that file, so the defaults of the image stay.
#
# Every failure exits 0, for the reason that nub.sh gives. ~/.zshrc works
# without oh-my-zsh.
set -u
if [ ! -d "$HOME/.oh-my-zsh" ]; then
  git clone -q --depth 1 https://github.com/ohmyzsh/ohmyzsh.git "$HOME/.oh-my-zsh" \
    || echo "oh-my-zsh: the clone failed" >&2
fi

hook='[ -r ~/.local/lib/ghost-in-the-shell/bash-to-zsh.sh ] && . ~/.local/lib/ghost-in-the-shell/bash-to-zsh.sh'
grep -qxF "$hook" "$HOME/.bashrc" 2>/dev/null || printf '\n%s\n' "$hook" >> "$HOME/.bashrc"

# A login bash reads ~/.bash_profile or ~/.profile and not ~/.bashrc. The
# image has neither file, so write the one line that Ubuntu's own ~/.profile
# carries, and the hook above then runs.
if [ ! -e "$HOME/.bash_profile" ] && [ ! -e "$HOME/.profile" ]; then
  printf '%s\n' '[ -r ~/.bashrc ] && . ~/.bashrc' > "$HOME/.bash_profile"
fi
exit 0
