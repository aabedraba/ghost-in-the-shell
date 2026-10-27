#!/bin/sh
# The first process of the Unikraft Cloud trial machine. See ukc/README.md.
#
# On each boot it:
#   1. mounts the system layer, so that what apt installs stays after a restart
#   2. seeds /home/agent from the image when the volume is empty
#   3. starts sshd with a host key that lives on the volume
#   4. adds the public key from $PUBKEY to the authorized keys
#   5. makes the workspace mount point, and mounts ~/github/aabedraba
#   6. starts dockerd
#   7. starts tailscaled
#   8. runs the bb host daemon as agent, when the machine is enrolled
#
# Enrolment is a manual step over SSH, so the bootstrap bundle never lands in
# the image or in the instance environment. The daemon loop sees the
# credential within five seconds of the enrolment.
set -eu

home=/home/agent
seed=/opt/ukc/home-seed
state="$home/.ukc"
system=/mnt/system
workspace=${UKC_WORKSPACE:-/Users/abdallah_unikraft/github/unikraft-cloud}
kit_dir=${UKC_KIT_DIR:-/Users/abdallah_unikraft/github/aabedraba}
server_url=${BB_SERVER_URL:-https://abdallah-unikraft.getbb.app}

log() { printf 'ukc: %s\n' "$*" >&2; }

# The names of the packages that a dpkg status file lists as installed.
installed() {
  awk '/^Package: /{p=$2} /^Status: install ok installed$/{print p}' "$1" | sort
}

# 1. The system layer. The platform puts the image under an overlay whose
# writable layer is in memory, so a package that apt installs uses memory and
# is gone at the next boot. A second overlay on each top directory that apt
# writes to puts those writes on the system volume. /tmp stays in memory.
#
# The platform writes resolv.conf and hosts at each boot, so the layer must
# not keep a copy that hides them. The platform also makes the lower layer
# again at each boot, and overlayfs allows that only with index, metacopy,
# redirect_dir, and xino off.
#
# A new image starts a new layer, because the package database in the old
# layer hides the packages of the new image. The old layer stays as
# layer.old, with the file `packages`: the packages that the old layer holds
# and the new image does not.
system_layer() {
  layer="$system/layer"
  image_id=$(cat /opt/ukc/image-id) || return 1
  if [ "$(cat "$layer/image-id" 2>/dev/null)" != "$image_id" ]; then
    if [ -d "$layer" ]; then
      log "new image: move the system layer to $system/layer.old"
      rm -rf "$system/layer.old" && mv "$layer" "$system/layer.old" || return 1
      old_status="$system/layer.old/upper/var/lib/dpkg/status"
      if [ -f "$old_status" ]; then
        installed /var/lib/dpkg/status > /tmp/image-packages
        installed "$old_status" | comm -13 /tmp/image-packages - > "$system/layer.old/packages"
      fi
    fi
    mkdir -p "$layer" && printf '%s\n' "$image_id" > "$layer/image-id" || return 1
  fi
  rm -f "$layer/upper/etc/resolv.conf" "$layer/upper/etc/hosts" "$layer/upper/etc/hostname"
  for dir in etc opt root usr var; do
    mkdir -p "$layer/upper/$dir" "$layer/work/$dir" &&
      mount -t overlay overlay \
        -o "lowerdir=/$dir,upperdir=$layer/upper/$dir,workdir=$layer/work/$dir,index=off,metacopy=off,redirect_dir=off,xino=off" \
        "/$dir" ||
      return 1
    mounted="/$dir $mounted"
  done
}

# A failed mount must not stop the boot, because then sshd does not start and
# nothing can repair the machine. The unmount is lazy, because umount itself
# runs from the /usr overlay.
mounted=""
if mountpoint -q "$system"; then
  if system_layer; then
    log "system layer mounted from $system/layer"
  else
    log "system layer failed, so the changes of this boot stay in memory"
    for dir in $mounted; do umount -l "$dir" || true; done
  fi
fi

# The instance boots with no hostname, so the prompt shows `(none)` and sudo
# warns that it cannot resolve the host.
hostname="${UKC_HOSTNAME:-remote-dev}"
hostname "$hostname"
grep -qw "$hostname" /etc/hosts || printf '127.0.1.1 %s\n' "$hostname" >> /etc/hosts

# The image holds an empty machine id. The id written here goes to the system
# layer, so it stays until the next image.
[ -s /etc/machine-id ] || systemd-machine-id-setup >/dev/null 2>&1 ||
  log "machine id setup failed"

# 2. The seed. A volume hides the image's /home/agent, so the image keeps a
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

# The seed holds the eMudhra distrust, but a home seeded from an older image
# does not. certutil replaces the entry when it exists, so each boot runs it.
setpriv --reuid=agent --regid=agent --init-groups --reset-env \
  bash /usr/local/lib/ukc/distrust-emudhra.sh >/dev/null 2>&1 ||
  log "eMudhra distrust failed"

# 3. sshd. The host key is on the volume, so a new instance on the same
# volume keeps the key and the Mac sees no host key change.
hostkeys="$state/ssh-host"
install -d -o root -g root -m 0700 "$hostkeys"
if [ ! -f "$hostkeys/ssh_host_ed25519_key" ]; then
  ssh-keygen -q -t ed25519 -N '' -f "$hostkeys/ssh_host_ed25519_key"
fi
mkdir -p /run/sshd
/usr/sbin/sshd -D -e -f /etc/ssh/sshd_config -h "$hostkeys/ssh_host_ed25519_key" &
log "sshd started"

# 4. The public key of the Mac, from the instance environment.
if [ -n "${PUBKEY:-}" ]; then
  install -d -o agent -g agent -m 0700 "$home/.ssh"
  keys="$home/.ssh/authorized_keys"
  [ -f "$keys" ] || install -o agent -g agent -m 0600 /dev/null "$keys"
  grep -qxF "$PUBKEY" "$keys" || printf '%s\n' "$PUBKEY" >> "$keys"
fi

# 5. The workspace. It is a volume mount at the Mac path, so the git
# worktree files keep their absolute paths on both sides.
install -d -o agent -g agent -m 0755 "$workspace"

# The rootfs is in memory, so ~/github/aabedraba lives on the home volume and
# a bind mount puts it at the Mac path. A bind mount, not a symlink, because
# git and bb resolve a symlink to the real path.
install -d -o agent -g agent -m 0755 "$state/aabedraba" "$kit_dir"
mountpoint -q "$kit_dir" || mount --bind "$state/aabedraba" "$kit_dir" ||
  log "bind mount of $kit_dir failed"

# 6. dockerd, before the bb daemon, so that a thread finds Docker ready. The
# platform init does not mount the cgroup file system, and dockerd needs it.
# The kernel has no `raw` table in iptables, so dockerd must skip the rules
# that it puts there. Without those rules, a host on the same network can get
# to a container port that is not published.
# The PATH of the image is for agent and holds no sbin directory, and dockerd
# runs iptables from /usr/sbin.
mountpoint -q /sys/fs/cgroup || mount -t cgroup2 none /sys/fs/cgroup
PATH="/usr/local/sbin:/usr/sbin:/sbin:$PATH" DOCKER_INSECURE_NO_IPTABLES_RAW=1 \
  dockerd >> "$state/dockerd.log" 2>&1 &
log "dockerd started"

# 7. tailscaled. The state is on the system volume and not in the system
# layer, because a new image starts a new layer. Without the state, the
# machine logs in again as a new node of the tailnet.
PATH="/usr/local/sbin:/usr/sbin:/sbin:$PATH" \
  tailscaled --statedir="$system/tailscale" >> "$state/tailscaled.log" 2>&1 &
log "tailscaled started"

# 8. The bb host daemon, as agent. --reset-env gives the agent's HOME, USER,
# and SHELL from /etc/passwd. ukc-daemon-loop explains the rest.
setpriv --reuid=agent --regid=agent --init-groups --reset-env \
  /usr/local/bin/ukc-daemon-loop "$server_url" &
log "daemon loop started"

wait
