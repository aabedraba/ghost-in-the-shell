# The settings that build.sh, up.sh, and sync.sh share. Each script sources
# this file. Set a variable in the environment to override it.
#
# BB_VERSION follows the bb desktop app, because a host package speaks only
# to a server of its own protocol version.
ukc_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo_dir="$(dirname "$ukc_dir")"

bb_app_package=/Applications/bb.app/Contents/Resources/app.asar.unpacked/node_modules/bb-app/package.json
: "${BB_VERSION:=$(jq -r .version "$bb_app_package")}"

: "${UKC_ORG:=abdallah_unikraft}"
: "${UKC_METRO:=fra}"
: "${UKC_NAME:=ukc-unikraft-cloud}"
: "${UKC_IMAGE:=$UKC_ORG/ukc-agent:$BB_VERSION}"
: "${UKC_MEMORY:=8192}"
: "${UKC_VCPUS:=4}"
# Unikraft Cloud cannot resize or rename a volume. To grow one, make a volume
# with a new name, copy the data, and change the name here. To rename one,
# `unikraft volumes clone` it. The README tells how. 50GiB is the largest
# volume that the platform allows.
: "${UKC_HOME_VOLUME:=remote-dev-home}"
: "${UKC_WORKSPACE_VOLUME:=remote-dev-workspace}"
: "${UKC_SYSTEM_VOLUME:=remote-dev-system}"
: "${UKC_HOME_SIZE:=40GiB}"
: "${UKC_WORKSPACE_SIZE:=10GiB}"
: "${UKC_SYSTEM_SIZE:=50GiB}"
: "${UKC_SSH_PORT:=2222}"
: "${UKC_SSH_ALIAS:=remote-dev}"
: "${UKC_PUBKEY_FILE:=$HOME/.ssh/id_ed25519.pub}"
: "${UKC_WORKSPACE:=$HOME/github/unikraft-cloud}"
# The second mutagen session: this repository, at the same path. bb loads the
# plugins in bb-plugins/ from that path.
: "${UKC_KIT_SESSION:=remote-dev-ghost-in-the-shell}"
: "${UKC_KIT_REPO:=$repo_dir}"
