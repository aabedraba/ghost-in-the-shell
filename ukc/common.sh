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
: "${UKC_NAME:=remote-dev}"
: "${UKC_IMAGE:=$UKC_ORG/remote-dev:$BB_VERSION}"
: "${UKC_MEMORY:=16384}"
: "${UKC_VCPUS:=8}"
# The root volume holds the whole machine. The platform cannot resize or
# rename a volume, so a new size or name needs a copy. The README tells how.
: "${UKC_ROOT_VOLUME:=remote-dev}"
: "${UKC_ROOT_SIZE:=200GiB}"
: "${UKC_SSH_PORT:=2222}"
: "${UKC_SSH_ALIAS:=$UKC_NAME}"
: "${UKC_PUBKEY_FILE:=$HOME/.ssh/id_ed25519.pub}"
: "${UKC_WORKSPACE:=$HOME/github/unikraft-cloud}"
# The second mutagen session: this repository, at the same path. bb loads the
# plugins in bb-plugins/ from that path.
: "${UKC_KIT_SESSION:=remote-dev-ghost-in-the-shell}"
: "${UKC_KIT_REPO:=$repo_dir}"
