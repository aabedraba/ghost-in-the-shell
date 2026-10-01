# Start Claude, or a shell, in the single work sandbox.
#
#   uc js-sdk            start Claude in $UC_ROOT/js-sdk, from any directory
#   uc                   start Claude in the current directory if it is under
#                        $UC_ROOT, else in $UC_ROOT
#   uc --resume          the same, and pass --resume to claude
#   uc js-sdk --resume   words after the repository go to claude
#   ucs [js-sdk]         the same directory rule, but open zsh in a tmux session
#                        named after the directory. A second `ucs` attaches to it
#
# If the first word does not start with `-`, it names a repository.
#
# Source this file from ~/.zshrc, after compinit. README.md, "One sandbox for
# many repositories", says how to create the sandbox.
: "${UC_ROOT:=$HOME/github/unikraft-cloud}"
: "${UC_SANDBOX:=claude-unikraft-cloud}"

# Sets REPLY to the directory for an optional repository name, and fails with
# a message if that repository does not exist. The sandbox mounts the
# workspace at its real host path, so the function compares and returns
# resolved paths. A directory reached through a symlink then still matches.
_uc_dir() {
  local root="${UC_ROOT:A}"
  if [[ -n ${1:-} ]]; then
    REPLY="$root/$1"
    if [[ ! -d $REPLY ]]; then
      print -u2 "uc: $REPLY does not exist"
      return 1
    fi
  elif [[ ${PWD:A} == $root || ${PWD:A} == $root/* ]]; then
    REPLY="${PWD:A}"
  else
    REPLY="$root"
  fi
}

uc() {
  local repo=""
  if (( $# )) && [[ $1 != -* ]]; then
    repo="$1"
    shift
  fi
  _uc_dir "$repo" || return 1
  sbx exec -it -w "$REPLY" "$UC_SANDBOX" claude "$@"
}

ucs() {
  _uc_dir "${1:-}" || return 1
  # tmux rejects `.` and `:` in a session name.
  local name="${${REPLY:t}//[.:]/_}"
  sbx exec -it -w "$REPLY" -e TERM="$TERM" "$UC_SANDBOX" tmux new-session -A -s "$name"
}

_uc() { _files -/ -W "$UC_ROOT" }
(( $+functions[compdef] )) && compdef _uc uc ucs
