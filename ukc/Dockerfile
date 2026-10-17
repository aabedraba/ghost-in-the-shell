# syntax=docker/dockerfile:1

# The image of the Unikraft Cloud trial machine. See ukc/README.md.
#
# Three stages:
#   bb    the bb host package, pinned to the version of the bb desktop app
#   home  /home/agent as the sbx kit makes it, with the same scripts
#   final sshd, the tools, the bb package, and the home as a seed
#
# The rootfs of a Unikraft Cloud instance does not persist. A volume mounts
# at /home/agent and hides the image's copy, so the final stage keeps the
# home under /opt/ukc/home-seed, and the entrypoint copies it on the first
# boot.
#
# npm runs here because the image build has no nub. The rule for nub is
# about the Mac and the sandbox shell, not about a Dockerfile.

ARG BB_VERSION
ARG NODE_VERSION=22.19.0

# ----------------------------------------------------------------------------
# bb: the host package and its native modules. Copied from the ROM Dockerfile
# in unikraft-labs/bb-sandbox-bastion, which runs the same daemon.
FROM node:${NODE_VERSION}-bookworm-slim AS bb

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
FROM node:${NODE_VERSION}-bookworm-slim AS home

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
FROM node:${NODE_VERSION}-bookworm-slim

ARG BB_VERSION

RUN set -eux; \
    apt-get update; \
    apt-get install --yes --no-install-recommends \
      openssh-server ca-certificates curl git jq zsh fzf tmux procps less xz-utils sudo locales unzip; \
    rm -rf /var/lib/apt/lists/*; \
    mkdir -p /run/sshd; \
    sed -i 's/^# *\(en_US.UTF-8 UTF-8\)/\1/' /etc/locale.gen; \
    locale-gen

# The Mac sends LANG=en_US.UTF-8 over ssh. Without that locale, zsh falls back
# to POSIX and counts each byte of a UTF-8 prompt character as one column,
# so the cursor goes to the wrong place.
ENV LANG=en_US.UTF-8

# No --create-home: the volume supplies the home, and the entrypoint seeds it.
# The password `*` means no password and not a locked account. useradd writes
# `!`, which is a lock, and sshd with UsePAM off refuses a locked account.
#
# sudo needs no password, the same as in the sbx container. The rootfs does
# not persist, so a package that sudo installs is gone at the next boot. A
# tool that every thread needs goes in this file.
RUN set -eux; \
    userdel -r node; \
    useradd --uid 1000 --shell /usr/bin/zsh --password '*' agent; \
    install -d -o agent -g agent -m 0755 /home/agent; \
    printf 'agent ALL=(ALL) NOPASSWD:ALL\n' > /etc/sudoers.d/agent; \
    chmod 0440 /etc/sudoers.d/agent; \
    visudo -cf /etc/sudoers.d/agent

COPY --from=bb /opt/bb /opt/bb
COPY --from=home /home/agent /opt/ukc/home-seed
COPY --from=home /usr/share/terminfo /usr/share/terminfo
COPY sshd_config /etc/ssh/sshd_config
COPY entrypoint.sh /usr/local/bin/ukc-entrypoint
COPY daemon-loop.sh /usr/local/bin/ukc-daemon-loop

# A non-interactive ssh command reads /etc/zsh/zshenv only, and a bash from
# a tool reads /etc/profile.d. Both must find claude, wt, nub, and bb, and the
# prompt in the kit .zshrc reads MACHINE_KIND.
RUN set -eux; \
    chmod 0755 /usr/local/bin/ukc-entrypoint /usr/local/bin/ukc-daemon-loop; \
    echo "${BB_VERSION}" > /opt/ukc/bb-version; \
    line='export PATH="/opt/bb/bin:$HOME/.local/bin:$PATH" MACHINE_KIND=ukc'; \
    printf '\n%s\n' "$line" >> /etc/zsh/zshenv; \
    printf '%s\n' "$line" > /etc/profile.d/ukc.sh

ENV PATH=/opt/bb/bin:/home/agent/.local/bin:/usr/local/bin:/usr/bin:/bin

CMD ["/usr/local/bin/ukc-entrypoint"]
