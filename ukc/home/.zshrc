# ukc/push-home.sh in ghost-in-the-shell overwrites this file, so edit it there.
# The aliases and functions come from ~/.config/ghost-in-the-shell/common.zsh,
# which ukc/build-home.sh copies from shell/common.zsh in the repository.
export ZSH="$HOME/.oh-my-zsh"
ZSH_THEME="robbyrussell"
plugins=(git docker)
# A new oh-my-zsh arrives with a new image, not in the middle of a session.
zstyle ':omz:update' mode disabled

if [[ -r $ZSH/oh-my-zsh.sh ]]; then
  source "$ZSH/oh-my-zsh.sh"
else
  autoload -Uz compinit && compinit
  HISTFILE=~/.zsh_history HISTSIZE=50000 SAVEHIST=50000
  setopt share_history
fi

# The tag makes a machine shell different from a Mac shell at a glance. %m is
# the hostname. The Unikraft Cloud image sets MACHINE_KIND to ukc.
PROMPT="%F{magenta}[${MACHINE_KIND:-ukc}:%m]%f $PROMPT"

[[ -r ~/.config/ghost-in-the-shell/common.zsh ]] && source ~/.config/ghost-in-the-shell/common.zsh

# An SSH login to the Unikraft Cloud machine starts in /home/agent. The
# workspace volume is at its Mac path, so the login goes to the Mac home that
# holds it.
if [[ ${MACHINE_KIND:-} == ukc && $PWD == $HOME && -n ${SSH_CONNECTION:-} && -d /Users/abdallah_unikraft ]]; then
  cd /Users/abdallah_unikraft
fi
