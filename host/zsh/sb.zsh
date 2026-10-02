# Start Claude, or a shell, in the sandbox of a folder of repositories.
#
# Each directory in $SB_GITHUB is a folder of repositories, and each folder has
# one sandbox, claude-<folder name>. So ~/github/tatreez-io/app is in the
# sandbox claude-tatreez-io. If the sandbox does not exist, sb creates it.
#
#   sb                   start Claude in the current directory if it is in a
#                        folder, else in the folder $SB_DEFAULT
#   sb js-sdk            start Claude in the repository js-sdk. sb looks in the
#                        folder of the current directory, then in $SB_DEFAULT
#   sb tatreez-io/app    name the folder and the repository, from any directory
#   sb --resume          the same as `sb`, and pass --resume to claude
#   sb js-sdk --resume   words after the repository go to claude
#   sbs [js-sdk]         the same directory rule, but open zsh in a tmux session
#                        named after the directory. A second `sbs` attaches to it
#
# If the first word does not start with `-`, it names a repository.
#
# Source this file from ~/.zshrc, after compinit. README.md, "One sandbox for
# many repositories", says how sb creates a sandbox.
: "${SB_GITHUB:=$HOME/github}"
: "${SB_DEFAULT:=unikraft-cloud}"

_sb_template="${${(%):-%x}:A:h:h:h}/templates/multi-repo/sbxenv.yaml"

# Sets reply to the directories that can hold a repository name, in the order
# that sb looks in them. The sandbox mounts the folder at its real host path,
# so the function compares and returns resolved paths. A directory reached
# through a symlink then still matches.
_sb_roots() {
  local github="${SB_GITHUB:A}" here="${PWD:A}"
  local -aU roots
  [[ $here == $github/* ]] && roots+=("$github/${${here#$github/}%%/*}")
  roots+=("$github/$SB_DEFAULT" "$github")
  reply=("${roots[@]}")
}

# Sets REPLY to the directory for an optional repository name, and fails with
# a message if that repository does not exist.
_sb_dir() {
  local github="${SB_GITHUB:A}" here="${PWD:A}" root
  if [[ -z ${1:-} ]]; then
    if [[ $here == $github/* ]]; then
      REPLY="$here"
    else
      REPLY="$github/$SB_DEFAULT"
    fi
    return 0
  fi
  _sb_roots
  for root in "${reply[@]}"; do
    REPLY="$root/$1"
    [[ -d $REPLY ]] && return 0
  done
  print -u2 "sb: $1 is not a directory in ${(j:, :)reply}"
  return 1
}

# Sets REPLY to the sandbox of the folder that holds the directory $1. If the
# sandbox does not exist, sbx creates it. sbx makes the name from the agent and
# the folder name, and it shows its plan and asks before it creates.
_sb_sandbox() {
  local github="${SB_GITHUB:A}"
  local folder="$github/${${1#$github/}%%/*}"
  local -a sandboxes
  REPLY="claude-${folder:t}"
  sandboxes=("${(@f)$(sbx ls -q)}") || return 1
  (( ${sandboxes[(Ie)$REPLY]} )) && return 0
  print -u2 "sb: the sandbox $REPLY does not exist. sbx creates it for $folder"
  if [[ ! -e $folder/sbxenv.yaml ]]; then
    cp "$_sb_template" "$folder/sbxenv.yaml" || return 1
  fi
  (cd "$folder" && sbx env run -d)
}

sb() {
  local repo="" dir
  if (( $# )) && [[ $1 != -* ]]; then
    repo="$1"
    shift
  fi
  _sb_dir "$repo" || return 1
  dir="$REPLY"
  _sb_sandbox "$dir" || return 1
  sbx exec -it -w "$dir" "$REPLY" claude "$@"
}

sbs() {
  local dir
  _sb_dir "${1:-}" || return 1
  dir="$REPLY"
  _sb_sandbox "$dir" || return 1
  # tmux rejects `.` and `:` in a session name.
  local name="${${dir:t}//[.:]/_}"
  sbx exec -it -w "$dir" -e TERM="$TERM" "$REPLY" tmux new-session -A -s "$name"
}

_sb() {
  _sb_roots
  local -a roots=("${reply[@]}")
  _files -/ -W roots
}
(( $+functions[compdef] )) && compdef _sb sb sbs
