# On a machine that is not the primary host, bb gives each thread the noreply
# address of the GitHub account of its server in these variables. They
# override git config, so a work commit gets that address and not the work
# email. git config is the only source of the identity, so they go.
unset GIT_AUTHOR_NAME GIT_AUTHOR_EMAIL GIT_COMMITTER_NAME GIT_COMMITTER_EMAIL

# sbx writes the variables that must outlive one session to this file. bash
# reads it through BASH_ENV, and zsh does not read it on its own.
[[ -r /etc/sandbox-persistent.sh ]] && emulate sh -c '. /etc/sandbox-persistent.sh'
