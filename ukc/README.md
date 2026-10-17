# A trial: bb threads on one Unikraft Cloud machine

This folder runs the sandbox model of this repository on Unikraft Cloud instead of Docker Sandboxes. One microVM holds all the threads of a project, and mutagen keeps `~/github/unikraft-cloud` in sync at the same path inside it. Nothing outside `ukc/` changes, and the sbx sandbox continues to work during the trial.

The Unikraft Cloud bb plugin in `~/github/unikraft-labs/bb-plugin` is not part of this. It makes one microVM for each thread, and its bastion keys a sandbox by the thread id. This trial enrols one hand-made instance as a bb `manual` machine, the same way the sbx container is enrolled.

| Piece | On sbx | On Unikraft Cloud |
| --- | --- | --- |
| The machine | the container `claude-unikraft-cloud` | the instance `ukc-unikraft-cloud`, named `remote-dev` in bb, in ssh, and as its hostname |
| The folder | a bind mount at the Mac path | a volume at the Mac path, in sync with mutagen |
| The home | `/home/agent` in the container | the volume `ukc-home-v2`, seeded from the image on the first boot, then updated by `ukc/push-home.sh` |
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

The image also gives `agent` sudo with no password, the `en_US.UTF-8` locale that the Mac sends over ssh, and the hostname `remote-dev`. The rootfs does not persist, so a package that `sudo apt-get install` adds is gone at the next boot. A tool that every thread needs goes in the Dockerfile.

The bb host package is pinned to the version of the bb desktop app, because a host package speaks only to a server of its own protocol version. After a bb upgrade, build again and make a new instance. The volumes survive.

To run the entrypoint on the Mac after `--local`:

```sh
docker run --rm -it -p 2222:22 -e PUBKEY="$(cat ~/.ssh/id_ed25519.pub)" ukc-agent:$(jq -r .version /Applications/bb.app/Contents/Resources/app.asar.unpacked/node_modules/bb-app/package.json)
ssh -p 2222 -o StrictHostKeyChecking=no agent@localhost id
```

## 2. Create the machine

```sh
ukc/up.sh
```

It creates the volumes `ukc-home-v2` (40 GiB) and `ukc-workspace-v2` (10 GiB), the service group `ukc-unikraft-cloud` with the port `2222:22/tls`, and the instance. Then it writes `ukc/ssh-config.local` with the hostname. Add this line to `~/.ssh/config` once:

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
- A volume cannot be resized. `ukc-home-v2` and `ukc-workspace-v2` replace the first 2 GiB volumes, `ukc-home` and `ukc-workspace`.

To put a new image on the machine, see [Recreate the machine](#recreate-the-machine).

To grow a volume, make a new one and copy the data. The new volume must be at the main path, where the entrypoint gives it to `agent`:

1. `mutagen sync pause ukc-unikraft-cloud`, then `unikraft volumes create --metro fra --name <new> --size <size>`.
2. Stop the instance. Detach all the volumes. Attach the new volume at the main path, and the old one at `/mnt/old-*` with `--readonly`.
3. Start the instance. The home now holds a new host key, so connect with `-o UserKnownHostsFile=<a temporary file>`. Stop the daemon with `pkill -f "[u]kc-daemon-loop"; pkill -f "[h]ost-daemon"`, then `cp -a /mnt/old-home/. /home/agent/`. The old host key is not copied, because root owns it.
4. Stop the instance, detach the old volume, and start it again. Change the name in `ukc/common.sh`.
5. Replace the host key: `ssh-keygen -R ukc-unikraft-cloud`, then add the line from the temporary file to `~/.ssh/known_hosts`. Then `mutagen sync resume ukc-unikraft-cloud`.

Scale-to-zero is off. The mutagen session holds an SSH connection open, and the bb daemon holds a connection to the server, so the instance never idles in any case.

## 3. Sync the folder

```sh
ukc/sync.sh
mutagen sync monitor ukc-unikraft-cloud
```

The session syncs `console` and its worktrees only. `ukc/mutagen.yml` explains the rule and how to widen it. The first scan reads every `.git` of `console` and its worktrees, so it takes a while. Then:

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

`push-home.sh` runs `build-kit.sh`, then copies the kit home, `skills/`, `agents/`, and the git name and email of the Mac. It replaces `~/.claude/rules`, `~/.claude/skills`, and `~/.claude/agents` as a whole, so a skill that `skills add` put only on the machine is deleted. It also runs `aws.sh` and `settings.sh`, so a tool that the kit adds later gets to the machine too. `install.sh` skips the step when `ssh remote-dev` does not connect.

## 7. Log in to AWS

`~/.aws/config` comes from the Mac with the profiles `eks-prod` and `eks-staging`. The SSO token does not, so log in once on the machine. The machine needs no browser:

```sh
ssh remote-dev
aws sso login --sso-session unikraft --use-device-code
```

Open the URL on the Mac and approve the code. The token stays in `~/.aws/sso/cache` on the home volume until it expires. Then log in again.

## Recreate the machine

### A new image, the same data

Use this after a bb upgrade, or after a change to the Dockerfile or the entrypoint. The volumes stay, so the bb enrolment, the tokens in `~/.ukc/env`, the AWS login, and the ssh host key stay too.

```sh
ukc/build.sh
unikraft instances delete fra/ukc-unikraft-cloud
ukc/up.sh
./install.sh
```

Then do the [checks](#checks).

### From zero, on new volumes

Use this when the volumes are gone. The new home has a new host key and no enrolment.

1. `ukc/build.sh`, then `ukc/up.sh`.
2. `ssh-keygen -R ukc-unikraft-cloud`, so that ssh accepts the new host key. The `Include` line in `~/.ssh/config` stays.
3. `./install.sh`. The seed does not hold the skills, the subagents, the git identity, or the AWS config.
4. `ukc/sync.sh`, and wait for the first scan.
5. [Enrol the machine in bb](#4-enrol-the-machine-in-bb), with all four steps. The machine gets a new host id.
6. Add the `console` source on the new host id, as in [section 5](#5-move-the-console-project), and delete the source of the old host id.
7. [Log in to AWS](#7-log-in-to-aws).

## Checks

1. `ssh remote-dev id` gives uid 1000, and the shell is zsh.
2. `mutagen sync list ukc-unikraft-cloud` says `Watching for changes` with no conflict.
3. `bb machine list` shows `remote-dev` as connected.
4. The test thread writes a file that shows on the Mac.
5. `unikraft instances stop ukc-unikraft-cloud && unikraft instances start ukc-unikraft-cloud`: ssh gives no host key warning, bb reconnects, and `mutagen sync resume ukc-unikraft-cloud` continues.

## Roll back

```sh
mutagen sync terminate ukc-unikraft-cloud
unikraft instances delete ukc-unikraft-cloud
unikraft services delete ukc-unikraft-cloud
# keep the volumes, or: unikraft volumes delete ukc-home-v2 ukc-workspace-v2
bb project source delete proj_vvmfzvvmv9 <the ukc source id>
```

Remove the `Include` line from `~/.ssh/config`, and unset `PR_REVIEWS_MACHINE`. The sbx container never stopped.

## Known gaps

- The image holds Node and git, and not the Go toolchain or the other build tools that the `t3code-kit` adds to the sbx container. A thread that must build `console` needs them in the Dockerfile.
- A work repository has `commit.gpgsign = true`, and the key is the one in the ssh agent of the Mac. A commit from an ssh session with agent forwarding is signed. A commit from a bb thread fails, because the daemon has no agent. `pr-reviews` commits on the Mac, so this does not matter for it.
- The other nine projects stay on sbx. To move them, remove the `/*` rule from `ukc/mutagen.yml` and add their sources.
- A shared-machine mode for the Unikraft Cloud bb plugin, with one persistent sandbox per project, would replace this folder. It needs a change in the bastion API.
