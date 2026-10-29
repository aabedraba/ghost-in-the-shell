#!/bin/sh
# Keep the bb host daemon up, as agent, until the machine stops.
#
# The enrolment installs a copy of the host package under
# ~/.bb-machines/<server>/npm, and --auto-update keeps that copy at the
# version of the server. The copy in /opt/bb is for a machine that
# `bb machine enroll` alone enrolled.
#
# bb refuses to keep an enrolment in its default data directory, so the loop
# gives one. The loop reads ~/.ukc/env before each start, so a new token
# needs a restart of the daemon only.
#
#   ukc-daemon-loop <server url>
set -u
server_url=$1
server_host=${server_url#*://}
server_host=${server_host%%/*}
data_dir="$HOME/.bb-machines/$server_host"

export PATH="/opt/bb/bin:$HOME/.local/bin:/usr/local/bin:$PATH"
# The auto-update runs `npm install -g`, and the image sets the global npm
# prefix to ~/.local. With that prefix, npm stops at the bb shim in
# ~/.local/bin, and the update never gets to the copy that this loop runs.
export BB_APP_NPM_PREFIX="$data_dir/npm"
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
