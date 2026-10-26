import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";

const PR_STATUS_PLUGIN = "bb--github-pr-status";
const PREFIX = /^#\d+ - /;
// The PR status plugin keeps a "no PR" result for 10 seconds. A PR that the
// turn opened can show only after that time.
const RECHECK_MS = 15_000;
const BATCH = 200;

const pullRequestsSchema = z.record(
  z.string(),
  z
    .object({
      outcome: z.string(),
      pullRequest: z.object({ number: z.number().int(), title: z.string() }).optional(),
    })
    .loose(),
);

type ThreadRef = { id: string; environmentId: string | null; title: string | null };
type PullRequest = { number: number; title: string };

export function prTitle(title: string | null, pr: PullRequest): string {
  const base = title?.replace(PREFIX, "").trim() || pr.title;
  return `#${pr.number} - ${base}`;
}

export default async function plugin(bb: BbPluginApi) {
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let disposed = false;

  async function pullRequests(environmentIds: string[]): Promise<Map<string, PullRequest>> {
    const result = await bb.sdk.plugins.callRpc({
      pluginId: PR_STATUS_PLUGIN,
      method: "pullRequests",
      input: { keys: environmentIds },
      outputSchema: pullRequestsSchema,
    });
    const found = new Map<string, PullRequest>();
    for (const [environmentId, row] of Object.entries(result)) {
      if (row.outcome === "available" && row.pullRequest) found.set(environmentId, row.pullRequest);
    }
    return found;
  }

  /** Returns the threads that have no PR yet. */
  async function renameThreads(threads: ThreadRef[]): Promise<ThreadRef[]> {
    const withEnvironment = threads.filter((t) => t.environmentId !== null);
    if (withEnvironment.length === 0) return [];
    const prs = await pullRequests([...new Set(withEnvironment.map((t) => t.environmentId!))]);
    const missing: ThreadRef[] = [];
    for (const thread of withEnvironment) {
      const pr = prs.get(thread.environmentId!);
      if (!pr) {
        missing.push(thread);
        continue;
      }
      const title = prTitle(thread.title, pr);
      if (title === thread.title) continue;
      await bb.sdk.threads.update({ threadId: thread.id, title });
      bb.log.info(`renamed ${thread.id} to ${JSON.stringify(title)}`);
    }
    return missing;
  }

  async function check(thread: ThreadRef) {
    const missing = await renameThreads([thread]);
    if (missing.length === 0 || disposed) return;
    const timer = setTimeout(() => {
      timers.delete(timer);
      // Read the thread again, because the title can change in the wait.
      bb.sdk.threads
        .get({ threadId: thread.id })
        .then((fresh) => renameThreads([fresh]))
        .catch((error) => bb.log.warn(`recheck of ${thread.id} failed: ${error}`));
    }, RECHECK_MS);
    timers.add(timer);
  }

  bb.events.on("thread.idle", ({ thread }) =>
    check(thread).catch((error) => bb.log.warn(`check of ${thread.id} failed: ${error}`)),
  );

  // Events that occur while the plugin is not loaded do not come again, so
  // examine all threads at load.
  async function reconcile() {
    for (let offset = 0; !disposed; offset += BATCH) {
      const page = await bb.sdk.threads.list({ archived: false, limit: BATCH, offset });
      await renameThreads(page);
      if (page.length < BATCH) return;
    }
  }
  reconcile().catch((error) => bb.log.warn(`reconcile failed: ${error}`));

  return () => {
    disposed = true;
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
  };
}
