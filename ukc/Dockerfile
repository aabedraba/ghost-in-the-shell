# syntax=docker/dockerfile:1

# The image of the Unikraft Cloud trial machine. See ukc/README.md.
#
# Five stages:
#   chrome  headless-shell, the Chromium build that Shelley's release metadata
#           names, from boldsoftware/exeuntu
#   node    Node.js from nodejs.org, for bb and for the final image
#   bb      the bb host package, pinned to the version of the bb desktop app
#   home    /home/agent as the sbx kit makes it, with the same scripts
#   final   Ubuntu 24.04 as a full system, as in boldsoftware/exeuntu, with
#           sshd, the tools, Docker, the bb package, and the home as a seed
#
# The rootfs of a Unikraft Cloud instance does not persist. A volume mounts
# at /home/agent and hides the image's copy, so the final stage keeps the
# home under /opt/ukc/home-seed, and the entrypoint copies it on the first
# boot.
#
# npm runs here because the image build has no nub. The rule for nub is
# about the Mac and the sandbox shell, not about a Dockerfile.

ARG BB_VERSION
# The major version only. The node stage takes the newest release of this
# major from nodejs.org at each build, so each build gets the fixes. The
# `engines` field of the bb-app package.json gives the majors that bb accepts.
ARG NODE_VERSION=24

# ----------------------------------------------------------------------------
# chrome: from boldsoftware/exeuntu (Apache License 2.0). Shelley's
# release.json pins the build. On amd64, that build blocks the compromised
# eMudhra intermediates, which no Chromium release does. The version file
# records the release, because the binary's --version does not show it.
FROM ubuntu:24.04 AS chrome
ARG TARGETARCH
SHELL ["/bin/bash", "-euo", "pipefail", "-c"]
RUN apt-get update && \
	apt-get install -y --no-install-recommends ca-certificates curl jq && \
	curl -fsSL --retry 5 --retry-all-errors -o /tmp/release.json https://boldsoftware.github.io/shelley/release.json && \
	build=$(jq -ce --arg p "linux_$TARGETARCH" '.headless_shells[$p] // error("no headless_shells.\($p) in release.json")' /tmp/release.json) && \
	version=$(jq -r .version <<<"$build") && \
	url=$(jq -r .url <<<"$build") && \
	[[ $url == https://github.com/boldsoftware/shelley/releases/download/headless-shell/v"${version#Chromium }"/* ]] && \
	curl -fsSL --retry 5 --retry-all-errors -o /tmp/headless-shell.tar.gz "$url" && \
	tar -xzf /tmp/headless-shell.tar.gz -C / --no-same-owner && \
	[[ -x /headless-shell/headless-shell ]] && \
	sum=$(sha256sum /headless-shell/headless-shell | cut -d' ' -f1) && \
	printf '%s\nsha256 %s\n' "$version" "$sum" > /headless-shell/headless-shell-version.txt

# ----------------------------------------------------------------------------
# node: the official Node.js binaries need glibc 2.28 or later, so they run
# on Ubuntu 24.04. SHASUMS256.txt next to each release holds the checksums.
FROM ubuntu:24.04 AS node
ARG NODE_VERSION
RUN set -eux; \
    apt-get update; \
    apt-get install --yes --no-install-recommends ca-certificates curl jq xz-utils; \
    rm -rf /var/lib/apt/lists/*; \
    version=$(curl -fsSL https://nodejs.org/dist/index.json | \
      jq -r --arg m "v${NODE_VERSION}." 'map(select(.version | startswith($m)))[0].version'); \
    case "$(dpkg --print-architecture)" in amd64) arch=x64 ;; arm64) arch=arm64 ;; esac; \
    file="node-${version}-linux-${arch}.tar.xz"; \
    cd /tmp; \
    curl -fsSLO "https://nodejs.org/dist/${version}/${file}"; \
    curl -fsSL "https://nodejs.org/dist/${version}/SHASUMS256.txt" | grep " ${file}\$" | sha256sum -c -; \
    tar -xJf "$file" -C /usr/local --strip-components=1 --no-same-owner \
      --exclude=CHANGELOG.md --exclude=LICENSE --exclude=README.md; \
    rm "$file"; \
    node --version

# ----------------------------------------------------------------------------
# bb: the host package and its native modules. Copied from the ROM Dockerfile
# in unikraft-labs/bb-sandbox-bastion, which runs the same daemon.
FROM node AS bb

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
FROM ubuntu:24.04 AS home

ARG WORKTRUNK_VERSION=latest
ARG NUB_VERSION=latest

# python3 unpacks the worktrunk .tar.xz in worktrunk.sh. It stays in this
# stage only.
RUN set -eux; \
    apt-get update; \
    apt-get install --yes --no-install-recommends \
      ca-certificates curl git jq python3 zsh fzf tmux openssh-client unzip; \
    rm -rf /var/lib/apt/lists/*

# The Ubuntu image holds an `ubuntu` user with uid 1000. The agent must be
# uid 1000 too, the same as in the sbx container, so mutagen keeps one owner.
RUN set -eux; \
    usermod --login agent --home /home/agent --move-home --shell /usr/bin/zsh ubuntu; \
    groupmod --new-name agent ubuntu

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
FROM ubuntu:24.04

ARG BB_VERSION

SHELL ["/bin/bash", "-euxo", "pipefail", "-c"]

# A full Ubuntu system, not the minimal container image. From
# boldsoftware/exeuntu, with zsh, fzf, tmux, and xz-utils added for the kit,
# and without Ubuntu's Docker packages, which are older than Docker's own:
#   - dist-upgrade takes the security fixes that came after the base image.
#   - unminimize and the reinstall of each package put back the man pages and
#     the documentation that the container image removes.
#   - The package list is a server with build tools, browser libraries, and
#     fonts.
#   - openssh-server makes host keys at install. Each machine makes its own
#     instead, so the image holds none.
#   - systemd-resolved goes, because the platform writes /etc/resolv.conf at
#     each boot.
RUN set -eux; \
    rm -f /etc/dpkg/dpkg.cfg.d/excludes /etc/dpkg/dpkg.cfg.d/01_nodoc; \
    apt-get update; \
    DEBIAN_FRONTEND=noninteractive apt-get -y \
      -o Dpkg::Options::=--force-confold \
      -o Dpkg::Options::=--force-confdef \
      dist-upgrade; \
    echo 'debconf debconf/frontend select Noninteractive' | debconf-set-selections; \
    echo 'pbuilder pbuilder/mirrorsite string http://archive.ubuntu.com/ubuntu' | debconf-set-selections; \
    echo 'y' | DEBIAN_FRONTEND=noninteractive unminimize; \
    DEBIAN_FRONTEND=noninteractive apt-get install -y man-db; \
    DEBIAN_FRONTEND=noninteractive apt-get install -y --reinstall $(dpkg-query -f '${binary:Package} ' -W); \
    mandb -c; \
    DEBIAN_FRONTEND=noninteractive apt-get install -y \
      ca-certificates wget ripgrep \
      locales locales-all \
      git jq sqlite3 curl vim neovim lsof iproute2 less nginx \
      make python3-pip python-is-python3 tree net-tools file build-essential \
      pipx psmisc bsdmainutils sudo socat \
      openssh-server openssh-client \
      libcap2-bin unzip util-linux rsync \
      iputils-ping netcat-openbsd \
      ubuntu-server ubuntu-dev-tools ubuntu-standard \
      man-db manpages manpages-dev \
      mitmproxy \
      systemd systemd-sysv \
      atop btop iotop ncdu \
      libglib2.0-0 libnss3 libnss3-tools libx11-6 libxcomposite1 libxdamage1 \
      libxext6 libxi6 libxrandr2 libgbm1 libgtk-3-0 \
      fonts-noto-color-emoji fonts-symbola \
      imagemagick ffmpeg \
      bubblewrap \
      dbus-user-session \
      zsh fzf tmux xz-utils; \
    apt-get remove -y pollinate ubuntu-fan; \
    apt-get purge -y systemd-resolved; \
    rm -f /etc/ssh/ssh_host_*_key /etc/ssh/ssh_host_*_key.pub; \
    setcap cap_net_raw=+ep /usr/bin/ping; \
    fc-cache -f; \
    rm -f /usr/sbin/policy-rc.d; \
    rm -rf /var/lib/apt/lists/*

# Docker Engine, from Docker's own apt repository, for the latest release.
# The kernel has no nftables, so iptables uses the legacy back end.
#
# docker-daemon.json puts the Docker data on the system volume, because
# containerd cannot put its overlays on the overlay of the system layer. It
# also turns ip6tables off, because the kernel has no nat table for IPv6. The
# entrypoint starts dockerd.
RUN set -eux; \
    install -d -m 0755 /etc/apt/keyrings; \
    curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc; \
    chmod a+r /etc/apt/keyrings/docker.asc; \
    . /etc/os-release; \
    printf 'deb [arch=%s signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu %s stable\n' \
      "$(dpkg --print-architecture)" "${VERSION_CODENAME}" > /etc/apt/sources.list.d/docker.list; \
    apt-get update; \
    DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin; \
    rm -rf /var/lib/apt/lists/*; \
    update-alternatives --set iptables /usr/sbin/iptables-legacy; \
    update-alternatives --set ip6tables /usr/sbin/ip6tables-legacy; \
    dockerd --version

COPY --from=node /usr/local/ /usr/local/

# The Mac sends LANG=en_US.UTF-8 over ssh. Without that locale, zsh falls back
# to POSIX and counts each byte of a UTF-8 prompt character as one column,
# so the cursor goes to the wrong place.
ENV LANG=en_US.UTF-8

# bb runs the schedules of its automations in the time zone of the machine
# that runs the bb server. The Mac is in Spain, so this machine is too. The
# daemon loop clears the environment, so TZ is not enough.
RUN ln -sf /usr/share/zoneinfo/Europe/Madrid /etc/localtime && \
    echo Europe/Madrid > /etc/timezone

# Codex and OpenCode, with their own installers, for all users. Codex installs
# before the npmrc below, which sends `npm install -g` to the agent's home.
# The OpenCode installer writes to $HOME/.opencode/bin only.
RUN set -eux; \
    npm install --global --prefix /usr/local @openai/codex; \
    codex --version; \
    curl -fsSL https://opencode.ai/install | HOME=/tmp/opencode bash -s -- --no-modify-path; \
    install -m 0755 /tmp/opencode/.opencode/bin/opencode /usr/local/bin/opencode; \
    rm -rf /tmp/opencode; \
    HOME=/tmp/opencode-smoke opencode --version; \
    rm -rf /tmp/opencode-smoke

# Node is in /usr/local, which root owns, so `npm install -g` as agent fails.
# bb installs itself with `npm install -g` when the server moves here. This
# is the global npmrc, so the daemon reads it too, with no environment.
RUN install -d /usr/local/etc && printf 'prefix=/home/agent/.local\n' > /usr/local/etc/npmrc

# Tailscale, from Tailscale's own apt repository. The entrypoint starts
# tailscaled with its state on the system volume.
RUN set -eux; \
    . /etc/os-release; \
    curl -fsSL "https://pkgs.tailscale.com/stable/ubuntu/${VERSION_CODENAME}.noarmor.gpg" \
      -o /usr/share/keyrings/tailscale-archive-keyring.gpg; \
    curl -fsSL "https://pkgs.tailscale.com/stable/ubuntu/${VERSION_CODENAME}.tailscale-keyring.list" \
      -o /etc/apt/sources.list.d/tailscale.list; \
    apt-get update; \
    DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends tailscale; \
    rm -rf /var/lib/apt/lists/*; \
    tailscale version

# zig, as a tool of its own. gcc from build-essential is the C and C++
# compiler, so make, CMake, autoconf, and cgo find it under the usual names.
# `latest` is the newest release in the index on ziglang.org, which also holds
# the checksum of each tarball.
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

# The DuckDB CLI, a single static binary. From boldsoftware/exeuntu.
ARG DUCKDB_VERSION=1.5.5
RUN set -eux; \
    arch=$(dpkg --print-architecture); \
    curl -fsSL "https://install.duckdb.org/v${DUCKDB_VERSION}/duckdb_cli-linux-${arch}.zip" -o /tmp/duckdb.zip; \
    unzip -o /tmp/duckdb.zip -d /usr/local/bin duckdb; \
    rm /tmp/duckdb.zip; \
    chmod 0755 /usr/local/bin/duckdb; \
    duckdb --version

COPY --from=chrome /headless-shell /headless-shell

# systemd, configured as in boldsoftware/exeuntu for a VM with no hardware
# and no console. These settings take effect only when systemd is PID 1.
# ukc-entrypoint starts each service itself, and systemd is not PID 1 in
# that boot. docker, containerd, and tailscaled stay enabled, unlike in
# exeuntu, because a container with a restart policy starts again only when
# dockerd runs.
RUN set -eux; \
    rm -f /etc/systemd/system/multi-user.target.wants/console-setup.service \
          /etc/systemd/system/multi-user.target.wants/ModemManager.service \
          /etc/systemd/system/multi-user.target.wants/snapd.* \
          /etc/systemd/system/multi-user.target.wants/unattended-upgrades.* \
          /etc/systemd/system/multi-user.target.wants/ubuntu-advantage.service; \
    systemctl mask -- getty.target \
      fwupd.service fwupd-refresh.service fwupd-refresh.timer \
      systemd-random-seed.service iscsid.socket dm-event.socket man-db.timer \
      update-notifier-download.timer update-notifier-motd.timer \
      atop-rotate.timer dpkg-db-backup.timer e2scrub_all.timer \
      etc-resolv.conf.mount etc-hosts.mount etc-hostname.mount -.mount \
      systemd-remount-fs.service systemd-sysusers.service \
      systemd-update-done.service systemd-update-utmp.service \
      systemd-journal-catalog-update.service modprobe@.service \
      systemd-modules-load.service systemd-udevd.service \
      systemd-udevd-control.service systemd-udevd-kernel.service \
      systemd-udev-trigger.service systemd-udev-settle.service \
      systemd-hwdb-update.service ubuntu-fan.service ldconfig.service \
      unattended-upgrades.service lxd-installer.socket console-getty.service \
      keyboard-setup.service systemd-ask-password-console.path \
      systemd-ask-password-wall.path ssh.socket ssh.service \
      plymouth.service plymouth-start.service plymouth-quit.service \
      plymouth-quit-wait.service plymouth-read-write.service \
      plymouth-switch-root.service plymouth-switch-root-initramfs.service \
      plymouth-halt.service plymouth-reboot.service plymouth-poweroff.service \
      plymouth-kexec.service apt-daily-upgrade.timer apt-daily.timer \
      plymouth-log.service; \
    systemctl disable getty.target systemd-logind.service nginx.service \
      console-getty.service atop.service getty@.service snapd.socket \
      motd-news.timer motd-news.service \
      apport.service apport-autoreport.timer apport-autoreport.path apport-forward.socket \
      snapd.snap-repair.timer snapd.snap-repair.service udisks2.service ufw.service \
      lvm2-lvmpolld.socket systemd-ask-password-wall.service \
      systemd-ask-password-console.service systemd-machine-id-commit.service \
      systemd-sysctl.service systemd-firstboot.service e2scrub_reap.service \
      atopacct.service sysstat.service multipathd.service; \
    mkdir -p /etc/systemd/system.conf.d /etc/systemd/journald.conf.d; \
    printf '[Manager]\nLogLevel=info\nLogTarget=console\nSystemCallArchitectures=native\nDefaultOOMPolicy=continue\n' \
      > /etc/systemd/system.conf.d/container-overrides.conf; \
    printf '[Journal]\nStorage=persistent\n' > /etc/systemd/journald.conf.d/persistent.conf; \
    systemctl set-default multi-user.target

COPY tmpfiles-tmp.conf /etc/tmpfiles.d/tmp.conf

# The `ubuntu` user of the image becomes `agent`, with uid 1000, as in the
# home stage. The volume supplies the home, and the entrypoint seeds it.
# The password `*` means no password and not a locked account. The image
# writes `!`, which is a lock, and sshd with UsePAM off refuses a locked
# account. The docker group gives agent the Docker socket with no sudo.
#
# sudo needs no password, the same as in the sbx container. verifypw=any lets
# `sudo -v` pass for a user with no password. A package that sudo installs
# goes to the system layer and stays until the next image, so a tool that
# every thread needs goes in this file. Linger gives agent a systemd user
# manager from boot, when systemd is PID 1.
RUN set -eux; \
    usermod --login agent --comment agent --home /home/agent --shell /usr/bin/zsh --password '*' ubuntu; \
    groupmod --new-name agent ubuntu; \
    usermod --append --groups sudo,docker agent; \
    rm -rf /home/ubuntu; \
    install -d -o agent -g agent -m 0755 /home/agent; \
    sed -i 's/^ubuntu:/agent:/' /etc/subuid /etc/subgid; \
    printf 'agent ALL=(ALL) NOPASSWD:ALL\nDefaults:agent verifypw=any\n' > /etc/sudoers.d/agent; \
    chmod 0440 /etc/sudoers.d/agent; \
    visudo -cf /etc/sudoers.d/agent; \
    install -d /var/lib/systemd/linger; \
    touch /var/lib/systemd/linger/agent

COPY --from=bb /opt/bb /opt/bb
COPY --from=home --chown=agent:agent /home/agent /opt/ukc/home-seed
COPY --from=home /usr/share/terminfo /usr/share/terminfo
COPY sshd_config /etc/ssh/sshd_config
COPY docker-daemon.json /etc/docker/daemon.json
COPY entrypoint.sh /usr/local/bin/ukc-entrypoint
COPY daemon-loop.sh /usr/local/bin/ukc-daemon-loop
COPY distrust-emudhra.sh /usr/local/lib/ukc/distrust-emudhra.sh

# Additions to the home seed, which the entrypoint copies on the first boot:
#   - The DuckDB extensions for s3:// and iceberg_scan, so that the first
#     query needs no download. DuckDB keeps extensions for each user and each
#     DuckDB version, so this runs as agent after the CLI.
#   - The eMudhra distrust for headless-shell. See distrust-emudhra.sh.
#   - .hushlogin, together with no update-motd scripts and no /etc/motd, so
#     that no login path prints Ubuntu's message of the day.
RUN set -eux; \
    seed=/opt/ukc/home-seed; \
    runuser -u agent -- env HOME="$seed" duckdb -c "INSTALL httpfs; INSTALL iceberg; INSTALL avro;"; \
    runuser -u agent -- env HOME="$seed" duckdb -c "SET autoinstall_known_extensions=false; LOAD httpfs; LOAD iceberg; LOAD avro;"; \
    runuser -u agent -- env HOME="$seed" bash /usr/local/lib/ukc/distrust-emudhra.sh; \
    certutil -L -d "sql:$seed/.pki/nssdb" | grep -q '^distrusted emSign ECC Root CA - G3  *p,p,p$'; \
    rm -rf /etc/update-motd.d/* /etc/motd; \
    runuser -u agent -- touch "$seed/.hushlogin"

# A non-interactive ssh command reads /etc/zsh/zshenv only, and a bash from
# a tool reads /etc/profile.d. Both must find claude, wt, nub, bb, go,
# headless-shell, and the tools in ~/go/bin, and the prompt in the kit
# .zshrc reads MACHINE_KIND.
#
# image-id changes when this layer or a layer above it builds again, and so
# with each change to the image. The entrypoint starts a new system layer when
# it changes.
RUN set -eux; \
    chmod 0755 /usr/local/bin/ukc-entrypoint /usr/local/bin/ukc-daemon-loop /usr/local/lib/ukc/distrust-emudhra.sh; \
    echo "${BB_VERSION}" > /opt/ukc/bb-version; \
    cat /proc/sys/kernel/random/uuid > /opt/ukc/image-id; \
    line='export PATH="/opt/bb/bin:$HOME/.local/bin:/usr/local/go/bin:$HOME/go/bin:/headless-shell:$PATH" MACHINE_KIND=ukc'; \
    printf '\n%s\n' "$line" >> /etc/zsh/zshenv; \
    printf '%s\n' "$line" > /etc/profile.d/ukc.sh

# From boldsoftware/exeuntu. Two machines from one image must not share a
# machine id, because systemd and dbus treat it as unique. An empty file and
# not an absent one: systemd reads an absent /etc/machine-id as a first boot
# and enables each unit by its preset again, which undoes the systemd
# settings above. This step is last, so that no later apt-get writes an id.
# The entrypoint writes a random id when the file is empty.
RUN : > /etc/machine-id && \
    ln -sf /etc/machine-id /var/lib/dbus/machine-id

ENV PATH=/opt/bb/bin:/home/agent/.local/bin:/usr/local/bin:/usr/bin:/bin:/headless-shell

CMD ["/usr/local/bin/ukc-entrypoint"]
