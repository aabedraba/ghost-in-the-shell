import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";

const THREAD_LIST_PLUGIN_ID = "thread-list";
const OWNED_KEY = "owned-hidden-projects";
const DEBOUNCE_MS = 1_000;

const threadListPreferencesSchema = z.object({
  preferences: z
    .object({
      hiddenGroups: z.array(z.string()),
      threadLifecycles: z.array(z.enum(["active", "archived"])),
    })
    .passthrough(),
});

interface SyncResult {
  hidden: string[];
  shown: string[];
  owned: string[];
}

function projectGroupKey(projectId: string): string {
  return `project:${projectId}`;
}

export default async function plugin(bb: BbPluginApi) {
  async function projectHasThreads(
    projectId: string,
    lifecycles: readonly ("active" | "archived")[],
  ): Promise<boolean> {
    for (const lifecycle of lifecycles) {
      const threads = await bb.sdk.threads.list({
        projectId,
        archived: lifecycle === "archived",
        limit: 1,
      });
      if (threads.length > 0) return true;
    }
    return false;
  }

  async function sync(): Promise<SyncResult> {
    const { preferences } = await bb.sdk.plugins.callRpc({
      pluginId: THREAD_LIST_PLUGIN_ID,
      method: "listPreferences",
      input: null,
      outputSchema: threadListPreferencesSchema,
    });
    const projects = await bb.sdk.projects.list({ includePersonal: true });

    const emptyKeys = new Set<string>();
    for (const project of projects) {
      if (!(await projectHasThreads(project.id, preferences.threadLifecycles))) {
        emptyKeys.add(projectGroupKey(project.id));
      }
    }

    // Only release the groups this plugin hid. A project the user hid by hand
    // stays hidden when it gets threads.
    const owned = new Set(await bb.storage.kv.get<string[]>(OWNED_KEY));
    const hiddenGroups = new Set(preferences.hiddenGroups);
    const shown: string[] = [];
    const hidden: string[] = [];

    for (const key of owned) {
      if (emptyKeys.has(key)) continue;
      owned.delete(key);
      if (hiddenGroups.delete(key)) shown.push(key);
    }
    for (const key of emptyKeys) {
      if (hiddenGroups.has(key)) continue;
      hiddenGroups.add(key);
      owned.add(key);
      hidden.push(key);
    }

    await bb.storage.kv.set(OWNED_KEY, [...owned]);
    if (hidden.length > 0 || shown.length > 0) {
      await bb.sdk.plugins.callRpc({
        pluginId: THREAD_LIST_PLUGIN_ID,
        method: "setPreference",
        input: { key: "hiddenGroups", value: [...hiddenGroups] },
        outputSchema: z.unknown(),
      });
      bb.log.info(
        `hid ${hidden.length} empty project(s), showed ${shown.length} project(s) with threads`,
      );
    }
    return { hidden, shown, owned: [...owned] };
  }

  // Coalesce bursts of thread changes into one sync, and never run two syncs
  // at once: both read and then write the whole hiddenGroups list.
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running: Promise<void> | null = null;
  let pending = false;

  function runSync(): Promise<void> {
    if (running !== null) {
      pending = true;
      return running;
    }
    running = (async () => {
      try {
        do {
          pending = false;
          await sync();
        } while (pending);
      } catch (error) {
        bb.log.warn(
          `could not sync the thread list: ${error instanceof Error ? error.message : String(error)}`,
        );
      } finally {
        running = null;
      }
    })();
    return running;
  }

  function scheduleSync(): void {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void runSync();
    }, DEBOUNCE_MS);
  }

  bb.events.on("thread.created", scheduleSync);
  bb.events.on("thread.archived", scheduleSync);
  bb.events.on("thread.unarchived", scheduleSync);
  bb.events.on("thread.deleted", scheduleSync);
  const unsubscribe = bb.sdk.subscribe({
    event: "project:changed",
    callback: (event) => {
      if (
        event.changes.some(
          (change) =>
            change === "project-created" ||
            change === "project-deleted" ||
            change === "threads-changed",
        )
      ) {
        scheduleSync();
      }
    },
  });

  bb.onDispose(() => {
    unsubscribe();
    if (timer !== null) clearTimeout(timer);
  });

  const usage = [
    "Usage:",
    "  bb projects-with-threads sync [--json]",
  ].join("\n");

  bb.cli.register({
    name: "projects-with-threads",
    summary: "Hide empty projects from the sidebar thread list",
    commands: [
      {
        name: "sync",
        summary:
          "Hide the projects with no threads and show the projects with threads now",
        usage: "bb projects-with-threads sync [--json]",
      },
    ],
    async run(argv) {
      const json = argv.includes("--json");
      const [command] = argv.filter((arg) => arg !== "--json");
      if (command === undefined || command === "help" || command === "--help") {
        return { exitCode: 0, stdout: usage };
      }
      if (command !== "sync") return { exitCode: 1, stderr: usage };
      const result = await sync();
      return {
        exitCode: 0,
        stdout: json
          ? JSON.stringify(result)
          : [
              `Hidden now: ${result.hidden.length}`,
              `Shown now: ${result.shown.length}`,
              `Hidden by this plugin: ${result.owned.length}`,
            ].join("\n"),
      };
    },
  });

  scheduleSync();
}
