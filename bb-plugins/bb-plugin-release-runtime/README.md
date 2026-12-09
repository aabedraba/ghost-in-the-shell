# Release Runtime

Release the loaded agent runtime of an idle thread from its composer. This is
the same call as `bb thread stop <id>`.

## Why

bb shows its **Stop run** button only while a turn runs. On a running thread,
`threads.stop` interrupts the turn, and the host then releases the runtime. On
an idle or failed thread there is no button, and the runtime stays loaded until
bb releases it after 30 idle minutes. This plugin adds a button for that case.

## Use

When the thread is idle or failed, a Power button shows in the composer, before
the voice and send buttons. Click it, or press Escape twice in 400 ms. The
plugin reads the thread status again, then calls `sdk.threads.stop`. The first
Escape press replaces the icon with `Esc` for 400 ms.

The thread keeps its history, metadata and environment. The next message starts
the agent runtime again and resumes the conversation.

bb exposes no "runtime loaded" flag. After a release, the button shows a
disabled PowerOff icon until the thread runs again. After a page reload, the
button shows as enabled. A release of a thread with no loaded runtime succeeds
and changes nothing.

## Double Escape

The shortcut acts only on an idle or failed thread, so it does not collide with
Play Continue's double Escape, which acts only while a turn runs. Single
presses, held-key repeats and presses with a modifier do nothing. The shortcut
yields to menus, dialogs, IME composition and text fields outside the composer.
With several composers on screen, focus must be in the target composer.

## Limits

- The button is a composer action, so it follows bb's action rules. It shows
  in thread composers in the expanded layout only. If more than three plugins
  add composer actions, bb can move it to an overflow menu, and the shortcut
  works only when that menu mounts it.
- A pending thread (one that never started) has no runtime, and a stop on it
  cancels the start. The plugin does not show the button for a pending thread.

## Install

```sh
bb plugin install /path/to/bb-plugin-release-runtime --yes
```

## Development

```sh
nub install
nub run test
nub run typecheck
nub run build
```
