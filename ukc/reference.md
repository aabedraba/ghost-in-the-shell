# remote-dev reference

The internals of the machine. [README.md](README.md) has the setup.

## The image

The image is Ubuntu 24.04 as a full system, not the minimal container image. The first `apt` step comes from [boldsoftware/exeuntu](https://github.com/boldsoftware/exeuntu): it takes the security updates, puts back the man pages, and installs a server package set with `build-essential`, Python, browser libraries, fonts, `ffmpeg`, and `imagemagick`. The `ubuntu` user becomes `agent`, with uid 1000 and sudo with no password. The image holds no ssh host keys and an empty `/etc/machine-id`, so each machine makes its own.

`build.sh` runs `build-home.sh` first, which fills the generated half of `ukc/home`. The `home` stage of the Dockerfile copies `ukc/home` and runs its scripts in this order: worktrunk, nub, Claude Code, the worktrunk plugin, the settings, the AWS CLI, and zsh with oh-my-zsh. The dotfiles, the rules, and the terminfo come with the copy.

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

**Claude Code hooks.** The settings script adds three hooks from `~/.local/lib/ghost-in-the-shell/hooks` to `~/.claude/settings.json`.

- `artifact-pool-note.sh` runs at the start of a session. If the bb Account Pooler routes the thread, the hook tells the agent to run `bb pool bypass` before it publishes an artifact. Claude Code refuses the Artifact tool in a routed thread before a tool hook can run, so the note comes at the start.
- `plan-ref-gate.py` runs before each shell command. It stops a `git push` or a `gh stack` push if a commit in the push names a private plan. The patterns are in `~/.config/ghost-in-the-shell/plan-refs.conf`, with one line for each repository: text from the remote URL, the path that can hold references, and a Python regex. That file is only on the machine, because this repository is public.
- `commit-gate.py` runs before each shell command. It stops a `git push` or a `gh stack` push for two causes. The first cause is a commit message over the limits in `commit-gate.conf`, which is next to the script. Each line of that file gives text from the remote URL, the longest message line, and the most words in a body. The second cause is a code comment that the `no-comments` check did not see. The agent does the check, then puts `NO_COMMENTS_CHECKED=1` in front of the push. The gate then records each comment in `~/.local/state/ghost-in-the-shell/no-comments`, so one comment needs one check. License headers and tool directives do not count.
- If one of the two gates stops with an error on a push, the gate stops the push and gives the error to the agent. A command that is not a push continues.

On the Mac, `install.sh` runs `host/claude-hooks/install.sh`, which puts the same hooks into the same paths. If `plan-refs.conf` is not on the Mac, that script copies it from the machine one time.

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

Then run `ukc/up.sh` and `mutagen sync resume remote-dev remote-dev-ghost-in-the-shell`. The host key is on the volume, so ssh gives no warning. Delete the old volume when the [checks](README.md#checks) pass.
