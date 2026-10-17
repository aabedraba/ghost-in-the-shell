#!/bin/sh
# The first process of the Unikraft Cloud trial machine. See ukc/README.md.
#
# On each boot it:
#   1. seeds /home/agent from the image when the volume is empty
#   2. starts sshd with a host key that lives on the volume
#   3. adds the public key from $PUBKEY to the authorized keys
#   4. makes the workspace mount point
#   5. runs the bb host daemon as agent, when the machine is enrolled
#
# Enrolment is a manual step over SSH, so the bootstrap bundle never lands in
# the image or in the instance environment. The daemon loop sees the
# credential within five seconds of the enrolment.
set -eu

home=/home/agent
seed=/opt/ukc/home-seed
state="$home/.ukc"
workspace=${UKC_WORKSPACE:-/Users/abdallah_unikraft/github/unikraft-cloud}
server_url=${BB_SERVER_URL:-https://abdallah-unikraft.getbb.app}

log() { printf 'ukc: %s\n' "$*" >&2; }

# The instance boots with no hostname, so the prompt shows `(none)` and sudo
# warns that it cannot resolve the host.
hostname="${UKC_HOSTNAME:-remote-dev}"
hostname "$hostname"
grep -qw "$hostname" /etc/hosts || printf '127.0.1.1 %s\n' "$hostname" >> /etc/hosts

# 1. The seed. A volume hides the image's /home/agent, so the image keeps a
# copy under /opt/ukc and this copies it once. The marker decides, not an
# empty directory test, because a new ext4 volume holds lost+found. So a
# second seed is a deliberate act: delete the marker, then reboot.
mkdir -p "$home"
if [ ! -f "$state/seed-version" ]; then
  log "seed /home/agent from the image"
  cp -a "$seed/." "$home/"
  chown -R agent:agent "$home"
  install -d -o agent -g agent -m 0700 "$state"
  install -o agent -g agent -m 0644 /opt/ukc/bb-version "$state/seed-version"
fi
chown agent:agent "$home"
install -d -o agent -g agent -m 0700 "$state"

# 2. sshd. The host key is on the volume, so a new instance on the same
# volume keeps the key and the Mac sees no host key change.
hostkeys="$state/ssh-host"
install -d -o root -g root -m 0700 "$hostkeys"
if [ ! -f "$hostkeys/ssh_host_ed25519_key" ]; then
  ssh-keygen -q -t ed25519 -N '' -f "$hostkeys/ssh_host_ed25519_key"
fi
mkdir -p /run/sshd
/usr/sbin/sshd -D -e -f /etc/ssh/sshd_config -h "$hostkeys/ssh_host_ed25519_key" &
log "sshd started"

# 3. The public key of the Mac, from the instance environment.
if [ -n "${PUBKEY:-}" ]; then
  install -d -o agent -g agent -m 0700 "$home/.ssh"
  keys="$home/.ssh/authorized_keys"
  [ -f "$keys" ] || install -o agent -g agent -m 0600 /dev/null "$keys"
  grep -qxF "$PUBKEY" "$keys" || printf '%s\n' "$PUBKEY" >> "$keys"
fi

# 4. The workspace. It is a volume mount at the Mac path, so the git
# worktree files keep their absolute paths on both sides.
install -d -o agent -g agent -m 0755 "$workspace"

# 5. The bb host daemon, as agent. --reset-env gives the agent's HOME, USER,
# and SHELL from /etc/passwd. ukc-daemon-loop explains the rest.
setpriv --reuid=agent --regid=agent --init-groups --reset-env \
  /usr/local/bin/ukc-daemon-loop "$server_url" &
log "daemon loop started"

wait
