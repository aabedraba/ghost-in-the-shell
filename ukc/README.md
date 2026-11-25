# remote-dev: bb threads on one Unikraft Cloud machine

`remote-dev` is one Unikraft Cloud instance that runs the bb threads of some projects, in place of the Docker Sandboxes container. mutagen keeps `~/github/unikraft-cloud` and this repository in sync at the same paths on the machine. The sbx container still works.

The Unikraft Cloud bb plugin in `~/github/unikraft-labs/bb-plugin` is a different model: it makes one microVM for each thread. remote-dev is one hand-made instance, enrolled as a bb `manual` machine, the same way as the sbx container.

| Piece | On sbx | On remote-dev |
| --- | --- | --- |
| The machine | the container `claude-unikraft-cloud` | the instance `remote-dev`, with the same name in bb, in ssh, and as its hostname |
| The system and the home | the file system of the container | the [root volume](#the-root-volume) `remote-dev`, a copy of the image from the first boot |
| The folders | a bind mount at the Mac path | a folder at the Mac path on the root volume, in sync with mutagen |
| The way in | `ssh claude-unikraft-cloud.sbx` | `ssh remote-dev`, over a TLS port that `openssl s_client` unwraps |
| bb | the host daemon dials `abdallah-unikraft.getbb.app` | the same |

## The machines

The scripts make and keep more than one machine. Each file in `ukc/machines/` holds the settings of one machine: the unikraft CLI profile, the organisation, the sizes, the bb server URL, and the mutagen sessions. `ukc/common.sh` holds the settings that all machines share. The rest of this README uses `remote-dev` in its examples.

| Machine | Organisation and profile | Size | Folders in sync | bb server URL |
| --- | --- | --- | --- | --- |
| `remote-dev` | `abdallah_unikraft`, the active profile | 8 vCPUs, 16 GiB, 200 GiB volume | `~/github/unikraft-cloud`, this repository | `abdallah-unikraft.getbb.app` |
| `personal-dev` | `aabedraba`, the profile `aabedraba` | 4 vCPUs, 8 GiB, 100 GiB volume | `~/github/aabedraba`, `~/github/tatreez-io` | `abedraba.getbb.app` |

`UKC_MACHINE` selects the machine. If it is not set, the name in `ukc/machine.local` selects it. That file is not in git, so each Mac keeps its own machine. If the file is not there, the machine is `remote-dev`. For example, on the personal Mac:

```sh
echo personal-dev > ukc/machine.local
```

`install.sh` and the transcript backup use the machine of the Mac too. To change one setting for a single run, set it in the environment, for example `UKC_VCPUS=2 ukc/up.sh`.

The scripts set `UNIKRAFT_PROFILE` from the machine file. A `unikraft` command that you type does not, so for `personal-dev`, add `--profile aabedraba` to the commands in this README.

## Set up

You need the `unikraft` CLI with the metro `fra`, Docker for the image build, mutagen (`brew install mutagen-io/mutagen/mutagen`), and `~/.ssh/id_ed25519.pub`.

### 1. Build the image

```sh
ukc/build.sh --local   # docker only: checks that the Dockerfile builds, prints the size
ukc/build.sh           # unikraft build, then push to index.unikraft.io
```

The tag is the version of the bb desktop app. [The image](#the-image) tells what it holds.

### 2. Create the machine

```sh
ukc/up.sh
```

It creates the volume `remote-dev` (200 GiB), the service group `remote-dev` with the port `2222:22/tls`, the instance, and the [watchdog](#restarts-and-the-watchdog). Then it writes `ukc/ssh-config.remote-dev.local` with the hostname. Each step checks for its resource first, so a second run is safe. Add this line to `~/.ssh/config` once. It reads the file of each machine:

```
Include ~/github/aabedraba/ghost-in-the-shell/ukc/ssh-config.*.local
```

An older `up.sh` wrote `ukc/ssh-config.local`. If your `Include` line names that file, change the line, then delete the old file.

Then:

```sh
ssh remote-dev 'id; echo $SHELL; node --version; bb --version; claude --version'
```

### 3. Sync the folders

```sh
ukc/sync.sh
mutagen sync monitor remote-dev
```

`UKC_SYNC` in the file of the machine lists the sessions. `ukc/sync.sh status` shows them.

| Session | Path | Configuration |
| --- | --- | --- |
| `remote-dev` | every repository in `~/github/unikraft-cloud` | `ukc/mutagen.yml` |
| `remote-dev-ghost-in-the-shell` | this repository | `ukc/mutagen-ghost-in-the-shell.yml` |
| `personal-dev-aabedraba` | `~/github/aabedraba`, with this repository | `ukc/mutagen.yml` |
| `personal-dev-tatreez-io` | `~/github/tatreez-io` | `ukc/mutagen.yml` |

bb loads the plugins in `bb-plugins/` from the path of this repository, so the machine needs the same path. `ukc/mutagen.yml` ignores `dist`, except in `bb-plugins/`. `node_modules` holds native code for macOS and does not sync. The "bb plugins" step of `install.sh` runs `nub install` for each plugin on the machine, and it installs a plugin in `bb-plugins/` that the server does not have. `ukc/mutagen.yml` tells how to change an ignore rule.

The first scan reads every `.git`, so it takes a while. Then:

```sh
touch ~/github/unikraft-cloud/console/.ukc-ping
ssh remote-dev ls -la /Users/abdallah_unikraft/github/unikraft-cloud/console/.ukc-ping
```

The Mac is alpha, so it wins a conflict. A worktree can be on the Mac, as `pr-reviews` makes it, or on the machine under the same path. Both write the Mac path into `.git`, so both sides read it.

### 4. Enrol the machine in bb

1. Make the machine record. The bb app then shows the enrolment command under **Machines**. The CLI does not print the bundle, so copy the command from the app:

   ```sh
   bb machine create --provider manual --no-wait --json
   ```

2. On the machine, run only the `bb machine enroll` part of that command, because the host package is there already:

   ```sh
   ssh remote-dev 'bb machine enroll --bootstrap-file ~/.ukc/bootstrap.json && rm ~/.ukc/bootstrap.json'
   ```

   `bb machine list` on the Mac then shows the machine as connected. Give it the name that this file uses:

   ```sh
   bb machine rename <host id> remote-dev
   ```

3. Give Claude Code a token. Run `claude setup-token` on the Mac, then:

   ```sh
   ssh remote-dev 'umask 077; printf "export CLAUDE_CODE_OAUTH_TOKEN=%s\n" "<token>" >> ~/.ukc/env'
   ```

   The daemon loop reads `~/.ukc/env` before each start of the daemon, so a restart of the daemon is enough: `ssh remote-dev 'pkill -f "[h]ost-daemon"'`. The brackets keep `pkill` off the ssh session itself.

   For GitHub, run `ssh -t remote-dev gh auth login` once. git on the machine goes to GitHub over HTTPS with that token, because a bb thread has no ssh agent and the ssh key of the machine has a passphrase. `push-home.sh` sets the HTTPS rule, so run it after the login.

4. Give the bb desktop a way in. `~/.bb/client.json` maps a host id to an ssh alias:

   ```sh
   nub --node /Applications/bb.app/Contents/Resources/app.asar.unpacked/node_modules/bb-app/dist/bb-app.js \
     client ssh-target set http://127.0.0.1:38886 remote-dev --host-id <host id>
   ```

   The mutagen sessions use the same alias. If you change `UKC_SSH_ALIAS`, make the sessions again and set this target again.

### 5. Move the console project

The project `console` is `proj_vvmfzvvmv9`. Its sbx source stays. Add a second source on the machine:

```sh
bb project source add proj_vvmfzvvmv9 --path /Users/abdallah_unikraft/github/unikraft-cloud/console --machine remote-dev
```

Start a test thread. The file must show on the Mac in `git -C ~/github/unikraft-cloud/console status`:

```sh
bb thread spawn --project proj_vvmfzvvmv9 --machine remote-dev \
  --environment-provider flexible-worktrees \
  --environment-inputs '{"mode":"existing","checkout":"/Users/abdallah_unikraft/github/unikraft-cloud/console"}' \
  --prompt 'Create UKC-TRIAL.md with the hostname and the date'
```

`host/bb/pr-reviews` takes the machine from `PR_REVIEWS_MACHINE`. To move the automation, set that variable in its environment with `bb automation`. To try it first:

```sh
PR_REVIEWS_MACHINE=remote-dev PR_REVIEWS_DRY_RUN=1 host/bb/pr-reviews
```

### 6. Keep the home in sync

The home comes from the image on the first boot only, and a new image does not change it. So a change to `AGENTS.md`, `rules/`, `skills/`, `agents/`, `shell/`, `bin/`, the git config, or `~/.aws/config` gets to the machine only when you push it:

```sh
./install.sh               # the Mac, sbx, and then the "Remote dev" step
ukc/push-home.sh           # the machine only
ukc/push-home.sh --dry-run
```

`push-home.sh` runs `build-kit.sh`, then copies the kit home, `skills/`, `agents/`, and the git name and email of the Mac. In the work git config, it turns commit signing off, as [Known gaps](#known-gaps) tells. It replaces `~/.claude/rules`, `~/.claude/skills`, and `~/.claude/agents` as a whole, so a skill that `skills add` put only on the machine goes away. It also runs `aws.sh` and `settings.sh`, so a tool that the kit adds later gets to the machine too. It sets git to go to GitHub over HTTPS with the `gh` token, also for a remote URL `git@github.com:`. `install.sh` skips the step when `ssh remote-dev` does not connect.

### 7. Log in to AWS

`~/.aws/config` comes from the Mac with the profiles `eks-prod` and `eks-staging`. The SSO token does not, so log in once on the machine. The machine needs no browser:

```sh
ssh remote-dev
aws sso login --sso-session unikraft --use-device-code
```

Open the URL on the Mac and approve the code. The token stays in `~/.aws/sso/cache` on the root volume until it expires. Then log in again.

### 8. Join the tailnet

```sh
ssh -t remote-dev sudo tailscale up
```

Open the URL on the Mac and log in. The tailnet has device approval on, so then approve `remote-dev` in **Machines** of the Tailscale admin console. Until then, the state is `NeedsMachineAuth`. The node key stays in `/var/lib/tailscale`, so the machine joins the tailnet again at each boot with no login. `ssh remote-dev tailscale status` shows the state.

### 9. Connect Rex

Rex is not in the image. Install it on the machine from its apt repository, as the Rex docs tell. The package installs systemd units, but systemd is not PID 1, so do not enable them. The entrypoint starts `rex server run` as `agent` at each boot when `rex` is on the machine. The log is `~/.ukc/rex.log`.

Tailscale Serve brings the second socket of the server to `https://remote-dev.unikraft.ts.net`. Set it once. tailscaled keeps it in `/var/lib/tailscale`:

```sh
ssh remote-dev sudo tailscale serve --bg --https=443 unix:/run/rex/serve.sock
```

Use port 443, because the tailnet policy blocks port 7297.

In the Rex app, click **Add Remote Host…** (the globe button below the session list), then enter `https://remote-dev.unikraft.ts.net`. The app keeps hosts of its own.

For the CLI, declare the host in `~/.config/rex/init.lua` on the Mac:

```lua
rex.host{
  label = "remote-dev",
  endpoint = "https://remote-dev.unikraft.ts.net",
}
```

Then run `rex config reload` and `rex -S remote-dev whoami`.

## The image

The image is Ubuntu 24.04 as a full system, not the minimal container image. The first `apt` step comes from [boldsoftware/exeuntu](https://github.com/boldsoftware/exeuntu): it takes the security updates, puts back the man pages, and installs a server package set with `build-essential`, Python, browser libraries, fonts, `ffmpeg`, and `imagemagick`. The `ubuntu` user becomes `agent`, with uid 1000 and sudo with no password. The image holds no ssh host keys and an empty `/etc/machine-id`, so each machine makes its own.

`build.sh` runs `build-kit.sh` first and copies `sbx-kit/files/home` to `ukc/home`. So the image replays the sbx kit in the order of `sbx-kit/spec.yaml`: worktrunk, nub, Claude Code, the worktrunk plugin, the settings, the AWS CLI, zsh with oh-my-zsh, the dotfiles, the rules, and the terminfo.

The other tools are Node.js 24, Go, Deno, zig, the DuckDB CLI with the `httpfs`, `iceberg`, and `avro` extensions, Codex, OpenCode, [ttt](https://tttedit.dev), the GitHub CLI, the unikraft CLI, Docker Engine with the compose and buildx plugins, and Tailscale. Each build takes the latest release of each, except where the Dockerfile pins a version. The **ttt** item of the Open on host bb plugin starts `ttt .` in the terminal of a thread.

The locale is `en_US.UTF-8`, because the Mac sends it over ssh. The time zone is `Europe/Madrid`, because bb runs the schedules of its automations in the time zone of the machine that runs the bb server, and that is the Mac.

**Docker.** The entrypoint starts `dockerd` at each boot, because systemd is not PID 1. The kernel needs the legacy `iptables`, no `ip6tables`, and no rules in the `raw` table, and the Dockerfile and the entrypoint set that up. The data is in `/var/lib/docker` on the root volume, so images and compose volumes stay after a restart. Docker can fill the root volume, and then the system and the home fail too. `docker system df` shows what Docker uses, and `docker system prune` frees it. The log is `~/.ukc/dockerd.log`. The daemon settings are in `ukc/docker-daemon.json`.

**Tailscale.** The entrypoint starts `tailscaled` at each boot, with its state in `/var/lib/tailscale` on the root volume. The kernel has a TUN device, so each program on the machine can get to the tailnet. The kernel has no `ip6tables` filter table, so Tailscale puts its firewall rules in IPv4 only. The log is `~/.ukc/tailscaled.log`.

**The headless browser.** The `headless-browser` skill runs Chromium from the Playwright Docker image. At each boot, the entrypoint marks the emSign ECC Root CA - G3 as distrusted in `~/.pki/nssdb`, because the keys of intermediates under it were compromised and Chromium reads that database. The skill gives the container `HOME=/home/agent` for that reason. See `ukc/distrust-emudhra.sh`.

**bb.** The image pins the bb host package to the version of the bb desktop app, because a host package speaks only to a server of its own protocol version. That copy is for the enrolment only. After it, the daemon loop runs the copy under `~/.bb-machines`, which updates itself, so a bb upgrade needs no new image. The update runs `npm install -g`, and the image sets the global npm prefix to `~/.local` for `agent`. So `ukc/daemon-loop.sh` sets `BB_APP_NPM_PREFIX`, which sends the update to the copy that the loop runs.

To run the image on the Mac after `--local`, with no volume, so the system runs in memory. The entrypoint sets the hostname and starts dockerd, so the container needs `--privileged`:

```sh
docker run --rm -it --privileged -p 2222:22 -e PUBKEY="$(cat ~/.ssh/id_ed25519.pub)" remote-dev:$(jq -r .version /Applications/bb.app/Contents/Resources/app.asar.unpacked/node_modules/bb-app/package.json)
ssh -p 2222 -o StrictHostKeyChecking=no agent@localhost id
```

## The root volume

The platform boots the image with a root file system in memory, and that root does not stay after a restart. So `ukc/boot.sh`, the first process, makes the volume `remote-dev` the root of the machine, as exe.dev does:

1. On the first boot, it copies the image to the volume, then writes the image id to `/.ukc-seed`.
2. On each boot, it makes a mount namespace for the system. In that namespace, it mounts `/dev`, `/proc`, `/sys`, `/run`, and `/tmp` into the root, then moves the volume onto `/`, as `switch_root` does. The platform writes `/etc/resolv.conf` and `/etc/hosts` at each boot, so the boot copies them in.
3. It starts the entrypoint inside the root with `chroot`. `/tmp` and `/run` stay in memory.
4. On a stop, the platform sends SIGTERM. The boot stops the processes in the namespace. Then the namespace and its mounts go away, and the platform can unmount the volume.

The volume must be on `/` in the namespace, not only the root of a `chroot`. `docker exec` and each Docker health check join the mount namespace of a container, and a process that joins a mount namespace starts at its `/`.

So a package, an apt repository, a file in `/usr/local`, a change in `/etc`, the home, the workspace, and the Docker data all stay after a restart and after a new image. A new machine does not get a package that `sudo apt-get install` added, so a tool that every thread needs goes in the Dockerfile.

A new image does not change the system on the volume. It changes only the boot scripts in `/usr/local/lib/ukc`, because the boot mounts that folder of the image over the copy on the volume. To get a change of the Dockerfile on the machine, install it by hand, or make a new root volume and copy `/home/agent`, `/Users`, `/var/lib/docker`, and `/var/lib/tailscale` into it, as in [grow or rename the volume](#grow-or-rename-the-volume).

If the root volume fails, the system runs from the image in memory, so that sshd still starts and you can repair the machine. Nothing that the system writes then stays, and ssh shows a new host key. `unikraft instances logs fra/remote-dev` shows the line `the system runs in memory and nothing stays`, with the cause. To look at the root:

```sh
ssh remote-dev 'findmnt -n -o SOURCE,FSTYPE /; cat /.ukc-seed; cat /opt/ukc/image-id'
unikraft instances logs fra/remote-dev | grep 'ukc:'
```

The ssh host key is in `~/.ukc/ssh-host` on the root volume, and the ssh config pins the `known_hosts` entry to the alias. So a new instance on the same volume gives no host key warning.

## Restarts and the watchdog

Scale-to-zero is off. In any case, the mutagen sessions and the bb daemon hold connections open, so the instance never idles.

The restart policy is `on-failure`: when the entrypoint exits with an error or a signal kills it, the platform starts the instance again. The platform gives up after a few failures in a row soon after boot. No restart policy covers a kernel panic or a reboot from inside the machine: the instance stays `stopped`, with the reason `unknown stop`. The platform cannot change the restart policy of an instance that exists, so a change needs a new instance.

For the panic and the reboot, `up.sh` adds the schedule `watchdog-start`, which runs `start` on the instance each minute. A start does nothing to an instance that runs, so a stopped instance runs again within a minute. This also undoes a stop that you want. Before a deliberate stop, remove the schedule. `ukc/up.sh` adds it again:

```sh
uuid=$(unikraft instances get fra/remote-dev -o json | jq -r '.[0].uuid')
unikraft api "/v1/instances/$uuid" -X PATCH --metro fra '{"prop":"schedules","op":"del","value":["watchdog-start"]}'
```

## Platform facts

- The metro keeps a cache of each image under `index.fra.unikraft.cloud`, and a tag in that cache can point at an older build. So `up.sh` reads the digest of the registry copy and creates the instance from `<image>@<digest>`.
- The first boot of a newly pushed image can stop with `platform stop: image pull failed`. A second `unikraft instances start` works.
- `instances create` can time out while the platform still makes the instance. Run `ukc/up.sh` again: it finds the instance and does the steps after it.
- A new ext4 volume holds `lost+found`. So the boot seeds the root volume when the marker `/.ukc-seed` is absent, and the entrypoint seeds the home when the marker `~/.ukc/seed-version` is absent. Neither one tests for an empty directory.
- `--size` takes a unit, as in `200GiB`. The organisation has a volume quota in each metro, and `unikraft quotas` shows it. Volume templates also use this quota, and `unikraft volumes list` does not show them. Each checkpoint of an instance makes one template, so the daily checkpoints of `instant-pg` can fill the quota. `unikraft volumes templates list` shows them, and `unikraft instances checkpoints delete` deletes old ones.
- The platform cannot resize or rename a volume (`fields not settable: [name]`).

## Grow or rename the volume

Both need quota for a second volume of the full size while the copy exists. Pause mutagen and delete the instance first, because a clone or a copy of a mounted volume is not complete:

```sh
mutagen sync pause remote-dev remote-dev-ghost-in-the-shell
unikraft instances delete fra/remote-dev
```

To rename the volume, clone it, then set `UKC_ROOT_VOLUME` in the file of the machine in `ukc/machines/`:

```sh
unikraft volumes clone fra/<old> --name <new>
```

To grow the volume, make a new one and copy the data with a temporary instance. The temporary instance has no volume at `/mnt/root`, so it boots in memory, and `args` replaces its boot with `sleep`.

1. Make the new volume:

   ```sh
   unikraft volumes create --metro fra --name <new> --size <size>
   ```

2. Make the temporary instance. The CLI cannot add the `sandbox` plugin that `instances exec` needs, so the API makes it:

   ```sh
   jq -n --arg old <old> --arg new <new> --arg image "abdallah_unikraft/remote-dev@<digest from unikraft images list>" '{
     name: "volume-copy", image: $image, memory_mb: 4096, vcpus: 2,
     args: ["/bin/sh", "-c", "sleep infinity"],
     volumes: [{name: $old, at: "/mnt/old", readonly: true}, {name: $new, at: "/mnt/new"}],
     plugins: [{name: "sandbox", rom: "plugins/sandbox:latest"}], autostart: true}' > /tmp/volume-copy.json
   unikraft api /v1/instances --metro fra -X POST @/tmp/volume-copy.json
   ```

3. Copy the data. The end of an exec request stops each process of its session, and a long copy can outlast the request. So `setsid` starts the copy in a new session:

   ```sh
   unikraft instances exec fra/volume-copy -- /bin/sh -c 'setsid -f sh -c "cp -a /mnt/old/. /mnt/new/ && echo copy done" > /tmp/copy.log 2>&1 < /dev/null'
   unikraft instances exec fra/volume-copy -- /bin/sh -c 'cat /tmp/copy.log; df -h /mnt/old /mnt/new'
   ```

4. Delete the temporary instance, and set `UKC_ROOT_VOLUME` and `UKC_ROOT_SIZE` in the file of the machine in `ukc/machines/`:

   ```sh
   unikraft instances delete fra/volume-copy
   ```

Then run `ukc/up.sh` and `mutagen sync resume remote-dev remote-dev-ghost-in-the-shell`. The host key is on the volume, so ssh gives no warning. Delete the old volume when the [checks](#checks) pass.

## Recreate the machine

### A new image, the same data

Use this after a change to the boot scripts, the instance settings, or the bb version. The root volume stays, so the system, the bb enrolment, the tokens in `~/.ukc/env`, the AWS login, the ssh host key, the Docker data, and the tailnet node stay too. A change of the Dockerfile gets only to a new root volume. See [the root volume](#the-root-volume).

```sh
ukc/build.sh
unikraft instances delete fra/remote-dev
ukc/up.sh
./install.sh
```

Then do the [checks](#checks).

### From zero, on a new volume

Use this when the volume is gone. The new home has a new host key and no enrolment.

The transcripts of the old home are on the Mac in `~/backups/claude/live/extracted/remote-dev/`, from the last run of the [transcript backup](../README.md#transcript-backup).

1. `ukc/build.sh`, then `ukc/up.sh`.
2. `ssh-keygen -R remote-dev`, so that ssh accepts the new host key. The `Include` line in `~/.ssh/config` stays.
3. `./install.sh`. The seed does not hold the skills, the subagents, the git identity, or the AWS config.
4. `ukc/sync.sh`, and wait for the first scan.
5. [Enrol the machine in bb](#4-enrol-the-machine-in-bb), with all four steps. The machine gets a new host id.
6. Add the `console` source on the new host id, as in [step 5](#5-move-the-console-project), and delete the source of the old host id.
7. [Log in to AWS](#7-log-in-to-aws).
8. [Join the tailnet](#8-join-the-tailnet). Remove the old node in the Tailscale admin console.

## Checks

1. `ssh remote-dev id` gives uid 1000, and the shell is zsh.
2. `mutagen sync list remote-dev remote-dev-ghost-in-the-shell` says `Watching for changes` with no conflict.
3. `bb machine list` shows `remote-dev` as connected.
4. The test thread writes a file that shows on the Mac.
5. `unikraft instances stop remote-dev && unikraft instances start remote-dev`: ssh gives no host key warning, bb connects again, and `mutagen sync resume remote-dev` continues.
6. `ssh remote-dev docker run --rm hello-world` prints `Hello from Docker!`. `ssh remote-dev 'docker run -d --rm --name t alpine sleep 30; docker exec t cat /etc/alpine-release'` prints a version.
7. `ssh remote-dev findmnt -n -o FSTYPE /` prints `ext4`, and a package from `sudo apt-get install` before check 5 is still there after it.
8. `ssh remote-dev tailscale status` shows the machine as online after check 5.
9. After the stop in check 5, `unikraft instances logs fra/remote-dev | grep ukc:` shows `stopped, 0 processes and 0 mounts left`.

## Roll back

```sh
mutagen sync terminate remote-dev remote-dev-ghost-in-the-shell
unikraft instances delete remote-dev
unikraft services delete remote-dev
# keep the volume, or: unikraft volumes delete remote-dev
bb project source delete proj_vvmfzvvmv9 <the remote-dev source id>
```

Remove the `Include` line from `~/.ssh/config`, and unset `PR_REVIEWS_MACHINE`. The sbx container never stopped.

## Known gaps

- The image holds Go, Node, Deno, zig, gcc, Python, and Docker, but maybe not all the build tools that the `t3code-kit` adds to the sbx container.
- The machine does not sign commits. A bb thread has no ssh agent, and the machine must not depend on the Mac or on a passphrase at each boot. Each option that signs with no person present gives every thread the key, because `agent` has sudo with no password. The work repositories do not require a signature, so `push-home.sh` sets `commit.gpgsign` and `tag.gpgsign` to `false` in the work git config of the machine. A commit from the machine gets no "Verified" badge on GitHub. The Mac and sbx still sign.
- The machine holds every repository, but only some projects have a bb source on it. The other projects stay on sbx. To move one, add its source as in step 5.
- A shared-machine mode for the Unikraft Cloud bb plugin, with one persistent sandbox per project, would replace this folder. It needs a change in the bastion API.
