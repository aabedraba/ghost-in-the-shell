# The part of ~/.zshrc that works on the Mac and in a sandbox. The host
# ~/.zshrc and the sandbox ~/.zshrc both source this file, so a change here
# reaches both. Keep macOS paths and host-only tools out of it.

alias hg='history | grep'
alias ll='ls -alF'
alias la='ls -A'
alias l='ls -CF'

envs() {
	ENV_FILE=".env"
	if [ $# -gt 0 ]; then
		ENV_FILE=".env.$1"
		echo "Using $ENV_FILE"
	fi
	export $(grep -v '^#' $ENV_FILE)
}

psg() {
	ps aux | grep "$@"
}

main() {
	local branch=$(git ls-remote --symref origin HEAD 2>/dev/null | awk '/^ref:/{sub("refs/heads/","",$2);print $2}')
	[ -n "$branch" ] || {
		echo "main: could not detect default branch" >&2
		return 1
	}
	git checkout "$branch" && git pull
}

alias check="gh pr checkout"
alias fp="git push -f"
alias amend="git commit --amend && fp"
alias master="git checkout master && git pull"
alias st="git stash"
alias sd="git stash && git stash drop"
alias pr="gh pr create"
alias p="git push"
alias show="gh pr view --web"
alias b="gh repo view --web"
nb() {
	git checkout -b "$@"
}
m() {
	git commit -s -m "$@"
}
deletemerged() {
	git branch --merged master | egrep -v '^\s*\*?\s*master$' | xargs git branch -d
}

export NEXT_TELEMETRY_DISABLED=1
export DISABLE_TELEMETRY=1
export RESUMX_TELEMETRY=0

# `fzf --zsh` exists from fzf 0.48. An older fzf prints an error instead of a
# script, so the key bindings load only when the script comes back.
if command -v fzf >/dev/null 2>&1 && _fzf_init="$(fzf --zsh 2>/dev/null)"; then
	eval "$_fzf_init"
	bindkey '^Z' fzf-cd-widget
fi
unset _fzf_init

if command -v wt >/dev/null 2>&1; then eval "$(command wt config shell init zsh)"; fi
