import type { BbPluginApi } from '@get-bb/plugin-sdk';
import { z } from 'zod';
import { rpcContract } from './contract';
import { CHANGED_CHANNEL, formatUntil, parseUntil } from './logic';

const KEY_PREFIX = 'snooze:';
const TICK_MS = 15_000;

const snoozeSchema = z.object({
  threadId: z.string(),
  until: z.number(),
  snoozedAt: z.number(),
  visibility: z.enum(['visible', 'hidden']),
});
type Snooze = z.infer<typeof snoozeSchema>;

export default async function snoozerPlugin(bb: BbPluginApi) {
  async function readAll(): Promise<Snooze[]> {
    const keys = await bb.storage.kv.list(KEY_PREFIX);
    const rows = await Promise.all(keys.map(key => bb.storage.kv.get(key)));
    return rows.flatMap(row => {
      const parsed = snoozeSchema.safeParse(row);
      return parsed.success ? [parsed.data] : [];
    });
  }

  function changed() {
    bb.realtime.publish(CHANGED_CHANNEL, null);
  }

  async function snooze(threadId: string, until: number): Promise<Snooze> {
    if (until <= Date.now()) throw new Error('The wake time must be in the future.');
    const existing = snoozeSchema.safeParse(await bb.storage.kv.get(KEY_PREFIX + threadId));
    const thread = await bb.sdk.threads.get({ threadId });
    if (thread.archivedAt !== null) throw new Error('You cannot snooze an archived thread.');
    // A second snooze sees the thread hidden by the first one, so it keeps the
    // visibility that the first snooze recorded.
    const visibility = existing.success ? existing.data.visibility : thread.visibility;
    const record: Snooze = { threadId, until, snoozedAt: Date.now(), visibility };
    await bb.storage.kv.set(KEY_PREFIX + threadId, record);
    if (thread.visibility !== 'hidden') await bb.sdk.threads.update({ threadId, visibility: 'hidden' });
    changed();
    return record;
  }

  async function wake(threadId: string, { markUnread }: { markUnread: boolean }): Promise<boolean> {
    const parsed = snoozeSchema.safeParse(await bb.storage.kv.get(KEY_PREFIX + threadId));
    if (!parsed.success) return false;
    // Only a deleted thread may drop the record. Any other failure must throw,
    // so that the next sweep tries again and the thread does not stay hidden.
    const thread = await bb.sdk.threads.get({ threadId }).catch((cause: unknown) => {
      if ((cause as { status?: unknown } | null)?.status === 404) return null;
      throw cause;
    });
    if (thread !== null && thread.deletedAt === null) {
      if (parsed.data.visibility === 'visible') await bb.sdk.threads.update({ threadId, visibility: 'visible' });
      if (markUnread && thread.archivedAt === null) await bb.sdk.threads.markUnread({ threadId });
    }
    await bb.storage.kv.delete(KEY_PREFIX + threadId);
    changed();
    return true;
  }

  async function wakeDue() {
    const now = Date.now();
    for (const record of await readAll()) {
      if (record.until > now) continue;
      await wake(record.threadId, { markUnread: true }).catch((cause: unknown) => {
        bb.log.warn(`Could not wake thread ${record.threadId}: ${String(cause)}`);
      });
    }
  }

  bb.rpc.register(rpcContract, {
    list: async () => ({
      snoozes: (await readAll()).map(({ threadId, until }) => ({ threadId, until })),
    }),
    snooze: async ({ threadId, until }) => {
      const { until: stored } = await snooze(threadId, until);
      return { threadId, until: stored };
    },
    wake: async ({ threadId }) => ({ woke: await wake(threadId, { markUnread: false }) }),
  });

  bb.background.service('wake-due', {
    async start(signal) {
      while (!signal.aborted) {
        await wakeDue().catch((cause: unknown) => bb.log.warn(`Wake sweep failed: ${String(cause)}`));
        await new Promise<void>(resolve => {
          const timer = setTimeout(resolve, TICK_MS);
          signal.addEventListener('abort', () => {
            clearTimeout(timer);
            resolve();
          }, { once: true });
        });
      }
    },
  });

  const usage = [
    'Usage:',
    '  bb snoozer list [--json]',
    '  bb snoozer snooze <thread-id> <when>   when: 45m, 2h, 1d, 1w, tomorrow, in-3-days, next-week, or an ISO date',
    '  bb snoozer wake <thread-id>',
  ].join('\n');

  bb.cli.register({
    name: 'snoozer',
    summary: 'Snooze bb threads until a time, and list or wake snoozed threads',
    commands: [
      { name: 'list', summary: 'List snoozed threads and their wake times', usage: 'bb snoozer list [--json]' },
      { name: 'snooze', summary: 'Hide a thread until a time', usage: 'bb snoozer snooze <thread-id> <when>' },
      { name: 'wake', summary: 'Show a snoozed thread again now', usage: 'bb snoozer wake <thread-id>' },
    ],
    async run(argv) {
      const json = argv.includes('--json');
      const [command, ...rest] = argv.filter(arg => arg !== '--json');
      const now = Date.now();
      if (command === 'list' && rest.length === 0) {
        const records = (await readAll()).sort((a, b) => a.until - b.until);
        if (json) return { exitCode: 0, stdout: JSON.stringify(records) };
        if (records.length === 0) return { exitCode: 0, stdout: 'No thread is snoozed.' };
        const titles = await bb.sdk.threads
          .list({ threadIds: records.map(record => record.threadId), includeHidden: true })
          .then(threads => new Map(threads.map(thread => [thread.id, thread.title ?? ''])))
          .catch(() => new Map<string, string>());
        const lines = records.map(
          record => `${record.threadId}  until ${formatUntil(record.until, now)}  ${titles.get(record.threadId) ?? ''}`,
        );
        return { exitCode: 0, stdout: lines.join('\n') };
      }
      if (command === 'snooze' && rest.length === 2) {
        const until = parseUntil(rest[1]!, now);
        if (until === null) return { exitCode: 1, stderr: `"${rest[1]}" is not a future time.\n${usage}` };
        const record = await snooze(rest[0]!, until);
        return { exitCode: 0, stdout: `Snoozed ${record.threadId} until ${new Date(record.until).toISOString()}.` };
      }
      if (command === 'wake' && rest.length === 1) {
        const woke = await wake(rest[0]!, { markUnread: false });
        return woke
          ? { exitCode: 0, stdout: `Woke ${rest[0]}.` }
          : { exitCode: 1, stderr: `Thread ${rest[0]} is not snoozed.` };
      }
      const help = command === undefined || command === 'help';
      return help ? { exitCode: 0, stdout: usage } : { exitCode: 1, stderr: usage };
    },
  });
}
