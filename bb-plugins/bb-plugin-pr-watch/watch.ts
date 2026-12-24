import type { Item, PullRequestState, Snapshot, StackEntry, Watch } from './contract';
import {
  batchItems,
  buildDigest,
  canonicalUrl,
  conflictMessage,
  decide,
  freshItems,
  hasPersonReview,
  isFromAgent,
  newestTime,
  otherLayers,
  outranks,
  parsePullRequestUrl,
  reviewMessage,
  unansweredThreads,
  type Digest,
  type PullRequestRef,
} from './logic';

export interface WatchSettings {
  auto: boolean;
  quietMinutes: number;
  digest: boolean;
  digestHour: number;
}

export type Target =
  | { gone: false; projectId: string; hostId: string; branchPullRequestUrl: string | null }
  | { gone: true; reason: string };

export interface WatchDeps {
  store: {
    get(url: string): Promise<Watch | null>;
    list(): Promise<Watch[]>;
    set(watch: Watch): Promise<void>;
    delete(url: string): Promise<void>;
  };
  target(threadId: string): Promise<Target>;
  github: {
    state(hostId: string, pullRequest: PullRequestRef): Promise<PullRequestState>;
    snapshot(hostId: string, pullRequest: PullRequestRef): Promise<Snapshot>;
    openPullRequests(hostId: string, repository: Pick<PullRequestRef, 'host' | 'repository'>): Promise<StackEntry[]>;
  };
  copilotPluginDelivers(threadId: string): Promise<boolean>;
  tell(threadId: string, text: string): Promise<void>;
  notify(digest: Digest): Promise<{ channels: string[] }>;
  settings(): Promise<WatchSettings>;
  now(): number;
  warn(message: string): void;
}

export class WatchRefused extends Error {}

export type CheckOutcome =
  | { kind: 'silent' }
  | { kind: 'waiting'; items: number }
  | { kind: 'delivered'; items: number; conflict: boolean }
  | { kind: 'stopped'; reason: string };

export interface CheckOptions {
  rereadItems: boolean;
  skipQuietTime: boolean;
}

const STACK_READ_INTERVAL_MS = 10 * 60_000;

export interface BatchRow {
  number: number;
  url: string;
  items: Item[];
}

export function createWatcher(deps: WatchDeps) {
  const tails = new Map<string, Promise<unknown>>();
  const failing = new Set<string>();
  const stackReadAt = new Map<string, number>();

  function serialize<T>(url: string, work: () => Promise<T>): Promise<T> {
    const run = (tails.get(url) ?? Promise.resolve()).then(work, work);
    const tail = run.catch(() => {});
    tails.set(url, tail);
    void tail.then(() => {
      if (tails.get(url) === tail) tails.delete(url);
    });
    return run;
  }

  function withState(watch: Watch, state: PullRequestState): Watch {
    const conflict = state.mergeable === 'UNKNOWN' ? watch.conflict : state.mergeable === 'CONFLICTING';
    const untoldSince = watch.conflict ? watch.conflictSince : new Date(deps.now()).toISOString();
    return {
      ...watch,
      title: state.title,
      draft: state.draft,
      base: state.base,
      approved: state.approved,
      conflict,
      conflictSince: conflict ? untoldSince : null,
    };
  }

  async function quietTimeMs(options: CheckOptions): Promise<number> {
    return options.skipQuietTime ? 0 : (await deps.settings()).quietMinutes * 60_000;
  }

  function withItems(watch: Watch, snapshot: Snapshot): Watch {
    const unanswered = unansweredThreads(snapshot.items, snapshot.author);
    const fromAgents = unanswered.filter(isFromAgent).length;
    return {
      ...watch,
      personReviewed: hasPersonReview(snapshot.items, snapshot.author),
      openFromAgents: fromAgents,
      openFromPersons: unanswered.length - fromAgents,
    };
  }

  function markItemsRead(watch: Watch, snapshot: Snapshot): Watch {
    return {
      ...watch,
      backlogPending: false,
      since: newestTime(snapshot.items, watch.since),
      seenUpdatedAt: snapshot.updatedAt,
    };
  }

  async function claim(
    threadId: string,
    target: Extract<Target, { gone: false }>,
    pullRequest: PullRequestRef,
    origin: Watch['origin'],
    backlog: boolean,
  ): Promise<Watch> {
    const url = canonicalUrl(pullRequest);
    const current = await deps.store.get(url);
    if (current !== null && current.threadId === threadId) {
      const raised: Watch = {
        ...current,
        origin: outranks(origin, current.origin) ? origin : current.origin,
        ...(backlog ? { backlogPending: true, seenUpdatedAt: null } : {}),
      };
      if (JSON.stringify(raised) !== JSON.stringify(current)) await deps.store.set(raised);
      return raised;
    }
    if (current !== null && !outranks(origin, current.origin)) {
      throw new WatchRefused(`Thread ${current.threadId} already watches pull request #${pullRequest.number}.`);
    }
    const snapshot = await deps.github.snapshot(target.hostId, pullRequest);
    if (snapshot.state !== 'OPEN') throw new WatchRefused(`Pull request #${pullRequest.number} is not open.`);
    if (snapshot.author !== snapshot.viewer) {
      throw new WatchRefused(`Pull request #${pullRequest.number} is from ${snapshot.author}, not from you.`);
    }
    const since = newestTime(snapshot.items, new Date(0).toISOString());
    const started: Watch = {
      threadId,
      projectId: target.projectId,
      hostId: target.hostId,
      ...pullRequest,
      url,
      origin,
      title: snapshot.title,
      draft: snapshot.draft,
      base: snapshot.base,
      conflict: false,
      conflictSince: null,
      approved: snapshot.approved,
      personReviewed: false,
      since,
      batchFrom: since,
      backlogPending: backlog,
      seenUpdatedAt: backlog ? null : snapshot.updatedAt,
      openFromAgents: 0,
      openFromPersons: 0,
    };
    const watch = { ...withItems(withState(started, snapshot), snapshot), conflictSince: null };
    await deps.store.set(watch);
    return watch;
  }

  async function start(threadId: string, givenUrl: string | null, backlog = false): Promise<Watch[]> {
    const target = await deps.target(threadId);
    if (target.gone) throw new WatchRefused(target.reason);
    const url = givenUrl ?? target.branchPullRequestUrl;
    if (url === null) throw new WatchRefused('The branch of this thread has no open pull request.');
    const pullRequest = parsePullRequestUrl(url);
    if (pullRequest === null) throw new WatchRefused(`"${url}" is not the URL of a GitHub pull request.`);
    const claimOne = (ref: PullRequestRef, origin: Watch['origin']) =>
      serialize(canonicalUrl(ref), () => claim(threadId, target, ref, origin, backlog));
    const first = await claimOne(pullRequest, givenUrl === null ? 'branch' : 'manual');
    if (givenUrl !== null) return [first];

    const readAt = stackReadAt.get(threadId);
    if (!backlog && readAt !== undefined && deps.now() - readAt < STACK_READ_INTERVAL_MS) return [first];
    stackReadAt.set(threadId, deps.now());
    const layers = otherLayers(await deps.github.openPullRequests(target.hostId, pullRequest), pullRequest.number);
    const watches = [first];
    for (const layer of layers) {
      const watch = await claimOne({ ...pullRequest, number: layer.number }, 'stack').catch((cause: unknown) => {
        if (cause instanceof WatchRefused) return null;
        throw cause;
      });
      if (watch !== null) watches.push(watch);
    }
    return watches;
  }

  async function sendBatch(
    watch: Watch,
    next: Watch,
    snapshot: Snapshot,
    options: CheckOptions,
  ): Promise<{ next: Watch; outcome: CheckOutcome }> {
    const skipCopilot = await deps.copilotPluginDelivers(watch.threadId).catch(() => false);
    const fresh = freshItems(snapshot.items, snapshot.author, watch.since, {
      skipCopilot,
      includeOlderThreads: watch.backlogPending,
    });
    const decision = decide(fresh, deps.now(), await quietTimeMs(options));
    if (decision === 'wait') return { next, outcome: { kind: 'waiting', items: fresh.length } };
    if (decision === 'none') return { next: markItemsRead(next, snapshot), outcome: { kind: 'silent' } };
    const open = batchItems(snapshot.items, snapshot.author, watch.since).length;
    await deps.tell(watch.threadId, reviewMessage(next, fresh, open, next.personReviewed));
    return {
      next: markItemsRead({ ...next, batchFrom: watch.since }, snapshot),
      outcome: { kind: 'delivered', items: fresh.length, conflict: false },
    };
  }

  async function check(url: string, options: CheckOptions): Promise<CheckOutcome> {
    const watch = await deps.store.get(url);
    if (watch === null) return { kind: 'stopped', reason: 'No thread watches this pull request.' };
    const target = await deps.target(watch.threadId);
    if (target.gone) {
      await deps.store.delete(url);
      return { kind: 'stopped', reason: target.reason };
    }
    const state = await deps.github.state(watch.hostId, watch);
    const itemsChanged = options.rereadItems || state.updatedAt !== watch.seenUpdatedAt;
    const snapshot = itemsChanged ? await deps.github.snapshot(watch.hostId, watch) : null;
    const current = snapshot ?? state;
    if (current.state !== 'OPEN') {
      await deps.store.delete(url);
      return { kind: 'stopped', reason: `Pull request #${watch.number} is ${current.state.toLowerCase()}.` };
    }

    let next = withState(watch, current);
    if (snapshot !== null) next = withItems(next, snapshot);
    const conflictIsDue =
      next.conflictSince !== null && deps.now() - Date.parse(next.conflictSince) >= (await quietTimeMs(options));
    if (conflictIsDue) {
      await deps.tell(watch.threadId, conflictMessage(next, next.personReviewed));
      next = { ...next, conflictSince: null };
    }

    let outcome: CheckOutcome = { kind: 'silent' };
    if (snapshot !== null) ({ next, outcome } = await sendBatch(watch, next, snapshot, options));
    if (conflictIsDue) {
      outcome = { kind: 'delivered', items: outcome.kind === 'delivered' ? outcome.items : 0, conflict: true };
    }
    if (JSON.stringify(next) !== JSON.stringify(watch)) await deps.store.set(next);
    return outcome;
  }

  async function checkOne(watch: Watch, options: CheckOptions): Promise<CheckOutcome | null> {
    try {
      const outcome = await serialize(watch.url, () => check(watch.url, options));
      failing.delete(watch.url);
      return outcome;
    } catch (cause) {
      if (!failing.has(watch.url)) {
        deps.warn(`Could not check pull request ${watch.url} of thread ${watch.threadId}: ${String(cause)}`);
      }
      failing.add(watch.url);
      return null;
    }
  }

  async function checkAll(threadId: string | null, options: CheckOptions) {
    const watches = (await deps.store.list()).filter(watch => threadId === null || watch.threadId === threadId);
    const outcomes = await Promise.all(watches.map(watch => checkOne(watch, options)));
    return watches.map((watch, index) => ({ watch, outcome: outcomes[index] ?? null }));
  }

  async function stop(threadId: string, url: string | null): Promise<number> {
    const pullRequest = url === null ? null : parsePullRequestUrl(url);
    const wanted = pullRequest === null ? null : canonicalUrl(pullRequest);
    const watches = (await deps.store.list()).filter(
      watch => watch.threadId === threadId && (wanted === null || watch.url === wanted),
    );
    await Promise.all(watches.map(watch => serialize(watch.url, () => deps.store.delete(watch.url))));
    stackReadAt.delete(threadId);
    return watches.length;
  }

  async function batch(threadId: string): Promise<BatchRow[]> {
    const watches = (await deps.store.list()).filter(watch => watch.threadId === threadId);
    return Promise.all(
      watches.map(async watch => {
        const snapshot = await deps.github.snapshot(watch.hostId, watch);
        return {
          number: watch.number,
          url: watch.url,
          items: batchItems(snapshot.items, snapshot.author, watch.batchFrom),
        };
      }),
    );
  }

  async function digest(): Promise<Digest> {
    // GitHub does not always change `updatedAt` for a resolved thread, so the digest reads each pull request again.
    await checkAll(null, { rereadItems: true, skipQuietTime: false });
    return buildDigest(await deps.store.list());
  }

  async function digestTick(): Promise<boolean> {
    const settings = await deps.settings();
    const now = new Date(deps.now());
    const weekday = now.getDay() >= 1 && now.getDay() <= 5;
    if (!settings.digest || !weekday || now.getHours() !== settings.digestHour) return false;
    const built = await digest();
    if (!built.needsAttention) return false;
    await deps.notify(built);
    return true;
  }

  async function onIdle(threadId: string): Promise<void> {
    if (!(await deps.settings()).auto) return;
    await start(threadId, null).catch((cause: unknown) => {
      if (!(cause instanceof WatchRefused)) deps.warn(`Could not start the watch of thread ${threadId}: ${String(cause)}`);
    });
  }

  return {
    start,
    stop,
    checkAll,
    batch,
    digest,
    digestTick,
    onIdle,
  };
}

export type Watcher = ReturnType<typeof createWatcher>;
