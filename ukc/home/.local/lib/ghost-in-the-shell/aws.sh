#!/bin/sh
# Install AWS CLI v2 into ~/.local/aws-cli and link it into ~/.local/bin.
#
#   sh aws.sh
#
# The install needs no root, so it works as agent, and on Unikraft Cloud it
# lands on the home volume and stays after a reboot. ~/.aws/config comes from
# ukc/build-home.sh. The SSO token does not: log in on each machine with
# `aws sso login --sso-session unikraft --use-device-code`.
#
# Every failure exits 0, for the reason that nub.sh gives.
set -e

if command -v aws >/dev/null 2>&1; then
  exit 0
fi

case "$(uname -m)" in
  aarch64|arm64) arch=aarch64 ;;
  x86_64) arch=x86_64 ;;
  *) echo "aws: no build for $(uname -m)" >&2; exit 0 ;;
esac

d=$(mktemp -d)
trap 'rm -rf "$d"' EXIT
curl -fsSL "https://awscli.amazonaws.com/awscli-exe-linux-$arch.zip" -o "$d/aws.zip" ||
  { echo "aws: the download failed" >&2; exit 0; }
if command -v unzip >/dev/null 2>&1; then
  unzip -q "$d/aws.zip" -d "$d"
elif command -v python3 >/dev/null 2>&1; then
  python3 -m zipfile -e "$d/aws.zip" "$d"
  chmod -R u+x "$d/aws"
else
  echo "aws: no unzip and no python3 to unpack the installer" >&2; exit 0
fi
mkdir -p "$HOME/.local/bin"
"$d/aws/install" --install-dir "$HOME/.local/aws-cli" --bin-dir "$HOME/.local/bin" >/dev/null ||
  { echo "aws: the installer failed" >&2; exit 0; }
