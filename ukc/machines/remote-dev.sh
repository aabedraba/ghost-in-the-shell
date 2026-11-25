# The work machine. common.sh sources this file. With no UKC_PROFILE, the
# unikraft CLI uses its active profile.
: "${UKC_ORG:=abdallah_unikraft}"
: "${UKC_MEMORY:=16384}"
: "${UKC_VCPUS:=8}"
: "${UKC_ROOT_SIZE:=200GiB}"
: "${UKC_BB_SERVER_URL:=https://abdallah-unikraft.getbb.app}"
# One mutagen session for each entry: "<session> <configuration in ukc/> <Mac path>".
# bb loads the plugins in bb-plugins/ from the path of this repository, so the
# machine needs this repository at the same path.
UKC_SYNC=(
  "remote-dev mutagen.yml $HOME/github/unikraft-cloud"
  "remote-dev-ghost-in-the-shell mutagen-ghost-in-the-shell.yml $repo_dir"
)
