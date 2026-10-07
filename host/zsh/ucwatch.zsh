# Start Claude, or pr-watch, in a worktree in the sandbox.
#
#   ucw console pr:1249              start Claude in the worktree of PR #1249.
#                                    worktrunk creates the worktree if it does
#                                    not exist
#   ucw console feat-x               the same for a branch that exists
#   ucw console -c feat-x            create the branch feat-x and its worktree
#   ucw console pr:1249 -- --resume  words after `--` go to claude
#   ucwatch console                  start pr-watch for each of your open PRs
#                                    in console, then attach to the tmux
#                                    session "prs"
#   ucchat console 1249              open the Claude session of the watcher
#                                    of PR #1249 in the worktree of the PR.
#                                    worktrunk creates the worktree if it does
#                                    not exist. When the session stops, this
#                                    terminal is in the worktree
#
# Source this file after sb.zsh. Each command here runs in one sandbox.
: "${UC_SANDBOX:=claude-$SB_DEFAULT}"

# Words before `--` go to `wt switch`, and words after it go to claude.
ucw() {
  if (( $# < 2 )); then
    print -u2 "usage: ucw <repo> <branch|pr:N> [wt switch flags] [-- claude words]"
    return 1
  fi
  _sb_dir "$1" || return 1
  shift
  local -a switch_args
  while (( $# )) && [[ $1 != -- ]]; do
    switch_args+=("$1")
    shift
  done
  sbx exec -it -w "$REPLY" "$UC_SANDBOX" wt switch "${switch_args[@]}" -x claude "$@"
}

ucchat() {
  if (( $# != 2 )); then
    print -u2 "usage: ucchat <repo> <N|pr:N>"
    return 1
  fi
  _sb_dir "$1" || return 1
  local pr="${2#pr:}"
  # The sandbox mounts the folder at its host path, so a worktree that the
  # host creates is also in the sandbox at the same path. Only the wt shell
  # function, not `command wt`, can change the directory of this terminal.
  wt -C "$REPLY" switch "pr:$pr" \
    -x sbx -- exec -it -w '{{ worktree_path }}' "$UC_SANDBOX" pr-watch --chat "$pr"
}

ucwatch() {
  _sb_dir "${1:-}" || return 1
  # The watchers run in a detached tmux session in the sandbox, so they
  # continue after you close this terminal.
  sbx exec -w "$REPLY" "$UC_SANDBOX" pr-watch --all >/dev/null || return 1
  sbx exec -it -e TERM="$TERM" "$UC_SANDBOX" tmux attach -t prs
}
