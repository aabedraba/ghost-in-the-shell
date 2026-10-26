Release the loaded agent runtime of an idle thread, the same as `bb thread stop`.

## What you get

- **A release button.** On an idle or failed thread, a Power button in the composer releases the agent runtime. The thread keeps its history and environment, and the next message starts the runtime again.
- **Double Escape to release.** Press Escape twice in 400 ms on an idle thread. After the first press the icon shows `Esc`, so you can see that the shortcut is armed.

## How it works

bb's own Stop button shows only while a turn runs. This plugin covers the idle case, where the runtime otherwise stays loaded for 30 minutes. Before it calls stop, the plugin reads the thread status again, so a stale click never interrupts a new turn.

## Requirements

No account, service or settings. It works in thread composers in the regular (expanded) layout.
