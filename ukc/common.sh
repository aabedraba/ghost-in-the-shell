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
# Unikraft Cloud cannot resize a volume. To grow one, make a volume with a
# new name, copy the data, and change the name here. The README tells how.
: "${UKC_HOME_VOLUME:=ukc-home-v2}"
: "${UKC_WORKSPACE_VOLUME:=ukc-workspace-v2}"
: "${UKC_HOME_SIZE:=40GiB}"
: "${UKC_WORKSPACE_SIZE:=10GiB}"
: "${UKC_SSH_PORT:=2222}"
: "${UKC_SSH_ALIAS:=remote-dev}"
: "${UKC_PUBKEY_FILE:=$HOME/.ssh/id_ed25519.pub}"
: "${UKC_WORKSPACE:=$HOME/github/unikraft-cloud}"
