# The settings that build.sh, up.sh, sync.sh, and push-home.sh share. Each
# script sources this file. Set a variable in the environment to override it.
#
# Each file in ukc/machines/ holds the settings of one machine. UKC_MACHINE
# selects the file. If UKC_MACHINE is not set, the name in ukc/machine.local
# selects it, so that each Mac keeps its own machine. If that file is not
# there, the machine is remote-dev.
#
# BB_VERSION follows the bb desktop app, because a host package speaks only
# to a server of its own protocol version.
ukc_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo_dir="$(dirname "$ukc_dir")"

if [[ -z "${UKC_MACHINE:-}" && -f "$ukc_dir/machine.local" ]]; then
  UKC_MACHINE=$(tr -d '[:space:]' < "$ukc_dir/machine.local")
fi
: "${UKC_MACHINE:=remote-dev}"
machine_file="$ukc_dir/machines/$UKC_MACHINE.sh"
if [[ ! -f "$machine_file" ]]; then
  echo "machine $UKC_MACHINE has no settings file at $machine_file" >&2
  exit 1
fi

bb_app_package=/Applications/bb.app/Contents/Resources/app.asar.unpacked/node_modules/bb-app/package.json
: "${BB_VERSION:=$(jq -r .version "$bb_app_package")}"

source "$machine_file"

: "${UKC_METRO:=fra}"
: "${UKC_NAME:=$UKC_MACHINE}"
: "${UKC_IMAGE:=$UKC_ORG/remote-dev:$BB_VERSION}"
# The root volume holds the whole machine. The platform cannot resize or
# rename a volume, so a new size or name needs a copy. ukc/reference.md tells how.
: "${UKC_ROOT_VOLUME:=$UKC_NAME}"
: "${UKC_SSH_PORT:=2222}"
: "${UKC_SSH_ALIAS:=$UKC_NAME}"
: "${UKC_PUBKEY_FILE:=$HOME/.ssh/id_ed25519.pub}"

# A profile of the unikraft CLI holds the token of one organisation.
if [[ -n "${UKC_PROFILE:-}" ]]; then
  export UNIKRAFT_PROFILE="$UKC_PROFILE"
fi
