#!/bin/sh
# The system of the machine: sshd, dockerd, tailscaled, and the bb host
# daemon. ukc/boot.sh starts it inside the root volume, or in memory when the
# root volume fails.
#
# Enrolment is a manual step over ssh, so the bootstrap bundle never gets into
# the image or into the environment of the instance.
set -eu

home=/home/agent
seed=/opt/ukc/home-seed
state="$home/.ukc"
# up.sh sets UKC_DIRS, UKC_HOSTNAME, and BB_SERVER_URL in the environment of
# the instance. An instance that is older than those variables gets the
# values of remote-dev.
sync_dirs=${UKC_DIRS:-/Users/abdallah_unikraft/github/unikraft-cloud:/Users/abdallah_unikraft/github/aabedraba}
server_url=${BB_SERVER_URL:-https://abdallah-unikraft.getbb.app}

log() { printf 'ukc: %s\n' "$*" >&2; }

# The platform init starts the app with oom_score_adj -1000, and every child
# inherits it. With all of the system and the agents protected, the OOM killer
# kills only the Docker containers, then finds no victim, and the kernel
# panics with "System is deadlocked on memory". The panic stops the instance.
echo 0 > /proc/self/oom_score_adj

# The instance boots with no hostname, so the prompt shows `(none)` and sudo
# warns that it cannot resolve the host.
hostname="${UKC_HOSTNAME:-remote-dev}"
hostname "$hostname"
grep -qw "$hostname" /etc/hosts || printf '127.0.1.1 %s\n' "$hostname" >> /etc/hosts

# The image holds an empty machine id, so that two machines from one image
# do not share an id. The id written here stays on the root volume.
[ -s /etc/machine-id ] || systemd-machine-id-setup >/dev/null 2>&1 ||
  log "machine id setup failed"

# A marker decides, not an empty directory test, so that a second seed is a
# deliberate act: delete the marker, then restart.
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

# The seed holds the eMudhra distrust, but a home seeded from an older image
# does not. certutil replaces the entry when it exists, so each boot runs it.
setpriv --reuid=agent --regid=agent --init-groups --reset-env \
  bash /usr/local/lib/ukc/distrust-emudhra.sh >/dev/null 2>&1 ||
  log "eMudhra distrust failed"

# The host key is on the volume, so a new instance on the same
# volume keeps the key and the Mac sees no host key change.
hostkeys="$state/ssh-host"
install -d -o root -g root -m 0700 "$hostkeys"
if [ ! -f "$hostkeys/ssh_host_ed25519_key" ]; then
  ssh-keygen -q -t ed25519 -N '' -f "$hostkeys/ssh_host_ed25519_key"
fi
mkdir -p /run/sshd
/usr/sbin/sshd -D -e -f /etc/ssh/sshd_config -h "$hostkeys/ssh_host_ed25519_key" &
log "sshd started"

if [ -n "${PUBKEY:-}" ]; then
  install -d -o agent -g agent -m 0700 "$home/.ssh"
  keys="$home/.ssh/authorized_keys"
  [ -f "$keys" ] || install -o agent -g agent -m 0600 /dev/null "$keys"
  grep -qxF "$PUBKEY" "$keys" || printf '%s\n' "$PUBKEY" >> "$keys"
fi

# The folders that mutagen syncs are at the Mac paths, so the git worktree
# files keep their absolute paths on both sides.
old_ifs=$IFS
IFS=:
for dir in $sync_dirs; do
  install -d -o agent -g agent -m 0755 "$dir"
done
IFS=$old_ifs

# dockerd starts before the bb daemon, so that a thread finds Docker ready.
# The platform init does not mount the cgroup file system, and dockerd needs
# it.
# The kernel has no `raw` table in iptables, so dockerd must skip the rules
# that it puts there. Without those rules, a host on the same network can get
# to a container port that is not published.
# The PATH of the image is for agent and holds no sbin directory, and dockerd
# runs iptables from /usr/sbin.
mountpoint -q /sys/fs/cgroup || mount -t cgroup2 none /sys/fs/cgroup

# A Go build of console next to the agents and Docker can fill the memory of
# the instance, and the instance has no swap. The swap file is on the root
# volume. When
# the root is in memory, a swap file would take memory, so the step needs a
# root on a block device.
swapfile=/swapfile
case $(findmnt -no SOURCE /) in
  /dev/*)
    if [ ! -f "$swapfile" ]; then
      fallocate -l "${UKC_SWAP_SIZE:-8G}" "$swapfile" && chmod 600 "$swapfile" &&
        /usr/sbin/mkswap "$swapfile" >/dev/null || log "swap file setup failed"
    fi
    /usr/sbin/swapon "$swapfile" && log "swap on" || log "swapon failed"
    ;;
esac

PATH="/usr/local/sbin:/usr/sbin:/sbin:$PATH" DOCKER_INSECURE_NO_IPTABLES_RAW=1 \
  dockerd >> "$state/dockerd.log" 2>&1 &
log "dockerd started"

# Without the state in /var/lib/tailscale, the machine logs in again as a new
# node of the tailnet.
PATH="/usr/local/sbin:/usr/sbin:/sbin:$PATH" \
  tailscaled --statedir=/var/lib/tailscale >> "$state/tailscaled.log" 2>&1 &
log "tailscaled started"

# --reset-env gives the agent's HOME, USER, and SHELL from /etc/passwd.
setpriv --reuid=agent --regid=agent --init-groups --reset-env \
  /usr/local/lib/ukc/ukc-daemon-loop "$server_url" &
log "daemon loop started"

# Rex comes from its own apt repository on the root volume, not from the
# image, so a new machine may not have it. The second socket is for Tailscale
# Serve, and /run is in memory, so each boot makes /run/rex again.
if command -v rex >/dev/null; then
  install -d -o agent -g agent -m 0700 /run/rex
  setpriv --reuid=agent --regid=agent --init-groups --reset-env sh -c '
    while :; do
      rex server run --log-format text \
        --extra-listen tailnet-serve:///run/rex/serve.sock
      sleep 5
    done >> "$HOME/.ukc/rex.log" 2>&1' &
  log "rex loop started"
fi

wait
