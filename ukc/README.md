# A trial: bb threads on one Unikraft Cloud machine

This folder runs the sandbox model of this repository on Unikraft Cloud instead of Docker Sandboxes. One microVM holds all the threads of a project, and mutagen keeps `~/github/unikraft-cloud` in sync at the same path inside it. Nothing outside `ukc/` changes, and the sbx sandbox continues to work during the trial.

The Unikraft Cloud bb plugin in `~/github/unikraft-labs/bb-plugin` is not part of this. It makes one microVM for each thread, and its bastion keys a sandbox by the thread id. This trial enrols one hand-made instance as a bb `manual` machine, the same way the sbx container is enrolled.

| Piece | On sbx | On Unikraft Cloud |
| --- | --- | --- |
| The machine | the container `claude-unikraft-cloud` | the instance `ukc-unikraft-cloud`, named `remote-dev` in bb, in ssh, and as its hostname |
| The folder | a bind mount at the Mac path | the volume `remote-dev-workspace` at the Mac path, in sync with mutagen |
| The home | `/home/agent` in the container | the volume `remote-dev-home`, seeded from the image on the first boot, then updated by `ukc/push-home.sh` |
| The system | the file system of the container | the image, with the [system layer](#the-system-layer) and the Docker data on the volume `remote-dev-system` |
| The way in | `ssh claude-unikraft-cloud.sbx` | `ssh remote-dev`, over a TLS port that `openssl s_client` unwraps |
| bb | the host daemon dials `abdallah-unikraft.getbb.app` | the same daemon, the same address |
| The threads | one worktree each, on one machine | the same |

## What you need

- The `unikraft` CLI, logged in, with the metro `fra`.
- Docker, for the image build.
- mutagen: `brew install mutagen-io/mutagen/mutagen`.
- `~/.ssh/id_ed25519.pub`. The instance gets it in `PUBKEY` and adds it to the authorized keys.

`ukc/common.sh` holds the names and the sizes. Set a variable in the environment to override one, for example `UKC_VCPUS=2 ukc/up.sh`.

## 1. Build the image

```sh
ukc/build.sh --local   # docker only: checks that the Dockerfile builds, prints the size
ukc/build.sh           # unikraft build, then push to index.unikraft.io
```

`build.sh` runs `build-kit.sh` first and copies `sbx-kit/files/home` to `ukc/home`, so the image replays the sbx kit: worktrunk, nub, Claude Code, the worktrunk plugin, the settings, zsh with oh-my-zsh, the dotfiles, the rules, and the terminfo. The order is the one in `sbx-kit/spec.yaml`, and it includes the AWS CLI.

The image also gives `agent` sudo with no password, the `en_US.UTF-8` locale that the Mac sends over ssh, the hostname `remote-dev`, and the time zone `Europe/Madrid`. bb runs the schedules of its automations in the time zone of the machine that runs the bb server, so the Mac and this machine must agree. A package that `sudo apt-get install` adds stays after a restart, in the [system layer](#the-system-layer), until the next image. A tool that every thread needs goes in the Dockerfile.

The image is Ubuntu 24.04 as a full system, not the minimal container image. The first `apt` step comes from [boldsoftware/exeuntu](https://github.com/boldsoftware/exeuntu): it takes the security updates, puts back the man pages, and installs a server package set with `build-essential`, Python, browser libraries, fonts, `ffmpeg`, and `imagemagick`. The `ubuntu` user of the base image becomes `agent`, with uid 1000. The image holds no ssh host keys and an empty `/etc/machine-id`, so each machine makes its own.

The image holds Docker Engine from Docker's own apt repository, so each build takes the latest release, with the compose and buildx plugins, and `agent` is in the `docker` group. The entrypoint starts `dockerd` at each boot, because the machine has no systemd. Docker keeps its data in `/mnt/system/docker` on the system volume, so the images and the volumes of a compose stack stay after a restart, and Docker cannot fill the home. The log is `~/.ukc/dockerd.log`. To change a daemon setting, edit `ukc/docker-daemon.json` and build again.

The kernel of the machine needs three changes for Docker: the legacy `iptables`, no `ip6tables`, and no rules in the `raw` table. The Dockerfile and the entrypoint make them.

The image holds Tailscale. The entrypoint starts `tailscaled` at each boot, and the state is in `/mnt/system/tailscale` on the system volume. The state is not in the system layer, so the machine stays the same node of the tailnet after a restart and after a new image. The log is `~/.ukc/tailscaled.log`. To join the tailnet, see [section 8](#8-join-the-tailnet).

gcc from `build-essential` is the C and C++ compiler. The image also holds zig in `/usr/local/bin`, and each build takes the latest zig release.

The image holds Node.js 24 from nodejs.org, the DuckDB CLI with the `httpfs`, `iceberg`, and `avro` extensions, Codex, and OpenCode. Claude Code comes from the sbx kit, in `~/.local/bin`.

The image holds headless-shell, the Chromium build that Shelley's `release.json` names, in `/headless-shell`. On amd64, that build blocks the compromised eMudhra intermediates. The entrypoint also marks the emSign ECC Root CA - G3 as distrusted in `~/.pki/nssdb` at each boot, because headless-shell reads that database and not Chrome's CRLSets. See `ukc/distrust-emudhra.sh`.

The image holds systemd, configured as in exeuntu, but `ukc-entrypoint` starts each service itself, so that configuration has no effect in this boot.

The image holds Go in `/usr/local/go` and Deno in `/usr/local/bin`. Each build takes the latest stable release of each. `GOPATH` is `~/go` on the home volume, so the module cache and the tools in `~/go/bin` stay after a restart, and `~/go/bin` is on the `PATH`.

The image holds [ttt](https://tttedit.dev), the terminal editor, in `/usr/local/bin`. Its version is pinned in the Dockerfile, with the checksums from its Homebrew formula. The **ttt** item of the Open on host bb plugin starts `ttt .` in the terminal of a thread.

The image pins the bb host package to the version of the bb desktop app, because a host package speaks only to a server of its own protocol version. That copy is for the enrolment only. After it, the daemon loop runs the copy under `~/.bb-machines`, which updates itself, so a bb upgrade needs no new image.

To run the entrypoint on the Mac after `--local`:

```sh
docker run --rm -it -p 2222:22 -e PUBKEY="$(cat ~/.ssh/id_ed25519.pub)" ukc-agent:$(jq -r .version /Applications/bb.app/Contents/Resources/app.asar.unpacked/node_modules/bb-app/package.json)
ssh -p 2222 -o StrictHostKeyChecking=no agent@localhost id
```

## 2. Create the machine

```sh
ukc/up.sh
```

It creates the volumes `remote-dev-home` (40 GiB), `remote-dev-workspace` (10 GiB), and `remote-dev-system` (50 GiB, the largest size that the platform allows), the service group `ukc-unikraft-cloud` with the port `2222:22/tls`, and the instance. Then it writes `ukc/ssh-config.local` with the hostname. Add this line to `~/.ssh/config` once:

```
Include ~/github/aabedraba/ghost-in-the-shell/ukc/ssh-config.local
```

Then:

```sh
ssh remote-dev 'id; echo $SHELL; node --version; bb --version; claude --version'
```

The host key lives on the home volume, and the ssh config pins the `known_hosts` entry to the alias. So a new instance on the same volume gives no host key warning.

Four facts about the platform shape `up.sh`:

- The metro keeps a cache of each image under `index.fra.unikraft.cloud`, and a tag in that cache can point at an older build. So `up.sh` reads the digest of the registry copy and creates the instance from `<image>@<digest>`.
- A new ext4 volume holds `lost+found`. So the entrypoint seeds the home when the marker `~/.ukc/seed-version` is absent, and not when the directory is empty.
- `--size` takes a unit, as in `40GiB`. The organisation has a volume quota in each metro, and `unikraft quotas` shows it. Volume templates also use this quota, and `unikraft volumes list` does not show them. Each checkpoint of an instance makes one template, so the daily checkpoints of `instant-pg` (5 GiB each) can fill the quota. Use `unikraft volumes templates list` to see them, and delete old ones with `unikraft instances checkpoints delete`.
- A volume cannot be resized or renamed. To rename one, delete the instance, then run `unikraft volumes clone fra/<old> --name <new>`. `remote-dev-home` and `remote-dev-workspace` are clones of `ukc-home-v2` and `ukc-workspace-v2`.

To put a new image on the machine, see [Recreate the machine](#recreate-the-machine).

To grow a volume, make a new one and copy the data. The new volume must be at the main path, where the entrypoint gives it to `agent`:

1. `mutagen sync pause ukc-unikraft-cloud`, then `unikraft volumes create --metro fra --name <new> --size <size>`.
2. Stop the instance. Detach all the volumes. Attach the new volume at the main path, and the old one at `/mnt/old-*` with `--readonly`.
3. Start the instance. The home now holds a new host key, so connect with `-o UserKnownHostsFile=<a temporary file>`. Stop the daemon with `pkill -f "[u]kc-daemon-loop"; pkill -f "[h]ost-daemon"`, then `cp -a /mnt/old-home/. /home/agent/`. The old host key is not copied, because root owns it.
4. Stop the instance, detach the old volume, and start it again. Change the name in `ukc/common.sh`.
5. Replace the host key: `ssh-keygen -R ukc-unikraft-cloud`, then add the line from the temporary file to `~/.ssh/known_hosts`. Then `mutagen sync resume ukc-unikraft-cloud`.

Scale-to-zero is off. The mutagen session holds an SSH connection open, and the bb daemon holds a connection to the server, so the instance never idles in any case.

The restart policy is `on-failure`: when the entrypoint exits with an error or a signal kills it, the platform starts the instance again. The platform gives up after a few failures in a row soon after boot. No restart policy covers a kernel panic or a reboot from inside the machine: the instance stays `stopped`, with the reason `unknown stop`. The platform cannot change the restart policy of an instance that exists, so a change needs a new instance.

For the panic and the reboot, `up.sh` adds the schedule `watchdog-start`, which runs `start` on the instance each minute. A start does nothing to a running instance, so a stopped instance runs again within a minute. This also undoes a stop that you want. Before a deliberate stop, remove the schedule, and run `ukc/up.sh` again to add it back:

```sh
uuid=$(unikraft instances get fra/ukc-unikraft-cloud -o json | jq -r '.[0].uuid')
unikraft api "/v1/instances/$uuid" -X PATCH --metro fra '{"prop":"schedules","op":"del","value":["watchdog-start"]}'
```

## 3. Sync the folder

```sh
ukc/sync.sh
mutagen sync monitor ukc-unikraft-cloud
```

The script starts two sessions:

| Session | Path | Configuration |
| --- | --- | --- |
| `ukc-unikraft-cloud` | every repository in `~/github/unikraft-cloud` | `ukc/mutagen.yml` |
| `remote-dev-ghost-in-the-shell` | this repository | `ukc/mutagen-ghost-in-the-shell.yml` |

`ukc/mutagen.yml` tells how to change an ignore rule. bb loads the plugins in `bb-plugins/` from the path of this repository, so the machine needs the same path. The second session syncs `dist` but not `node_modules`, because `node_modules` holds native code for macOS. After a new plugin, run `nub install` in its folder on the machine.

The rootfs of the machine is in memory, so this repository lives in `~/.ukc/aabedraba` on the home volume. At each boot, the entrypoint bind-mounts that folder at `/Users/abdallah_unikraft/github/aabedraba`. The first scan reads every `.git`, so it takes a while. Then:

```sh
touch ~/github/unikraft-cloud/console/.ukc-ping
ssh remote-dev ls -la /Users/abdallah_unikraft/github/unikraft-cloud/console/.ukc-ping
ssh remote-dev 'git -C /Users/abdallah_unikraft/github/unikraft-cloud/console worktree list'
```

The Mac is alpha, so it wins a conflict. Make a worktree on the Mac, as `pr-reviews` does, or on the machine under the same path. Both write the Mac path into `.git`, so both sides read it.

## 4. Enrol the machine in bb

1. Make the machine record. The CLI makes it, and the bb app shows the enrolment command for it under **Machines**:

   ```sh
   bb machine create --provider manual --no-wait --json
   ```

   The CLI prints no bundle, and `bb machine show` neither. Copy the command from the app.
2. Run the enrolment on the machine over ssh. The host package is on the machine already, so only the `bb machine enroll` part of the command is needed:

   ```sh
   ssh remote-dev 'bb machine enroll --bootstrap-file ~/.ukc/bootstrap.json && rm ~/.ukc/bootstrap.json'
   ```

   The command from the app installs a second copy of the host package under `~/.bb-machines/<server>/npm` and starts the daemon with `--auto-update`. `ukc/daemon-loop.sh` runs that copy from then on, at each boot. `bb machine list` on the Mac shows the machine as connected. Give it the name that the rest of this file uses:

   ```sh
   bb machine rename <host id from bb machine list> remote-dev
   ```
3. Claude Code needs a credential on the machine. Run `claude setup-token` on the Mac, then put the token in `~/.ukc/env` on the machine. The entrypoint sources that file for the daemon:

   ```sh
   ssh remote-dev 'umask 077; printf "export CLAUDE_CODE_OAUTH_TOKEN=%s\n" "<token>" >> ~/.ukc/env'
   ```

   Add `GH_TOKEN` the same way if a thread needs `gh`. The loop reads the file before each daemon start, so a restart of the daemon is enough: `ssh remote-dev pkill -f host-daemon`.
4. Give the bb desktop a way in. `~/.bb/client.json` maps a host id to an ssh alias:

   ```sh
   bb-app client ssh-target set http://127.0.0.1:38886 ukc-unikraft-cloud --host-id <host id from bb machine list>
   ```

   `ukc/ssh-config.local` gives the machine two aliases, `remote-dev` and `ukc-unikraft-cloud`. The mutagen session and this ssh target use the second one, so do not remove it.

## 5. Move the console project

The project `console` is `proj_vvmfzvvmv9`. Its sbx source stays. Add a second source on the new machine:

```sh
bb project source add proj_vvmfzvvmv9 --path /Users/abdallah_unikraft/github/unikraft-cloud/console --machine remote-dev
```

A test thread:

```sh
bb thread spawn --project proj_vvmfzvvmv9 --machine remote-dev \
  --environment-provider flexible-worktrees \
  --environment-inputs '{"mode":"existing","checkout":"/Users/abdallah_unikraft/github/unikraft-cloud/console"}' \
  --prompt 'Create UKC-TRIAL.md with the hostname and the date'
```

The file must show on the Mac in `git -C ~/github/unikraft-cloud/console status`.

`host/bb/pr-reviews` needs no edit. It takes the machine from `PR_REVIEWS_MACHINE`:

```sh
PR_REVIEWS_MACHINE=remote-dev PR_REVIEWS_DRY_RUN=1 host/bb/pr-reviews
```

To move the automation, set `PR_REVIEWS_MACHINE` in its environment with `bb automation`.

## 6. Keep the home in sync

The seed runs on the first boot only, and a new image does not replace the home volume. So a change to `AGENTS.md`, `rules/`, `skills/`, `agents/`, `shell/`, `bin/`, the git config, or `~/.aws/config` gets to the machine only when you push it:

```sh
./install.sh             # the Mac, sbx, and then step 6 "Remote dev"
ukc/push-home.sh         # the machine only
ukc/push-home.sh --dry-run
```

`push-home.sh` runs `build-kit.sh`, then copies the kit home, `skills/`, `agents/`, and the git name and email of the Mac. In the work git config, it turns commit signing off, as [Known gaps](#known-gaps) tells. It replaces `~/.claude/rules`, `~/.claude/skills`, and `~/.claude/agents` as a whole, so a skill that `skills add` put only on the machine is deleted. It also runs `aws.sh` and `settings.sh`, so a tool that the kit adds later gets to the machine too. `install.sh` skips the step when `ssh remote-dev` does not connect.

## 7. Log in to AWS

`~/.aws/config` comes from the Mac with the profiles `eks-prod` and `eks-staging`. The SSO token does not, so log in once on the machine. The machine needs no browser:

```sh
ssh remote-dev
aws sso login --sso-session unikraft --use-device-code
```

Open the URL on the Mac and approve the code. The token stays in `~/.aws/sso/cache` on the home volume until it expires. Then log in again.

## 8. Join the tailnet

Log in once:

```sh
ssh -t remote-dev sudo tailscale up
```

Open the URL on the Mac and approve the machine. The node key stays in `/mnt/system/tailscale`, so the machine joins the tailnet again at each boot with no login. To see the state:

```sh
ssh remote-dev tailscale status
```

The kernel has a TUN device, so Tailscale uses kernel networking, and each program on the machine can get to the tailnet. The kernel has no `ip6tables` filter table, so Tailscale puts its firewall rules in IPv4 only.

## The system layer

The platform puts the image under an overlay whose writable layer is in memory. Without help, a package that `sudo apt-get install` adds uses memory and is gone at the next boot.

At each boot, the entrypoint puts a second overlay on `/etc`, `/opt`, `/root`, `/usr`, and `/var`. The writable layer of each one is in `/mnt/system/layer` on the volume `remote-dev-system`. So a package, an apt repository, a file in `/usr/local`, or a change in `/etc` stays after a restart. `/tmp` stays in memory, and the home and the workspace are their own volumes. The platform writes `/etc/resolv.conf` and `/etc/hosts` at each boot, so the entrypoint deletes the copies that the layer holds.

A new image starts a new layer, because the package database in the old layer hides the packages of the new image. The entrypoint moves the old layer to `/mnt/system/layer.old` and writes `/mnt/system/layer.old/packages`: the packages that the old layer holds and the new image does not. Put the ones that every thread needs in the Dockerfile. The next new image deletes `layer.old`.

If a mount fails, the machine boots with no layer, and `unikraft instances logs fra/ukc-unikraft-cloud` shows the line `ukc: system layer failed`. To look at the layer:

```sh
ssh remote-dev 'findmnt /usr; ls /mnt/system; cat /mnt/system/layer.old/packages'
```

To start a clean layer on the same image, delete the image id of the layer, then restart the instance:

```sh
ssh remote-dev 'sudo rm /mnt/system/layer/image-id'
unikraft instances stop fra/ukc-unikraft-cloud && unikraft instances start fra/ukc-unikraft-cloud
```

## Recreate the machine

### A new image, the same data

Use this after a change to the Dockerfile or the entrypoint. The volumes stay, so the bb enrolment, the tokens in `~/.ukc/env`, the AWS login, the ssh host key, the Docker data, and the tailnet node stay too. The [system layer](#the-system-layer) starts again.

```sh
ukc/build.sh
unikraft instances delete fra/ukc-unikraft-cloud
ukc/up.sh
./install.sh
```

Then do the [checks](#checks).

### From zero, on new volumes

Use this when the volumes are gone. The new home has a new host key and no enrolment.

The transcripts of the old home are on the Mac in `~/backups/claude/live/extracted/remote-dev/`, from the last run of the [transcript backup](../README.md#transcript-backup).

1. `ukc/build.sh`, then `ukc/up.sh`.
2. `ssh-keygen -R ukc-unikraft-cloud`, so that ssh accepts the new host key. The `Include` line in `~/.ssh/config` stays.
3. `./install.sh`. The seed does not hold the skills, the subagents, the git identity, or the AWS config.
4. `ukc/sync.sh`, and wait for the first scan.
5. [Enrol the machine in bb](#4-enrol-the-machine-in-bb), with all four steps. The machine gets a new host id.
6. Add the `console` source on the new host id, as in [section 5](#5-move-the-console-project), and delete the source of the old host id.
7. [Log in to AWS](#7-log-in-to-aws).
8. [Join the tailnet](#8-join-the-tailnet). Remove the old node in the Tailscale admin console.

## Checks

1. `ssh remote-dev id` gives uid 1000, and the shell is zsh.
2. `mutagen sync list ukc-unikraft-cloud` says `Watching for changes` with no conflict.
3. `bb machine list` shows `remote-dev` as connected.
4. The test thread writes a file that shows on the Mac.
5. `unikraft instances stop ukc-unikraft-cloud && unikraft instances start ukc-unikraft-cloud`: ssh gives no host key warning, bb reconnects, and `mutagen sync resume ukc-unikraft-cloud` continues.
6. `ssh remote-dev docker run --rm hello-world` prints `Hello from Docker!`.
7. `ssh remote-dev findmnt -n -o FSTYPE /usr` prints `overlay`, and a package from `sudo apt-get install` before check 5 is still there after it.
8. `ssh remote-dev tailscale status` shows the machine as online after check 5.

## Roll back

```sh
mutagen sync terminate ukc-unikraft-cloud
unikraft instances delete ukc-unikraft-cloud
unikraft services delete ukc-unikraft-cloud
# keep the volumes, or: unikraft volumes delete remote-dev-home remote-dev-workspace remote-dev-system
bb project source delete proj_vvmfzvvmv9 <the ukc source id>
```

Remove the `Include` line from `~/.ssh/config`, and unset `PR_REVIEWS_MACHINE`. The sbx container never stopped.

## Known gaps

- The image holds Go, Node, Deno, zig, gcc, Python, and Docker, but maybe not all the build tools that the `t3code-kit` adds to the sbx container. A package that a thread installs stays until the next image. A tool that every thread needs goes in the Dockerfile.
- The headless-shell build in `/headless-shell` does not finish a page with `--dump-dom`, also inside a container. The headless shell of the Playwright image works: `docker run --rm --network host -u 1000 -v /home/agent:/home/agent mcr.microsoft.com/playwright:v1.56.1-noble node <script>`, with `executablePath` set to `/ms-playwright/chromium_headless_shell-*/chrome-linux/headless_shell`.
- The machine does not sign commits. A bb thread has no ssh agent, and the machine must not depend on the Mac or on a passphrase at each boot. Each option that signs with no person present gives every thread the key, because `agent` has sudo with no password. The work repositories do not require a signature, so `push-home.sh` sets `commit.gpgsign` and `tag.gpgsign` to `false` in the work git config of the machine. A commit from the machine gets no "Verified" badge on GitHub. The Mac and sbx still sign.
- The machine holds every repository, but only some projects have a bb source on it. The other projects stay on sbx. To move one, add its source as in step 5.
- A shared-machine mode for the Unikraft Cloud bb plugin, with one persistent sandbox per project, would replace this folder. It needs a change in the bastion API.
