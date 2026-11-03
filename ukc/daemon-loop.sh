#!/bin/sh
# Keep the bb host daemon up, as agent, until the machine stops. When the
# bb server lives on this machine, keep the server up too.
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

# After `bb server move` to this machine, the server runs here, and the full
# app starts the server and its own host daemon. A separate host daemon then
# fails on the daemon lock, and with no server the relay rejects all clients.
# A machine that the server left keeps its old bb.db, so the move record, not
# the database, tells which machine holds the server.
holds_server() {
  [ -f "$data_dir/last-server-move.json" ] && [ -f "$data_dir/host-id" ] &&
    grep -q "\"toHostId\": *\"$(cat "$data_dir/host-id")\"" \
      "$data_dir/last-server-move.json"
}

while :; do
  [ -r "$HOME/.ukc/env" ] && . "$HOME/.ukc/env"
  app="$data_dir/npm/bin/bb-app"
  [ -x "$app" ] || app=/opt/bb/bin/bb-app
  if holds_server; then
    "$app" --data-dir "$data_dir" --host-daemon-port 38888 || true
  elif [ -f "$data_dir/auth.json" ]; then
    "$app" --data-dir "$data_dir" host-daemon --supervise --auto-update \
      --server-url "$server_url" --host-daemon-port 38888 || true
  fi
  sleep 5
done
