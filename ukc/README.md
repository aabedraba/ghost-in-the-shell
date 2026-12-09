# remote-dev

One Unikraft Cloud instance that runs the bb threads of some projects. mutagen keeps my repositories in sync at the same paths on the machine, so a file that a thread writes shows up on the Mac.

The machine is a full Ubuntu system on a persistent root volume. Packages, the home, Docker data, and the tailnet node stay after a restart and after a new image. bb sees it as a `manual` machine. The Unikraft Cloud bb plugin is a different model, with one microVM for each thread.

## Machines

Each file in `ukc/machines/` holds the settings of one machine. `ukc/common.sh` holds the settings that they share.

| Machine | Organisation and profile | Size | Folders in sync | bb server |
| --- | --- | --- | --- | --- |
| `remote-dev` | `abdallah_unikraft`, the active profile | 8 vCPUs, 16 GiB, 200 GiB volume | `~/github/unikraft-cloud`, this repository | `abdallah-unikraft.getbb.app` |
| `personal-dev` | `aabedraba`, the profile `aabedraba` | 4 vCPUs, 8 GiB, 100 GiB volume | `~/github/aabedraba`, `~/github/tatreez-io` | `abedraba.getbb.app` |

`UKC_MACHINE` selects the machine. If it is not set, the name in `ukc/machine.local` selects it. That file is not in git, so each Mac keeps its own. With no file, the machine is `remote-dev`.

```sh
echo personal-dev > ukc/machine.local
```

To change one setting for one run, set it in the environment, for example `UKC_VCPUS=2 ukc/up.sh`. The scripts set `UNIKRAFT_PROFILE`, but a `unikraft` command that you type does not. For `personal-dev`, add `--profile aabedraba` to the commands below.

The examples below use `remote-dev`.

## Set up

You need the `unikraft` CLI with the metro `fra`, Docker, mutagen (`brew install mutagen-io/mutagen/mutagen`), and `~/.ssh/id_ed25519.pub`.

**Make the machine:**

1. Build the image. The tag is the version of the bb desktop app.

   ```sh
   ukc/build.sh --local   # Docker only: check that the Dockerfile builds
   ukc/build.sh           # build, then push to index.unikraft.io
   ```

2. Create the volume, the service group, the instance, and the [watchdog](reference.md#restarts-and-the-watchdog). A second run is safe.

   ```sh
   ukc/up.sh
   ```

3. `up.sh` writes `ukc/ssh-config.remote-dev.local`. Add this line to `~/.ssh/config` once:

   ```
   Include ~/github/aabedraba/ghost-in-the-shell/ukc/ssh-config.*.local
   ```

4. Do a test:

   ```sh
   ssh remote-dev 'id; echo $SHELL; node --version; bb --version; claude --version'
   ```

**Sync the folders:**

```sh
ukc/sync.sh
mutagen sync monitor remote-dev
```

`UKC_SYNC` in the machine file lists the sessions, and `ukc/sync.sh status` shows them. The first scan reads each `.git`, so it takes a while. The Mac wins a conflict.

`node_modules` does not sync, because it holds native code for macOS. The bb plugins step of `install.sh` runs `nub install` for each plugin on the machine. `ukc/mutagen.yml` tells how to change an ignore rule.

**Enrol the machine in bb:**

1. Make the machine record. The CLI does not print the bundle, so copy the enrolment command from **Machines** in the bb app.

   ```sh
   bb machine create --provider manual --no-wait --json
   ```

2. Run only the `bb machine enroll` part of that command on the machine, then give the machine its name:

   ```sh
   ssh remote-dev 'bb machine enroll --bootstrap-file ~/.ukc/bootstrap.json && rm ~/.ukc/bootstrap.json'
   bb machine rename <host id> remote-dev
   ```

3. Give Claude Code a token. Run `claude setup-token` on the Mac, then:

   ```sh
   ssh remote-dev 'umask 077; printf "export CLAUDE_CODE_OAUTH_TOKEN=%s\n" "<token>" >> ~/.ukc/env'
   ssh remote-dev 'pkill -f "[h]ost-daemon"'
   ```

   The daemon loop reads `~/.ukc/env` before each start. The brackets stop `pkill` from killing the ssh session.

4. Log in to GitHub, then push the home. `push-home.sh` sets git to use HTTPS with the `gh` token, because a bb thread has no ssh agent.

   ```sh
   ssh -t remote-dev gh auth login
   ukc/push-home.sh
   ```

5. Give the bb desktop app a way in:

   ```sh
   nub --node /Applications/bb.app/Contents/Resources/app.asar.unpacked/node_modules/bb-app/dist/bb-app.js \
     client ssh-target set http://127.0.0.1:38886 remote-dev --host-id <host id>
   ```

**Add a project.** Add a source on the machine, then start a test thread. The file must show up in `git status` on the Mac.

```sh
bb project source add proj_vvmfzvvmv9 --path /Users/abdallah_unikraft/github/unikraft-cloud/console --machine remote-dev
bb thread spawn --project proj_vvmfzvvmv9 --machine remote-dev \
  --environment-provider flexible-worktrees \
  --environment-inputs '{"mode":"existing","checkout":"/Users/abdallah_unikraft/github/unikraft-cloud/console"}' \
  --prompt 'Create UKC-TRIAL.md with the hostname and the date'
```

**Log in to AWS.** `~/.aws/config` comes from the Mac. The SSO token does not.

```sh
ssh remote-dev
aws sso login --sso-session unikraft --use-device-code
```

**Join the tailnet.** Open the URL on the Mac, then approve `remote-dev` in the Tailscale admin console. The node key stays on the volume.

```sh
ssh -t remote-dev sudo tailscale up
```

**Connect Rex.** Install Rex on the machine from its apt repository. Do not enable its systemd units. The entrypoint starts `rex server run` at each boot. Then serve it on the tailnet. Use port 443, because the tailnet policy blocks port 7297.

```sh
ssh remote-dev sudo tailscale serve --bg --https=443 unix:/run/rex/serve.sock
```

In the Rex app, click **Add Remote Host…** and enter `https://remote-dev.unikraft.ts.net`. For the CLI, `host/rex/init.lua` declares the host. Run `rex -S remote-dev whoami` to do a test.

## Update

The home comes from the image on the first boot only. A change to `AGENTS.md`, `rules/`, `skills/`, `shell/`, `ukc/home`, the git config, or `~/.aws/config` gets to the machine only when you push it:

```sh
./install.sh               # the Mac, then the machine
ukc/push-home.sh           # the machine only
ukc/push-home.sh --dry-run
```

`push-home.sh` replaces `~/.claude/rules` and `~/.claude/skills` on the machine. A skill that `skills add` put only on the machine goes away.

For a new image, a change to the boot scripts, or a new bb version:

```sh
ukc/build.sh
unikraft instances delete fra/remote-dev
ukc/up.sh
./install.sh
```

The root volume stays, so the enrolment, the tokens, the logins, and the ssh host key stay too. A change to the Dockerfile does not get to an existing volume. Install it by hand, or see [the root volume](reference.md#the-root-volume).

## Recreate from zero

Use this when the volume is gone. The transcripts of the old home are on the Mac in `~/backups/claude/live/extracted/remote-dev/`.

1. `ukc/build.sh`, then `ukc/up.sh`.
2. `ssh-keygen -R remote-dev`, so that ssh accepts the new host key.
3. `./install.sh`.
4. `ukc/sync.sh`, and wait for the first scan.
5. Do each step of [Set up](#set-up) from **Enrol the machine in bb**. The machine gets a new host id, so delete the project sources of the old one.
6. Remove the old node in the Tailscale admin console.

## Checks

1. `ssh remote-dev id` gives uid 1000, and the shell is zsh.
2. `mutagen sync list` says `Watching for changes`, with no conflict.
3. `bb machine list` shows `remote-dev` as connected.
4. A test thread writes a file that shows up on the Mac.
5. After `unikraft instances stop remote-dev && unikraft instances start remote-dev`, ssh gives no host key warning, bb connects again, and mutagen continues.
6. `ssh remote-dev docker run --rm hello-world` prints `Hello from Docker!`.
7. `ssh remote-dev findmnt -n -o FSTYPE /` prints `ext4`.
8. `ssh remote-dev tailscale status` shows the machine as online after check 5.

## Roll back

```sh
mutagen sync terminate remote-dev remote-dev-ghost-in-the-shell
unikraft instances delete remote-dev
unikraft services delete remote-dev
unikraft volumes delete remote-dev   # only if you do not want the data
bb project source delete proj_vvmfzvvmv9 <the remote-dev source id>
```

Then remove the `Include` line from `~/.ssh/config`.

## Not included

- **Commit signing.** A bb thread has no ssh agent, and `agent` has sudo with no password, so a key on the machine is a key for each thread. `push-home.sh` turns signing off in the work git config of the machine. The Mac still signs.
- **All projects.** The machine holds each repository, but only some projects have a bb source on it. To move one more, add its source.

## More

The [reference](reference.md) has the image contents, the root volume, the restart watchdog, the platform facts, and the steps to grow or rename the volume.
