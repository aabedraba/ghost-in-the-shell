---
name: projects-with-threads
description: Explains why a project with no threads is missing from the sidebar thread list, and how to sync the list now. Use when a project group is in More or missing from the "By project" organization, or when someone asks about the Projects With Threads plugin.
---

# Projects With Threads

This plugin keeps the sidebar thread list free of empty projects. It writes
the thread list's `hiddenGroups` preference:

- A project with no threads goes into `hiddenGroups` as `project:<projectId>`,
  so the thread list moves it into More.
- When that project gets a thread, the plugin removes the key again.
- The plugin counts threads in the lifecycles that `threadLifecycles` selects.
  With the default `["active"]`, a project that has only archived threads is
  empty.
- The plugin removes only the keys that it added itself. It never changes a
  group that the user hid by hand.

The plugin syncs at startup, and again about one second after a thread or a
project changes. To sync now, and to see what changed:

```sh
bb projects-with-threads sync [--json]
```

If a sync fails, read `bb plugin logs projects-with-threads`. The plugin needs
the bundled `thread-list` plugin to be enabled.
