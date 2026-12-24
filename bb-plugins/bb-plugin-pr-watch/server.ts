import { PluginCliError, cliCommand, defineCli, type BbPluginApi } from '@get-bb/plugin-sdk';
import { z } from 'zod';
import { HOST_CALL_TIMEOUT_MS, hostContract, watchSchema, type Watch } from './contract';
import type { Digest } from './logic';
import { WatchRefused, createWatcher, type CheckOutcome, type Target, type WatchDeps } from './watch';

const KEY_PREFIX = 'watch:';
const PR_STATUS_PLUGIN = 'bb--github-pr-status';
const COPILOT_PLUGIN = 'copilot-reviews';
const NOTIFICATIONS_PLUGIN = 'push-notifications';

const pullRequestsSchema = z.record(
  z.string(),
  z
    .object({
      outcome: z.string(),
      message: z.string().optional(),
      pullRequest: z
        .object({ url: z.string(), state: z.enum(['draft', 'open', 'merged', 'closed']) })
        .loose()
        .optional(),
    })
    .loose(),
);

function isNotFound(cause: unknown): boolean {
  return (cause as { status?: unknown } | null)?.status === 404;
}

function describe(watch: Watch): string {
  const state = [
    watch.draft ? 'draft' : 'open',
    watch.approved ? 'approved' : null,
    watch.conflict ? `conflict with ${watch.base}` : null,
    `${watch.openFromAgents} open from a reviewer agent`,
    `${watch.openFromPersons} open from a person`,
  ].filter(part => part !== null);
  return `${watch.threadId}  ${watch.repository}#${watch.number}  ${state.join(', ')}  ${watch.url}`;
}

function describeOutcome(watch: Watch, outcome: CheckOutcome | null): string {
  const name = `${watch.repository}#${watch.number}`;
  if (outcome === null) return `${name}: the check failed. \`bb plugin list\` shows the reason.`;
  if (outcome.kind === 'silent') return `${name}: nothing new.`;
  if (outcome.kind === 'waiting') return `${name}: ${outcome.items} new, in the quiet time.`;
  if (outcome.kind === 'stopped') return `${name}: the watch stopped. ${outcome.reason}`;
  const parts = [outcome.items > 0 ? `${outcome.items} new` : null, outcome.conflict ? 'a conflict' : null];
  return `${name}: told thread ${watch.threadId} about ${parts.filter(part => part !== null).join(' and ')}.`;
}

export default async function prWatchPlugin(bb: BbPluginApi) {
  const settings = bb.settings.define({
    auto: {
      type: 'boolean',
      label: 'Watch the pull request of each thread when the thread becomes idle',
      default: true,
    },
    quietMinutes: {
      type: 'number',
      label: 'Minutes with no new comment before the thread gets the batch, and minutes that a conflict must stay',
      experimental_schema: z.number().min(0).max(60),
      default: 5,
    },
    digest: {
      type: 'boolean',
      label: 'Send a digest of the watched pull requests on each weekday',
      default: true,
    },
    digestHour: {
      type: 'number',
      label: 'Hour of the digest, in the time zone of the bb server',
      experimental_schema: z.number().int().min(0).max(23),
      default: 8,
    },
  });

  const host = bb.hosts.experimental_client({ contract: hostContract });

  async function readWatch(key: string): Promise<Watch | null> {
    const stored = await bb.storage.kv.get(key);
    if (stored === undefined) return null;
    const parsed = watchSchema.safeParse(stored);
    if (parsed.success) return parsed.data;
    await bb.storage.kv.delete(key);
    bb.log.warn(
      `Deleted the watch record ${key}, because this version of the plugin cannot read it. The watch starts again when its thread becomes idle.`,
    );
    return null;
  }

  async function target(threadId: string): Promise<Target> {
    const thread = await bb.sdk.threads.get({ threadId }).catch((cause: unknown) => {
      if (isNotFound(cause)) return null;
      throw cause;
    });
    if (thread === null || thread.deletedAt !== null) return { gone: true, reason: `Thread ${threadId} does not exist.` };
    if (thread.archivedAt !== null) return { gone: true, reason: `Thread ${threadId} is archived.` };
    if (thread.environmentId === null) {
      return { gone: true, reason: 'This thread has no environment, so it has no pull request.' };
    }
    const environment = await bb.sdk.environments.get({ environmentId: thread.environmentId });
    const rows = await bb.sdk.plugins.callRpc({
      pluginId: PR_STATUS_PLUGIN,
      method: 'pullRequests',
      input: { keys: [environment.id] },
      outputSchema: pullRequestsSchema,
    });
    const found = rows[environment.id];
    const base = { gone: false, projectId: thread.projectId, hostId: environment.hostId } as const;
    if (found?.outcome === 'available' && found.pullRequest) {
      const open = found.pullRequest.state === 'open' || found.pullRequest.state === 'draft';
      return { ...base, branchPullRequestUrl: open ? found.pullRequest.url : null };
    }
    if (found?.outcome === 'absent') return { ...base, branchPullRequestUrl: null };
    throw new Error(`bb could not read the pull request of thread ${threadId}: ${found?.message ?? 'no answer'}`);
  }

  const deps: WatchDeps = {
    store: {
      get: url => readWatch(KEY_PREFIX + url),
      async list() {
        const keys = await bb.storage.kv.list(KEY_PREFIX);
        const watches = await Promise.all(keys.map(readWatch));
        return watches.filter(watch => watch !== null);
      },
      set: watch => bb.storage.kv.set(KEY_PREFIX + watch.url, watch),
      delete: url => bb.storage.kv.delete(KEY_PREFIX + url),
    },
    target,
    github: {
      state: (hostId, { host: gitHost, repository, number }) =>
        host.call('state', { host: gitHost, repository, number }, { hostId, timeoutMs: HOST_CALL_TIMEOUT_MS }),
      snapshot: (hostId, { host: gitHost, repository, number }) =>
        host.call('snapshot', { host: gitHost, repository, number }, { hostId, timeoutMs: HOST_CALL_TIMEOUT_MS }),
      openPullRequests: async (hostId, { host: gitHost, repository }) =>
        (await host.call('openPullRequests', { host: gitHost, repository }, { hostId, timeoutMs: HOST_CALL_TIMEOUT_MS }))
          .pullRequests,
    },
    async copilotPluginDelivers(threadId) {
      const status = await bb.sdk.plugins.callRpc({
        pluginId: COPILOT_PLUGIN,
        method: 'status',
        input: { threadId },
        outputSchema: z.object({ request: z.unknown().nullable() }),
      });
      return status.request !== null;
    },
    async tell(threadId, text) {
      await bb.sdk.threads.send({
        threadId,
        mode: 'queue-if-active',
        input: [{ type: 'text', text, mentions: [] }],
      });
    },
    async notify(digest: Digest) {
      const sent = await bb.sdk.plugins.callRpc({
        pluginId: NOTIFICATIONS_PLUGIN,
        method: 'notifications.send',
        input: { title: digest.title, body: digest.body },
        outputSchema: z.object({ channels: z.array(z.string()) }).loose(),
      });
      return { channels: sent.channels };
    },
    settings: () => settings.get(),
    now: () => Date.now(),
    warn: message => bb.log.warn(message),
  };
  const watcher = createWatcher(deps);

  bb.background.schedule('check', '*/2 * * * *', async () => {
    await watcher.checkAll(null, { rereadItems: false, skipQuietTime: false });
  });
  bb.background.schedule('digest', '0 * * * *', async () => {
    await watcher.digestTick();
  });

  bb.events.on('thread.idle', ({ thread }) => watcher.onIdle(thread.id));
  for (const event of ['thread.archived', 'thread.deleted'] as const) {
    bb.events.on(event, ({ thread }) =>
      watcher.stop(thread.id, null).then(
        () => undefined,
        (cause: unknown) => bb.log.warn(`Could not stop the watch of ${thread.id}: ${String(cause)}`),
      ),
    );
  }

  function threadOf(positional: string | undefined, contextThreadId: string | undefined): string {
    const threadId = positional ?? contextThreadId;
    if (threadId === undefined) {
      throw new PluginCliError('This command needs a thread.', {
        code: 'missing_thread',
        hint: 'Add the thread ID: bb pr-watch <command> <thread-id>.',
      });
    }
    return threadId;
  }

  async function guarded<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (cause) {
      if (cause instanceof WatchRefused) throw new PluginCliError(cause.message, { code: 'watch_refused' });
      throw cause;
    }
  }

  const threadPositional = {
    name: 'thread',
    description: 'Thread ID. The default is the thread that runs the command.',
  } as const;
  const json = { type: 'boolean', description: 'Emit machine-readable JSON' } as const;
  const pr = { type: 'string', description: 'URL of one pull request' } as const;

  bb.cli.register(
    defineCli({
      name: 'pr-watch',
      summary: 'Watch the pull requests of a thread for review comments and a conflict with the base',
      commands: {
        start: cliCommand({
          summary: 'Watch the pull request on the branch of a thread and the other layers of its stack',
          positionals: [threadPositional],
          options: {
            pr: { ...pr, description: 'Watch only this pull request, also when it is on another branch' },
            backlog: { type: 'boolean', description: 'Also send the review threads that are open now, as the first batch' },
            json,
          },
          async run(input, ctx) {
            const threadId = threadOf(input.positionals.thread, ctx.threadId);
            const watches = await guarded(() => watcher.start(threadId, input.options.pr ?? null, input.options.backlog === true));
            if (input.options.json) return { exitCode: 0, stdout: JSON.stringify(watches) };
            return { exitCode: 0, stdout: watches.map(describe).join('\n') };
          },
        }),
        stop: cliCommand({
          summary: 'Stop the watch of a thread',
          positionals: [threadPositional],
          options: { pr: { ...pr, description: 'Stop only the watch of this pull request' } },
          async run(input, ctx) {
            const threadId = threadOf(input.positionals.thread, ctx.threadId);
            const stopped = await watcher.stop(threadId, input.options.pr ?? null);
            return stopped > 0
              ? { exitCode: 0, stdout: `Stopped ${stopped} of the watches of ${threadId}.` }
              : { exitCode: 1, stderr: `Thread ${threadId} watches no pull request. Run \`bb pr-watch status\` to list the watches.` };
          },
        }),
        status: cliCommand({
          summary: 'List the watched pull requests and their state at the last check',
          options: { json },
          async run(input) {
            const watches = await deps.store.list();
            if (input.options.json) return { exitCode: 0, stdout: JSON.stringify(watches) };
            return { exitCode: 0, stdout: watches.length === 0 ? 'No thread watches a pull request.' : watches.map(describe).join('\n') };
          },
        }),
        batch: cliCommand({
          summary: 'List the open review items of the pull requests of a thread',
          positionals: [threadPositional],
          options: { json },
          async run(input, ctx) {
            const threadId = threadOf(input.positionals.thread, ctx.threadId);
            const rows = await watcher.batch(threadId);
            if (input.options.json) return { exitCode: 0, stdout: JSON.stringify(rows) };
            if (rows.length === 0) {
              return { exitCode: 1, stderr: `Thread ${threadId} watches no pull request. Run \`bb pr-watch start\` first.` };
            }
            const lines = rows.flatMap(row => [
              `PR #${row.number}: ${row.items.length} open  ${row.url}`,
              ...row.items.map(item => {
                const text = item.text.replace(/\s+/g, ' ').slice(0, 160);
                const thread = item.kind === 'thread' ? `  thread ${item.nodeId}` : '';
                return `- ${item.kind} from ${item.author}: ${text}\n  ${item.url}${thread}`;
              }),
            ]);
            return { exitCode: 0, stdout: lines.join('\n') };
          },
        }),
        check: cliCommand({
          summary: 'Check the watched pull requests now. The schedule runs the same check each two minutes.',
          positionals: [threadPositional],
          options: {
            all: { type: 'boolean', description: 'Check the pull requests of each thread' },
            now: { type: 'boolean', description: 'Do not wait for the quiet time' },
          },
          async run(input, ctx) {
            const threadId = input.options.all ? null : threadOf(input.positionals.thread, ctx.threadId);
            const results = await watcher.checkAll(threadId, { rereadItems: true, skipQuietTime: input.options.now === true });
            if (results.length === 0) return { exitCode: 0, stdout: 'No pull request to check.' };
            return { exitCode: 0, stdout: results.map(({ watch, outcome }) => describeOutcome(watch, outcome)).join('\n') };
          },
        }),
        digest: cliCommand({
          summary: 'Print the digest of the watched pull requests',
          options: { send: { type: 'boolean', description: 'Also send the digest as a notification' } },
          async run(input) {
            const digest = await watcher.digest();
            const text = `${digest.title}\n\n${digest.text}`;
            if (!input.options.send) return { exitCode: 0, stdout: text };
            const { channels } = await deps.notify(digest);
            const sent =
              channels.length === 0
                ? 'No channel got the notification. Turn on a notification channel in the bb settings.'
                : `Sent the notification to: ${channels.join(', ')}.`;
            return { exitCode: 0, stdout: `${text}\n\n${sent}` };
          },
        }),
      },
    }),
  );
}
