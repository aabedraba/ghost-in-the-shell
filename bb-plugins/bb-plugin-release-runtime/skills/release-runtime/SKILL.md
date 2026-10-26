---
name: release-runtime
description: Explain or troubleshoot the Release Runtime plugin, which releases the loaded agent runtime of an idle bb thread from its composer with a Power button or a double Escape.
---

# Release Runtime

- On an idle or failed thread, a Power button shows in the thread composer.
  A click, or two Escape presses in 400 ms, calls `sdk.threads.stop`. That is
  the same call as `bb thread stop <id>`.
- The plugin reads the thread status again before the call. It does nothing if
  a turn started, because a stop on a running thread interrupts that turn.
- No button shows for a pending thread, because a stop on it cancels the start.
- bb has no "runtime loaded" flag. After a release, the button shows a disabled
  PowerOff icon until the next run. A release with no loaded runtime succeeds.
- No commands, settings or server behavior. The button needs the expanded
  composer layout. bb can move it to an overflow menu if more than three plugins
  add composer actions.
