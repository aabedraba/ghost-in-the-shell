# ~/.bashrc sources this file. It replaces an interactive bash with zsh, so
# that a terminal that starts bash still gets the zsh setup.
#
# The hand-over needs a terminal on stdin and stdout, no `bash -c` command,
# and no CLAUDECODE, because Claude Code and remote editors also start bash,
# and they must keep it. Set GHOST_IN_THE_SHELL_BASH=1 to stay in bash for one
# session.
if [[ $- == *i* && -t 0 && -t 1 && -z ${BASH_EXECUTION_STRING:-} && -z ${CLAUDECODE:-} \
      && -z ${GHOST_IN_THE_SHELL_BASH:-} && -x /usr/bin/zsh ]]; then
  export SHELL=/usr/bin/zsh
  exec /usr/bin/zsh -l
fi
