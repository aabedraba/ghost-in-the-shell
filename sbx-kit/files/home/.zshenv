# sbx writes the variables that must outlive one session to this file. bash
# reads it through BASH_ENV, and zsh does not read it on its own.
[[ -r /etc/sandbox-persistent.sh ]] && emulate sh -c '. /etc/sandbox-persistent.sh'
