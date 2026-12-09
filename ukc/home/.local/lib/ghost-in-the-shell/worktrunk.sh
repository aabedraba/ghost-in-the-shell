#!/bin/sh
# Install the worktrunk `wt` and `git-wt` binaries into ~/.local/bin.
#
#   sh worktrunk.sh [latest|<release tag>]
#
# The home stage of ukc/Dockerfile installs no xz and no cargo, so worktrunk's
# own installer fails, because it unpacks a .tar.xz. The lzma module of python3
# unpacks the asset here instead.
#
# Every failure exits 0, for the reason that nub.sh gives.
set -e
version=${1:-latest}

if command -v wt >/dev/null 2>&1; then
  exit 0
fi

case "$(uname -m)" in
  aarch64|arm64) target=aarch64-unknown-linux-musl ;;
  x86_64) target=x86_64-unknown-linux-musl ;;
  *) echo "worktrunk: no build for $(uname -m)" >&2; exit 0 ;;
esac

if [ "$version" = latest ]; then
  base=https://github.com/max-sixty/worktrunk/releases/latest/download
else
  base="https://github.com/max-sixty/worktrunk/releases/download/$version"
fi
url="$base/worktrunk-$target.tar.xz"

d=$(mktemp -d)
trap 'rm -rf "$d"' EXIT
curl -fsSL "$url" -o "$d/wt.tar.xz" || { echo "worktrunk: the download failed" >&2; exit 0; }
curl -fsSL "$url.sha256" -o "$d/wt.sha256" || { echo "worktrunk: the checksum download failed" >&2; exit 0; }
sed 's| .*| wt.tar.xz|' "$d/wt.sha256" > "$d/wt.check"
(cd "$d" && sha256sum -c wt.check >/dev/null) || { echo "worktrunk: the checksum does not match" >&2; exit 0; }
python3 -c 'import lzma,sys,shutil; shutil.copyfileobj(lzma.open(sys.argv[1]), sys.stdout.buffer)' "$d/wt.tar.xz" > "$d/wt.tar"
tar -xf "$d/wt.tar" --strip-components 1 -C "$d"
mkdir -p "$HOME/.local/bin"
install -m 0755 "$d/wt" "$d/git-wt" "$HOME/.local/bin/"
