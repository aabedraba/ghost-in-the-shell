Shows a project in the sidebar thread list only when the project has threads.

## What you get

- Projects with no threads move into More in the "By project" organization.
- A project comes back to the list when it gets its first thread.
- A `bb projects-with-threads sync` command that syncs the list now.

## How it works

The plugin writes the Thread list plugin's `hiddenGroups` preference. It
removes only the project groups that it hid itself, so a group that you hide
by hand stays hidden.
