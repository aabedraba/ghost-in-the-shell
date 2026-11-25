#!/usr/bin/env bash
# Create the Unikraft Cloud machine: one volume, one service group, one
# instance. Then write ukc/ssh-config.<alias>.local with its hostname.
#
# The service group holds the public hostname. An instance that is deleted
# and created again in the same group keeps the hostname, so the ssh config
# stays valid. A group made on its own is persistent, and a group that an
# instance makes for itself goes away with that instance.
#
# Each step is safe to run twice: it checks for the resource first. A `get`
# takes the metro as a prefix of the name, and a `create` takes --metro.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"

exists() { unikraft "$1" get "$UKC_METRO/$2" -o json >/dev/null 2>&1; }

volume() {
  if exists volumes "$1"; then
    echo "volume $1 exists"
  else
    unikraft volumes create --metro "$UKC_METRO" --name "$1" --size "$2"
  fi
}

volume "$UKC_ROOT_VOLUME" "$UKC_ROOT_SIZE"

if exists services "$UKC_NAME"; then
  echo "service group $UKC_NAME exists"
else
  unikraft services create --metro "$UKC_METRO" --name "$UKC_NAME" \
    --service "$UKC_SSH_PORT:22/tls"
fi

# The metro keeps a cache of the image under index.<metro>.unikraft.cloud,
# and a tag in that cache can point at an older build. The digest of the
# registry copy pins the build that build.sh pushed last.
digest=$(unikraft images list -o json | jq -r --arg ref "$UKC_IMAGE" '.[] | select(.ref == $ref) | .digest')
[[ -n "$digest" ]] || { echo "image $UKC_IMAGE is not in the registry; run ukc/build.sh" >&2; exit 1; }

if exists instances "$UKC_NAME"; then
  echo "instance $UKC_NAME exists"
else
  # The entrypoint makes these folders for mutagen, with agent as the owner.
  sync_dirs=()
  for entry in "${UKC_SYNC[@]}"; do sync_dirs+=("${entry#* * }"); done
  unikraft instances create \
    --metro "$UKC_METRO" \
    --name "$UKC_NAME" \
    --image "${UKC_IMAGE%%:*}@$digest" \
    --memory "$UKC_MEMORY" \
    --vcpus "$UKC_VCPUS" \
    --service "$UKC_NAME" \
    --scale-to-zero policy=off \
    --restart on-failure \
    --volume "$UKC_ROOT_VOLUME:/mnt/root" \
    --env "PUBKEY=$(cat "$UKC_PUBKEY_FILE")" \
    --env "UKC_HOSTNAME=$UKC_NAME" \
    --env "BB_SERVER_URL=$UKC_BB_SERVER_URL" \
    --env "UKC_DIRS=$(IFS=:; printf '%s' "${sync_dirs[*]}")" \
    --tag ukc-trial \
    --autostart
fi

# The restart policy does not cover a kernel panic or a reboot from inside
# the machine: the instance stays stopped. A start each minute is a watchdog,
# and it does nothing to a running instance. `instances create` has no flag
# for a schedule, so the API adds it.
uuid=$(unikraft instances get "$UKC_METRO/$UKC_NAME" -o json | jq -r '.[0].uuid')
if unikraft api "/v1/instances/$uuid" --metro "$UKC_METRO" |
  jq -e '.data.instances[0].schedules[]? | select(.name == "watchdog-start")' >/dev/null; then
  echo "schedule watchdog-start exists"
else
  unikraft api "/v1/instances/$uuid" -X PATCH --metro "$UKC_METRO" \
    '{"prop":"schedules","op":"add","value":[{"name":"watchdog-start","when":"*-*-* *:*:00","action":"start"}]}' >/dev/null
fi

fqdn=$(unikraft services get "$UKC_METRO/$UKC_NAME" -o json | jq -r '.[0].domains[0].fqdn // empty')
[[ -n "$fqdn" ]] || { echo "no fqdn found on service group $UKC_NAME" >&2; exit 1; }

sed -e "s|@HOSTNAME@|$fqdn|" -e "s|@PORT@|$UKC_SSH_PORT|" \
  -e "s|@ALIAS@|$UKC_SSH_ALIAS|g" \
  "$ukc_dir/ssh-config" > "$ukc_dir/ssh-config.$UKC_SSH_ALIAS.local"

cat <<EOF
instance:  $UKC_NAME
hostname:  $fqdn
ssh:       ssh $UKC_SSH_ALIAS

Add this line to ~/.ssh/config once:
  Include $ukc_dir/ssh-config.*.local
EOF
