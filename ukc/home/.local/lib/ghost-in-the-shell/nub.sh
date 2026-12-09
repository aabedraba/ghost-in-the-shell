#!/bin/sh
# Install nub into ~/.nub and link nub, nubx, and nubr into ~/.local/bin.
#
#   sh nub.sh [latest|<release tag>]
#
# The layout is the one the upstream installer writes, so `nub upgrade` still
# works in place. The upstream installer is not used, because it edits a shell
# profile, and ~/.local/bin is already on the PATH of the machine. nub finds its
# launcher next to the real binary, so the links point into ~/.nub/bin.
#
# Every failure exits 0 on purpose, so that one network problem does not stop
# the other scripts. The Dockerfile checks each binary at the end.
set -e
version=${1:-latest}

if command -v nub >/dev/null 2>&1; then
  exit 0
fi

case "$(uname -m)" in
  aarch64|arm64) target=linux-arm64 ;;
  x86_64) target=linux-x64 ;;
  *) echo "nub: no build for $(uname -m)" >&2; exit 0 ;;
esac
if ldd --version 2>&1 | grep -qi musl; then
  target="$target-musl"
fi

if [ "$version" = latest ]; then
  base=https://github.com/nubjs/nub/releases/latest/download
else
  base="https://github.com/nubjs/nub/releases/download/$version"
fi
url="$base/nub-$target.tar.gz"

d=$(mktemp -d)
trap 'rm -rf "$d"' EXIT
curl -fsSL "$url" -o "$d/nub.tar.gz" || { echo "nub: the download failed" >&2; exit 0; }
curl -fsSL "$url.sha256" -o "$d/nub.sha256" || { echo "nub: the checksum download failed" >&2; exit 0; }
sed 's| .*| nub.tar.gz|' "$d/nub.sha256" > "$d/nub.check"
(cd "$d" && sha256sum -c nub.check >/dev/null) || { echo "nub: the checksum does not match" >&2; exit 0; }
mkdir -p "$HOME/.nub" "$HOME/.local/bin"
tar -xzf "$d/nub.tar.gz" -C "$HOME/.nub"
for name in nub nubx nubr; do
  [ "$name" = nub ] || ln -sf nub "$HOME/.nub/bin/$name"
  ln -sf "$HOME/.nub/bin/$name" "$HOME/.local/bin/$name"
done
