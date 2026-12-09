import { PluginCliError, cliCommand, defineCli, type BbPluginApi } from '@get-bb/plugin-sdk';
import { z } from 'zod';
import {
  CHANGED_CHANNEL,
  hostContract,
  requestRowSchema,
  requestSchema,
  rpcContract,
  type RequestRow,
  type ReviewRequest,
} from './contract';
import { createLoop, LoopError, type LoopDeps, type Target } from './loop';

const KEY_PREFIX = 'request:';
const PR_STATUS_PLUGIN = 'bb--github-pr-status';
const AUTOMATIONS_PLUGIN = 'automations';
const THREAD_ID = /^[A-Za-z0-9_-]+$/;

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

const cliResultSchema = z.object({ exitCode: z.number(), stdout: z.string().optional(), stderr: z.string().optional() });
const createdSchema = z.object({ id: z.string().min(1) });

function isNotFound(cause: unknown): boolean {
  return (cause as { status?: unknown } | null)?.status === 404;
}

function row(request: ReviewRequest): RequestRow {
  return requestRowSchema.parse(request);
}

function describe(request: RequestRow): string {
  const state = request.phase === 'waiting' ? 'waits for Copilot' : 'got the review';
  return `${request.threadId}  #${request.number}  round ${request.round} of ${request.rounds}  ${state}  ${request.url}`;
}

export default async function copilotReviewsPlugin(bb: BbPluginApi) {
  const settings = bb.settings.define({
    rounds: {
      type: 'number',
      label: 'Review rounds',
      experimental_schema: z.number().int().min(1).max(5),
      default: 2,
    },
    recall: {
      type: 'boolean',
      label: 'Run /recall in the thread after the last round',
      default: true,
    },
    waitHours: {
      type: 'number',
      label: 'Hours to wait for a Copilot review',
      experimental_schema: z.number().min(0.1).max(72),
      default: 3,
    },
  });

  const host = bb.hosts.experimental_client({ contract: hostContract });

  // `bb automation` is the public interface of the automations plugin, and
  // the plugin has no RPC, so this sends the same request that the bb CLI sends.
  async function automation(argv: string[]): Promise<string> {
    const response = await fetch(`${bb.server.loopbackBaseUrl}/api/v1/plugins/${AUTOMATIONS_PLUGIN}/cli`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ argv, cwd: '/' }),
    });
    const result = cliResultSchema.safeParse(await response.json().catch(() => null));
    if (!result.success) throw new Error(`\`bb automation ${argv[0]}\` gave no result (HTTP ${response.status}).`);
    if (result.data.exitCode !== 0) {
      const detail = result.data.stderr?.trim() || `exit code ${result.data.exitCode}`;
      throw new Error(`\`bb automation ${argv[0]}\` failed: ${detail}`);
    }
    return result.data.stdout ?? '';
  }

  async function target(threadId: string): Promise<Target> {
    const thread = await bb.sdk.threads.get({ threadId }).catch((cause: unknown) => {
      if (isNotFound(cause)) return null;
      throw cause;
    });
    if (thread === null || thread.deletedAt !== null) return { ok: false, reason: `Thread ${threadId} does not exist.` };
    if (thread.archivedAt !== null) return { ok: false, reason: `Thread ${threadId} is archived.` };
    if (thread.environmentId === null) {
      return { ok: false, reason: 'This thread has no environment, so it has no pull request.' };
    }
    const environment = await bb.sdk.environments.get({ environmentId: thread.environmentId });
    const rows = await bb.sdk.plugins.callRpc({
      pluginId: PR_STATUS_PLUGIN,
      method: 'pullRequests',
      input: { keys: [environment.id] },
      outputSchema: pullRequestsSchema,
    });
    const found = rows[environment.id];
    if (found?.outcome === 'available' && found.pullRequest) {
      return {
        ok: true,
        projectId: thread.projectId,
        hostId: environment.hostId,
        url: found.pullRequest.url,
        state: found.pullRequest.state,
      };
    }
    if (found?.outcome === 'absent') {
      return { ok: false, reason: 'The branch of this thread has no pull request. Open a pull request first.' };
    }
    throw new LoopError(`bb could not read the pull request of this thread: ${found?.message ?? 'no answer'}`);
  }

  const deps: LoopDeps = {
    store: {
      async get(threadId) {
        const parsed = requestSchema.safeParse(await bb.storage.kv.get(KEY_PREFIX + threadId));
        return parsed.success ? parsed.data : null;
      },
      set: request => bb.storage.kv.set(KEY_PREFIX + request.threadId, request),
      delete: threadId => bb.storage.kv.delete(KEY_PREFIX + threadId),
    },
    target,
    github: {
      listReviews: async (hostId, pullRequest) => (await host.call('listReviews', pick(pullRequest), { hostId })).reviews,
      requestReview: async (hostId, pullRequest) => {
        await host.call('requestReview', pick(pullRequest), { hostId });
      },
    },
    automations: {
      async create({ projectId, name, threadId }) {
        if (!THREAD_ID.test(threadId)) throw new Error(`"${threadId}" is not a thread ID.`);
        const script = `exec "\${BB_CLI:-bb}" copilot-reviews check ${threadId} --automation "$BB_AUTOMATION_ID" --project "$BB_PROJECT_ID"\n`;
        const stdout = await automation([
          'create',
          '--project',
          projectId,
          '--name',
          name,
          '--cron',
          '* * * * *',
          '--timezone',
          'UTC',
          '--script',
          script,
          '--interpreter',
          'sh',
          '--working-directory',
          'automation-storage',
          '--json',
        ]);
        return createdSchema.parse(JSON.parse(stdout)).id;
      },
      async delete({ projectId, automationId }) {
        await automation(['delete', automationId, '--project', projectId, '--yes', '--json']);
      },
    },
    async tell(threadId, text) {
      await bb.sdk.threads.send({
        threadId,
        mode: 'queue-if-active',
        input: [{ type: 'text', text, mentions: [] }],
      });
    },
    settings: () => settings.get(),
    now: () => Date.now(),
    changed: () => bb.realtime.publish(CHANGED_CHANNEL, null),
    warn: message => bb.log.warn(message),
  };
  const loop = createLoop(deps);

  async function readAll(): Promise<ReviewRequest[]> {
    const keys = await bb.storage.kv.list(KEY_PREFIX);
    const rows = await Promise.all(keys.map(key => bb.storage.kv.get(key)));
    return rows.flatMap(value => {
      const parsed = requestSchema.safeParse(value);
      return parsed.success ? [parsed.data] : [];
    });
  }

  bb.rpc.register(rpcContract, {
    status: async ({ threadId }) => {
      const request = await deps.store.get(threadId);
      return { request: request === null ? null : row(request) };
    },
    // The card button is the user, so it can start a new loop after the last round.
    request: async ({ threadId }) => {
      const outcome = await loop.request(threadId, { restart: true });
      return { request: row(outcome.request), started: outcome.kind === 'started' };
    },
    cancel: async ({ threadId }) => ({ canceled: await loop.cancel(threadId) }),
  });

  for (const event of ['thread.archived', 'thread.deleted'] as const) {
    bb.events.on(event, ({ thread }) =>
      loop.cancel(thread.id).then(
        () => undefined,
        (cause: unknown) => bb.log.warn(`Could not cancel the request of ${thread.id}: ${String(cause)}`),
      ),
    );
  }

  function threadOf(positional: string | undefined, contextThreadId: string | undefined): string {
    const threadId = positional ?? contextThreadId;
    if (threadId === undefined) {
      throw new PluginCliError('This command needs a thread.', {
        code: 'missing_thread',
        hint: 'Add the thread ID: bb copilot-reviews <command> <thread-id>.',
      });
    }
    return threadId;
  }

  async function guarded<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (cause) {
      if (cause instanceof LoopError) throw new PluginCliError(cause.message, { code: 'request_refused' });
      throw cause;
    }
  }

  const threadPositional = {
    name: 'thread',
    description: 'Thread ID. The default is the thread that runs the command.',
  } as const;
  const json = { type: 'boolean', description: 'Emit machine-readable JSON' } as const;

  bb.cli.register(
    defineCli({
      name: 'copilot-reviews',
      summary: 'Ask GitHub Copilot to review the pull request of a thread, and track the review loop',
      commands: {
        request: cliCommand({
          summary: 'Ask Copilot for the next review round of the pull request of a thread',
          positionals: [threadPositional],
          options: {
            restart: { type: 'boolean', description: 'Start a new loop at round 1 after the last round' },
            json,
          },
          async run(input, ctx) {
            const threadId = threadOf(input.positionals.thread, ctx.threadId);
            const outcome = await guarded(() => loop.request(threadId, { restart: input.options.restart }));
            const request = row(outcome.request);
            if (outcome.kind === 'complete') {
              throw new PluginCliError(
                `The review loop of pull request #${request.number} is complete: round ${request.round} of ${request.rounds} is done.`,
                { code: 'loop_complete', hint: 'Do not ask for another review. Tell the user that the loop is done.' },
              );
            }
            if (input.options.json) return { exitCode: 0, stdout: JSON.stringify({ ...request, started: outcome.kind === 'started' }) };
            const text =
              outcome.kind === 'started'
                ? `Asked Copilot for review round ${request.round} of ${request.rounds} of pull request #${request.number}. This thread gets the review when Copilot answers.`
                : `Copilot already has the request for review round ${request.round} of ${request.rounds} of pull request #${request.number}.`;
            return { exitCode: 0, stdout: text };
          },
        }),
        status: cliCommand({
          summary: 'List the review loops and their rounds',
          options: { json },
          async run(input) {
            const rows = (await readAll()).map(row);
            if (input.options.json) return { exitCode: 0, stdout: JSON.stringify(rows) };
            return { exitCode: 0, stdout: rows.length === 0 ? 'No thread has a review loop.' : rows.map(describe).join('\n') };
          },
        }),
        cancel: cliCommand({
          summary: 'Stop the review loop of a thread and delete its automation',
          positionals: [threadPositional],
          async run(input, ctx) {
            const threadId = threadOf(input.positionals.thread, ctx.threadId);
            const canceled = await loop.cancel(threadId);
            return canceled
              ? { exitCode: 0, stdout: `Stopped the review loop of ${threadId}.` }
              : { exitCode: 1, stderr: `Thread ${threadId} has no review loop.` };
          },
        }),
        check: cliCommand({
          summary: 'Look for the Copilot review that a thread waits for. The automation of a request runs this command.',
          positionals: [{ name: 'thread', description: 'Thread ID', required: true }],
          options: {
            automation: { type: 'string', description: 'ID of the automation that runs the check' },
            project: { type: 'string', description: 'Project of that automation' },
          },
          constraints: [{ kind: 'requires', option: 'automation', needs: ['project'] }],
          async run(input) {
            const { automation: automationId, project: projectId } = input.options;
            const caller = automationId !== undefined && projectId !== undefined ? { automationId, projectId } : null;
            const outcome = await loop.check(input.positionals.thread, caller);
            // An empty output makes the automation record a silent run.
            if (outcome.kind === 'silent') return { exitCode: 0 };
            if (outcome.kind === 'stopped') return { exitCode: 0, stdout: outcome.reason };
            const { request } = outcome;
            return {
              exitCode: 0,
              stdout: `Copilot reviewed pull request #${request.number} (round ${request.round} of ${request.rounds}). Thread ${request.threadId} got the review ${outcome.review.url}.`,
            };
          },
        }),
      },
    }),
  );
}

function pick({ host, repository, number }: { host: string; repository: string; number: number }) {
  return { host, repository, number };
}
