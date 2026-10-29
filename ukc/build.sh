#!/usr/bin/env bash
# Build the image of the Unikraft Cloud trial machine and push it.
#
#   ukc/build.sh            build and push $UKC_IMAGE
#   ukc/build.sh --local    build with docker only, to check the image size
#                           and run the entrypoint on the Mac
#
# build-kit.sh writes the generated half of the sbx kit. The kit's home
# directory is then copied to ukc/home, because the Docker build context is
# ukc/ and a COPY cannot reach outside it.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"

"$repo_dir/build-kit.sh"
rm -rf "$ukc_dir/home"
cp -R "$repo_dir/sbx-kit/files/home" "$ukc_dir/home"

if [[ "${1:-}" == --local ]]; then
  docker build --build-arg "BB_VERSION=$BB_VERSION" -t "remote-dev:$BB_VERSION" "$ukc_dir"
  docker image inspect --format 'image size: {{.Size}} bytes' "remote-dev:$BB_VERSION"
  exit 0
fi

# unikraft build finds BuildKit through the Docker socket at
# /var/run/docker.sock or at $DOCKER_HOST. OrbStack with no admin rights
# makes no /var/run/docker.sock, so use the socket of the Docker context.
if [[ -z "${DOCKER_HOST:-}" && ! -S /var/run/docker.sock ]]; then
  DOCKER_HOST=$(docker context inspect --format '{{.Endpoints.docker.Host}}')
  export DOCKER_HOST
fi

unikraft build "$ukc_dir" --build-arg "BB_VERSION=$BB_VERSION" --output "$UKC_IMAGE" "$@"
