# syntax=docker/dockerfile:1

# The image of the Unikraft Cloud trial machine. See ukc/README.md.
#
# Three stages:
#   bb    the bb host package, pinned to the version of the bb desktop app
#   home  /home/agent as the sbx kit makes it, with the same scripts
#   final sshd, the tools, Docker, the bb package, and the home as a seed
#
# The rootfs of a Unikraft Cloud instance does not persist. A volume mounts
# at /home/agent and hides the image's copy, so the final stage keeps the
# home under /opt/ukc/home-seed, and the entrypoint copies it on the first
# boot.
#
# npm runs here because the image build has no nub. The rule for nub is
# about the Mac and the sandbox shell, not about a Dockerfile.

ARG BB_VERSION
# The major version only. Docker rebuilds node:24-trixie-slim for each Node.js
# 24 release and each Debian 13 point release, so each build gets the fixes.
# An exact version tag stops at the day of its release. The `engines` field of
# the bb-app package.json gives the majors that bb accepts.
ARG NODE_VERSION=24

# ----------------------------------------------------------------------------
# bb: the host package and its native modules. Copied from the ROM Dockerfile
# in unikraft-labs/bb-sandbox-bastion, which runs the same daemon.
FROM node:${NODE_VERSION}-trixie-slim AS bb

ARG BB_VERSION

RUN test -n "${BB_VERSION}" || \
    (echo "BB_VERSION is required" >&2; exit 1)

# node-pty and @parcel/watcher are native. npm from version 12 on refuses to
# run an install script unless each package that needs one is named.
RUN set -eux; \
    allow=""; \
    if [ "$(npm --version | cut -d. -f1)" -ge 12 ]; then \
      allow="--allow-scripts=better-sqlite3,node-pty,@parcel/watcher"; \
    fi; \
    npm install --global --prefix /opt/bb ${allow} "bb-app@${BB_VERSION}"

# The daemon and the enrol command are all this machine runs. The web
# application, the bb server, and its database driver are the bulk of the
# package. Each native module must load before the build continues.
RUN set -eux; \
    tree=/opt/bb/lib/node_modules/bb-app; \
    cd "${tree}"; \
    node -e "const deps = require('./package.json').dependencies; \
      for (const m of ['node-pty', '@parcel/watcher', 'fs-native-extensions']) \
        if (m in deps) require(m)"; \
    rm -rf "${tree}/server" "${tree}/app" \
           "${tree}/node_modules/npm" \
           "${tree}/node_modules/better-sqlite3"

# ----------------------------------------------------------------------------
# home: replay the sbx kit into /home/agent. build.sh copies
# sbx-kit/files/home to ukc/home first. The install order is the one in
# sbx-kit/spec.yaml. Each kit script exits 0 on a failure, so the stage checks
# the binaries at the end and fails the build when one is absent.
FROM node:${NODE_VERSION}-trixie-slim AS home

ARG WORKTRUNK_VERSION=latest
ARG NUB_VERSION=latest

# python3 unpacks the worktrunk .tar.xz in worktrunk.sh. It stays in this
# stage only.
RUN set -eux; \
    apt-get update; \
    apt-get install --yes --no-install-recommends \
      ca-certificates curl git jq python3 zsh fzf tmux openssh-client unzip; \
    rm -rf /var/lib/apt/lists/*

# The node image holds a `node` user with uid 1000. The agent must be uid
# 1000 too, the same as in the sbx container, so mutagen keeps one owner.
RUN set -eux; \
    userdel -r node; \
    useradd --uid 1000 --create-home --shell /usr/bin/zsh agent

COPY --chown=agent:agent home/ /home/agent/

# shell.sh compiles the host terminfo and sets the login shell. It runs as
# root. The packages it installs are already here.
RUN sh /home/agent/.local/lib/ghost-in-the-shell/shell.sh

USER agent
WORKDIR /home/agent
ENV HOME=/home/agent
ENV PATH=/home/agent/.local/bin:/usr/local/bin:/usr/bin:/bin

# Claude Code comes before worktrunk-plugin.sh, which needs `claude` on PATH.
# In the sbx container the image holds it already.
RUN set -eux; \
    lib=/home/agent/.local/lib/ghost-in-the-shell; \
    sh "$lib/worktrunk.sh" "${WORKTRUNK_VERSION}"; \
    sh "$lib/nub.sh" "${NUB_VERSION}"; \
    curl -fsSL https://claude.ai/install.sh | bash; \
    sh "$lib/worktrunk-plugin.sh"; \
    sh "$lib/settings.sh"; \
    sh "$lib/aws.sh"; \
    mkdir -p /home/agent/.local/bin; \
    install -m 0755 /home/agent/.local/share/ghost-in-the-shell/bin/* /home/agent/.local/bin/; \
    sh "$lib/zsh.sh"; \
    git config --global include.path /home/agent/.gitconfig-ghost-in-the-shell; \
    test -x /home/agent/.local/bin/wt; \
    test -x /home/agent/.local/bin/nub; \
    test -x /home/agent/.local/bin/claude; \
    test -x /home/agent/.local/bin/aws; \
    test -d /home/agent/.oh-my-zsh; \
    rm -rf /home/agent/.oh-my-zsh/.git /home/agent/.npm /home/agent/.cache

# ----------------------------------------------------------------------------
# final: what boots on Unikraft Cloud.
FROM node:${NODE_VERSION}-trixie-slim

ARG BB_VERSION

RUN set -eux; \
    apt-get update; \
    apt-get install --yes --no-install-recommends \
      openssh-server ca-certificates curl git jq zsh fzf tmux procps less xz-utils sudo locales unzip make; \
    rm -rf /var/lib/apt/lists/*; \
    mkdir -p /run/sshd; \
    sed -i 's/^# *\(en_US.UTF-8 UTF-8\)/\1/' /etc/locale.gen; \
    locale-gen

# The Mac sends LANG=en_US.UTF-8 over ssh. Without that locale, zsh falls back
# to POSIX and counts each byte of a UTF-8 prompt character as one column,
# so the cursor goes to the wrong place.
ENV LANG=en_US.UTF-8

# bb runs the schedules of its automations in the time zone of the machine
# that runs the bb server. The Mac is in Spain, so this machine is too. The
# daemon loop clears the environment, so TZ is not enough.
RUN ln -sf /usr/share/zoneinfo/Europe/Madrid /etc/localtime && \
    echo Europe/Madrid > /etc/timezone

# Node is in /usr/local, which root owns, so `npm install -g` as agent fails.
# bb installs itself with `npm install -g` when the server moves here. This
# is the global npmrc, so the daemon reads it too, with no environment.
RUN printf 'prefix=/home/agent/.local\n' > /usr/local/etc/npmrc

# Docker Engine, from Docker's own apt repository. The kernel has no
# nftables, so iptables uses the legacy back end.
#
# docker-daemon.json puts the Docker data on the system volume, because
# containerd cannot put its overlays on the overlay of the system layer. It
# also turns ip6tables off, because the kernel has no nat table for IPv6. The
# entrypoint starts dockerd.
RUN set -eux; \
    install -d -m 0755 /etc/apt/keyrings; \
    curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc; \
    chmod a+r /etc/apt/keyrings/docker.asc; \
    . /etc/os-release; \
    printf 'deb [arch=%s signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/debian %s stable\n' \
      "$(dpkg --print-architecture)" "${VERSION_CODENAME}" > /etc/apt/sources.list.d/docker.list; \
    apt-get update; \
    apt-get install --yes --no-install-recommends \
      docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin; \
    rm -rf /var/lib/apt/lists/*; \
    update-alternatives --set iptables /usr/sbin/iptables-legacy; \
    update-alternatives --set ip6tables /usr/sbin/ip6tables-legacy

# Tailscale, from Tailscale's own apt repository. The entrypoint starts
# tailscaled with its state on the system volume.
RUN set -eux; \
    . /etc/os-release; \
    curl -fsSL "https://pkgs.tailscale.com/stable/debian/${VERSION_CODENAME}.noarmor.gpg" \
      -o /usr/share/keyrings/tailscale-archive-keyring.gpg; \
    curl -fsSL "https://pkgs.tailscale.com/stable/debian/${VERSION_CODENAME}.tailscale-keyring.list" \
      -o /etc/apt/sources.list.d/tailscale.list; \
    apt-get update; \
    apt-get install --yes --no-install-recommends tailscale; \
    rm -rf /var/lib/apt/lists/*; \
    tailscale version

# zig is the C and C++ compiler. The wrappers give zig's tools the names that
# make, CMake, and autoconf call. `latest` is the newest release in the index
# on ziglang.org, which also holds the checksum of each tarball.
ARG ZIG_VERSION=latest
RUN set -eux; \
    index=$(curl -fsSL https://ziglang.org/download/index.json); \
    version=${ZIG_VERSION}; \
    if [ "$version" = latest ]; then \
      version=$(printf '%s' "$index" | jq -r 'keys | map(select(. != "master")) | sort_by(split(".") | map(tonumber)) | last'); \
    fi; \
    tarball=$(printf '%s' "$index" | jq -r --arg v "$version" --arg t "$(uname -m)-linux" '.[$v][$t] | "\(.tarball) \(.shasum)"'); \
    curl -fsSL "${tarball% *}" -o /tmp/zig.tar.xz; \
    echo "${tarball#* }  /tmp/zig.tar.xz" | sha256sum -c -; \
    install -d /opt/zig; \
    tar -xJf /tmp/zig.tar.xz -C /opt/zig --strip-components=1; \
    rm /tmp/zig.tar.xz; \
    ln -s /opt/zig/zig /usr/local/bin/zig; \
    for tool in cc c++ ar ranlib; do \
      printf '#!/bin/sh\nexec /opt/zig/zig %s "$@"\n' "$tool" > "/usr/local/bin/$tool"; \
      chmod 0755 "/usr/local/bin/$tool"; \
    done; \
    zig version

# Go, from go.dev. `latest` is the newest stable release in the list on
# go.dev, which also holds the checksum of each archive. GOPATH stays at
# ~/go on the home volume, so the module cache and the tools that
# `go install` puts in ~/go/bin stay after a restart.
ARG GO_VERSION=latest
RUN set -eux; \
    archive=$(curl -fsSL 'https://go.dev/dl/?mode=json&include=all' | \
      jq -r --arg v "${GO_VERSION#go}" --arg a "$(dpkg --print-architecture)" \
        '[.[] | select(.stable and ($v == "latest" or .version == "go\($v)"))][0].files[] | select(.os == "linux" and .arch == $a and .kind == "archive") | "\(.filename) \(.sha256)"'); \
    curl -fsSL "https://go.dev/dl/${archive% *}" -o /tmp/go.tar.gz; \
    echo "${archive#* }  /tmp/go.tar.gz" | sha256sum -c -; \
    tar -xzf /tmp/go.tar.gz -C /usr/local; \
    rm /tmp/go.tar.gz; \
    /usr/local/go/bin/go version

# Deno, from its GitHub release. `latest` is the version in release-latest.txt
# on dl.deno.land. Each zip in the release has a .sha256sum file next to it.
ARG DENO_VERSION=latest
RUN set -eux; \
    version=${DENO_VERSION}; \
    [ "$version" != latest ] || version=$(curl -fsSL https://dl.deno.land/release-latest.txt); \
    zip="deno-$(uname -m)-unknown-linux-gnu.zip"; \
    url="https://github.com/denoland/deno/releases/download/v${version#v}/$zip"; \
    cd /tmp; \
    curl -fsSLO "$url"; \
    curl -fsSL "$url.sha256sum" | sha256sum -c -; \
    unzip -q "$zip" -d /usr/local/bin; \
    rm "$zip"; \
    deno --version

# ttt, the terminal editor, from its GitHub release. The release has no
# checksum file, so the checksums come from the Homebrew formula in
# eugenioenko/homebrew-ttt. Change the version and the checksums together.
# The Open on host bb plugin starts `ttt .` in the terminal of a thread.
ARG TTT_VERSION=1.9.0
RUN set -eux; \
    arch=$(dpkg --print-architecture); \
    case "$arch" in \
      amd64) sum=6dfa4252a6d6fd17c17fdcc32cee051801bc09cf6e955d215456019357936ccb ;; \
      arm64) sum=6a97d68982d0b984f855e483d3649c0edbbc9080b8b1912c7dd9a1773ecc644e ;; \
    esac; \
    curl -fsSL "https://github.com/eugenioenko/ttt/releases/download/v${TTT_VERSION}/ttt-linux-$arch" -o /tmp/ttt; \
    echo "$sum  /tmp/ttt" | sha256sum -c -; \
    install -m 0755 /tmp/ttt /usr/local/bin/ttt; \
    rm /tmp/ttt; \
    ttt --version

# No --create-home: the volume supplies the home, and the entrypoint seeds it.
# The password `*` means no password and not a locked account. useradd writes
# `!`, which is a lock, and sshd with UsePAM off refuses a locked account.
# The docker group gives agent the Docker socket with no sudo.
#
# sudo needs no password, the same as in the sbx container. A package that
# sudo installs goes to the system layer and stays until the next image, so a
# tool that every thread needs goes in this file.
RUN set -eux; \
    userdel -r node; \
    useradd --uid 1000 --groups docker --shell /usr/bin/zsh --password '*' agent; \
    install -d -o agent -g agent -m 0755 /home/agent; \
    printf 'agent ALL=(ALL) NOPASSWD:ALL\n' > /etc/sudoers.d/agent; \
    chmod 0440 /etc/sudoers.d/agent; \
    visudo -cf /etc/sudoers.d/agent

COPY --from=bb /opt/bb /opt/bb
COPY --from=home /home/agent /opt/ukc/home-seed
COPY --from=home /usr/share/terminfo /usr/share/terminfo
COPY sshd_config /etc/ssh/sshd_config
COPY docker-daemon.json /etc/docker/daemon.json
COPY entrypoint.sh /usr/local/bin/ukc-entrypoint
COPY daemon-loop.sh /usr/local/bin/ukc-daemon-loop

# A non-interactive ssh command reads /etc/zsh/zshenv only, and a bash from
# a tool reads /etc/profile.d. Both must find claude, wt, nub, bb, go, and the
# tools in ~/go/bin, and the prompt in the kit .zshrc reads MACHINE_KIND. CC
# and CXX send Go's cgo and the $(CXX) of make to the zig wrappers, because
# their defaults are gcc and g++, which the image does not hold.
#
# image-id changes when this layer or a layer above it builds again, and so
# with each change to the image. The entrypoint starts a new system layer when
# it changes.
RUN set -eux; \
    chmod 0755 /usr/local/bin/ukc-entrypoint /usr/local/bin/ukc-daemon-loop; \
    echo "${BB_VERSION}" > /opt/ukc/bb-version; \
    cat /proc/sys/kernel/random/uuid > /opt/ukc/image-id; \
    line='export PATH="/opt/bb/bin:$HOME/.local/bin:/usr/local/go/bin:$HOME/go/bin:$PATH" MACHINE_KIND=ukc CC=cc CXX=c++'; \
    printf '\n%s\n' "$line" >> /etc/zsh/zshenv; \
    printf '%s\n' "$line" > /etc/profile.d/ukc.sh

ENV PATH=/opt/bb/bin:/home/agent/.local/bin:/usr/local/bin:/usr/bin:/bin

CMD ["/usr/local/bin/ukc-entrypoint"]
