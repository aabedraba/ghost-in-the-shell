#!/bin/sh
# The first process of remote-dev. It makes the volume at /mnt/root the root
# of the machine, so that the system, the home, and the Docker data stay after
# a restart and after a new image. The section "The root volume" in
# ukc/reference.md tells how.
set -u

root=/mnt/root
lib=/usr/local/lib/ukc

# The PATH of the image is for agent and holds no sbin directory, and chroot
# is in /usr/sbin.
PATH="/usr/local/sbin:/usr/sbin:/sbin:$PATH"

log() { printf 'ukc: %s\n' "$*" >&2; }

# This part runs in the new mount namespace. The boot scripts come from the
# image and hide the copies on the volume, so that a new image can change how
# the machine boots. The platform writes resolv.conf and hosts at each boot.
#
# The volume must be on /, not only the root of a chroot. `docker exec` and a
# Docker health check join the mount namespace of a container, and a process
# that joins a mount namespace starts at its /. With a chroot only, that / is
# the image in memory, not the container.
if [ "${1:-}" = namespace ]; then
  for dir in dev proc sys run tmp "${lib#/}"; do
    mkdir -p "$root/$dir" || exit 97
  done
  mount --rbind /dev "$root/dev" &&
    mount -t proc proc "$root/proc" &&
    mount --rbind /sys "$root/sys" &&
    mount -t tmpfs -o mode=0755,nosuid,nodev tmpfs "$root/run" &&
    mount -t tmpfs -o mode=1777,nosuid,nodev tmpfs "$root/tmp" &&
    mount --bind "$lib" "$root$lib" &&
    mount -o remount,bind,ro "$root$lib" &&
    cp --remove-destination /etc/resolv.conf /etc/hosts "$root/etc/" &&
    cd "$root" &&
    mount --move . / &&
    exec chroot . "$lib/entrypoint"
  exit 97
fi

# A failed root must not stop the boot, because then sshd does not start and
# nothing can repair the machine. The system then runs from the image in
# memory, with a new ssh host key, and none of its writes stay. `docker run`
# on the Mac has no volume at /mnt/root, so it boots this way too.
in_memory() {
  log "$1, so the system runs in memory and nothing stays"
  exec "$lib/entrypoint"
}

mountpoint -q "$root" || in_memory "no volume at $root"

# -x keeps cp on the root in memory, so the copy skips /proc, /sys, /dev, and
# each volume. The marker goes last, so a seed that stops halfway runs again
# at the next boot.
image_id=$(cat /opt/ukc/image-id)
if [ ! -f "$root/.ukc-seed" ]; then
  log "seed $root from image $image_id"
  t0=$(date +%s)
  cp -ax / "$root/" || in_memory "the seed of $root failed"
  printf '%s\n' "$image_id" > "$root/.ukc-seed"
  log "seed done in $(($(date +%s) - t0))s"
fi
log "the root is from image $(cat "$root/.ukc-seed"), the boot scripts from image $image_id"

# The processes of the system and of its containers are in mount namespaces
# other than the one of this script. A kernel thread has no exe.
own_ns=$(readlink /proc/self/ns/mnt)
inside() {
  for p in /proc/[0-9]*; do
    ns=$(readlink "$p/ns/mnt" 2>/dev/null) || continue
    [ "$ns" != "$own_ns" ] && readlink "$p/exe" >/dev/null 2>&1 && echo "${p#/proc/}"
  done
}

# The wait gives dockerd the time to stop its containers.
stop() {
  log "stop: $1"
  pids=$(inside)
  [ -n "$pids" ] && kill -TERM $pids 2>/dev/null
  i=0
  while [ -n "$(inside)" ] && [ $i -lt 30 ]; do
    sleep 0.5
    i=$((i + 1))
  done
  pids=$(inside)
  if [ -n "$pids" ]; then
    log "kill $pids"
    kill -KILL $pids 2>/dev/null
    sleep 0.5
  fi
  sync
  log "stopped, $(inside | wc -l) processes and $(awk -v r="$root/" 'index($2, r) == 1' /proc/mounts | wc -l) mounts left in $root"
  exit "$2"
}
trap 'stop SIGTERM 0' TERM INT

# When the entrypoint exits by itself, its status goes to the restart policy.
unshare --mount --propagation private "$lib/boot" namespace &
wait $!
rc=$?
[ "$rc" = 97 ] && in_memory "a mount in $root failed"
stop "the entrypoint exited with $rc" "$rc"
