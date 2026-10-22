# The ghost-in-the-shell kit writes this file. The aliases and functions come from
# ~/.config/ghost-in-the-shell/common.zsh, which build-kit.sh copies from
# shell/common.zsh in the repository.
export ZSH="$HOME/.oh-my-zsh"
ZSH_THEME="robbyrussell"
plugins=(git docker)
# A new oh-my-zsh arrives with a new sandbox, not in the middle of a session.
zstyle ':omz:update' mode disabled

if [[ -r $ZSH/oh-my-zsh.sh ]]; then
  source "$ZSH/oh-my-zsh.sh"
else
  autoload -Uz compinit && compinit
  HISTFILE=~/.zsh_history HISTSIZE=50000 SAVEHIST=50000
  setopt share_history
fi

# The tag makes a sandbox shell different from a Mac shell at a glance. %m is
# the hostname, which sbx sets to the sandbox name. The Unikraft Cloud image
# sets MACHINE_KIND to ukc.
PROMPT="%F{magenta}[${MACHINE_KIND:-sbx}:${SANDBOX_NAME:-%m}]%f $PROMPT"

[[ -r ~/.config/ghost-in-the-shell/common.zsh ]] && source ~/.config/ghost-in-the-shell/common.zsh

# An SSH login starts in /home/agent/workspace, which is empty. The mounted
# workspace keeps its host path, and sbx puts that path in WORKSPACE_DIR.
if [[ $PWD == $HOME/workspace && -d ${WORKSPACE_DIR:-} ]]; then
  cd "$WORKSPACE_DIR"
fi

# An SSH login to the Unikraft Cloud machine starts in /home/agent. The
# workspace volume is at its Mac path, so the login goes to the Mac home that
# holds it.
if [[ ${MACHINE_KIND:-} == ukc && $PWD == $HOME && -n ${SSH_CONNECTION:-} && -d /Users/abdallah_unikraft ]]; then
  cd /Users/abdallah_unikraft
fi
