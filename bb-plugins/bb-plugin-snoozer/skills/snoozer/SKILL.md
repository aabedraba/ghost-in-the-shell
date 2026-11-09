---
name: snoozer
description: Snooze a bb thread until a time, list snoozed threads, or wake one early with `bb snoozer`. Use when someone asks to snooze, hide until later, or remind them of a thread, or asks where a snoozed thread went.
---

# Snoozer

- The thread menu has a Snooze entry in the same group as Pin and Mark unread.
  It offers In 3 hours, Tomorrow, In 3 days, and Next week. Tomorrow, In 3
  days, and Next week wake the thread at 09:00. The menu computes each time in the browser's time zone.
- A snooze sets the thread to `hidden`, so the thread leaves the sidebar. It
  does not archive the thread, because an archive can tear down a worktree
  environment. A running turn continues while the thread is hidden.
- At the wake time, the server sets the thread to `visible` again and marks it
  unread. The server checks every 15 seconds. A thread that was already hidden
  before the snooze stays hidden.
- On a snoozed thread, the same entry reads Unsnooze. Unsnooze shows the
  thread at once and does not mark it unread.
- The plugin does not offer Snooze on an archived thread.

## Commands

```
bb snoozer list [--json]
bb snoozer snooze <thread-id> <when>
bb snoozer wake <thread-id>
```

`<when>` is a duration (`45m`, `2h`, `1d`, `1w`), a preset id (`tomorrow`,
`in-3-days`, `next-week`), or an ISO date. CLI presets use the time
zone of the bb server, not the browser.

## Storage

Each snooze is one key, `snooze:<thread-id>`, in the plugin key-value store. It
holds the wake time and the visibility that the thread had before the snooze.
