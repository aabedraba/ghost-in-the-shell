# The personal machine. common.sh sources this file.
: "${UKC_PROFILE:=aabedraba}"
: "${UKC_ORG:=aabedraba}"
: "${UKC_MEMORY:=8192}"
: "${UKC_VCPUS:=4}"
: "${UKC_ROOT_SIZE:=100GiB}"
: "${UKC_BB_SERVER_URL:=https://abedraba.getbb.app}"
# This repository is in ~/github/aabedraba, so the first session holds it.
# mutagen.yml keeps the dist folders of bb-plugins/ in the sync for it.
UKC_SYNC=(
  "personal-dev-aabedraba mutagen.yml $HOME/github/aabedraba"
  "personal-dev-tatreez-io mutagen.yml $HOME/github/tatreez-io"
)
