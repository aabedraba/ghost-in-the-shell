#!/bin/sh
# Keep the bb host daemon up, as the agent user. The entrypoint starts this
# at boot, and it runs until the machine stops.
#
# The enrolment command of the bb app installs its own copy of the host
# package under ~/.bb-machines/<server>/npm, and --auto-update keeps that
# copy at the version of the server. So that copy runs when it exists, and
# the pinned copy in /opt/bb is the fallback for a machine that was enrolled
# with `bb machine enroll` alone.
#
# bb refuses to keep a machine enrolment in its default data directory, so
# the directory is given on the command line. ~/.ukc/env is read on each
# turn of the loop, so a token added after boot reaches the next daemon
# start without a reboot.
#
#   ukc-daemon-loop <server url>
set -u
server_url=$1
server_host=${server_url#*://}
server_host=${server_host%%/*}
data_dir="$HOME/.bb-machines/$server_host"

export PATH="/opt/bb/bin:$HOME/.local/bin:/usr/local/bin:$PATH"
exec >> "$HOME/.ukc/daemon.log" 2>&1

while :; do
  [ -r "$HOME/.ukc/env" ] && . "$HOME/.ukc/env"
  app="$data_dir/npm/bin/bb-app"
  [ -x "$app" ] || app=/opt/bb/bin/bb-app
  if [ -f "$data_dir/auth.json" ]; then
    "$app" --data-dir "$data_dir" host-daemon --supervise --auto-update \
      --server-url "$server_url" --host-daemon-port 38888 || true
  fi
  sleep 5
done
