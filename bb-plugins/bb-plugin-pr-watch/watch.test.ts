import { describe, expect, it } from 'vitest';
import type { Item, PullRequestState, StackEntry, ThreadItem, Watch } from './contract';
import { buildDigest, decide, type Digest } from './logic';
import { WatchRefused, createWatcher, type Target, type WatchDeps, type WatchSettings } from './watch';

const THREAD = 'thr_1';
const URL = 'https://github.com/acme/app/pull/12';
const MINUTE = 60_000;
const START = Date.parse('2026-01-05T10:00:00Z');
const SCHEDULED = { rereadItems: false, skipQuietTime: false };
const AT_ONCE = { rereadItems: false, skipQuietTime: true };

function at(minutes: number): string {
  return new Date(START + minutes * MINUTE).toISOString();
}

function item(minutes: number, overrides: Partial<ThreadItem> = {}): ThreadItem {
  const author = overrides.author ?? 'reviewer';
  return {
    kind: 'thread',
    nodeId: `PRRT_${minutes}`,
    resolved: false,
    author,
    bot: false,
    lastAuthor: author,
    at: at(minutes),
    text: 'ai bug medium: the retry loses the event',
    url: `${URL}#discussion_r${minutes}`,
    ...overrides,
  };
}

function review(minutes: number, state: string, text: string, author = 'alice'): Item {
  return { kind: 'review', state, author, bot: false, at: at(minutes), text, url: `${URL}#pullrequestreview-${minutes}` };
}

const copilot = (minutes: number) => item(minutes, { author: 'copilot-pull-request-reviewer', bot: true, text: 'Check the error.' });
const person = (minutes: number) => item(minutes, { author: 'alice', text: 'Why a new table?' });
const botComment = (minutes: number): Item => ({
  kind: 'comment',
  author: 'linear-code',
  bot: true,
  at: at(minutes),
  text: 'Linked the issue.',
  url: `${URL}#issuecomment-${minutes}`,
});

function setup(settings: Partial<WatchSettings> = {}) {
  const world = {
    now: START,
    target: { gone: false, projectId: 'proj_1', hostId: 'host_1', branchPullRequestUrl: URL } as Target,
    pr: {
      viewer: 'me',
      author: 'me',
      title: 'Add the retry',
      state: 'OPEN',
      draft: true,
      base: 'main',
      mergeable: 'MERGEABLE',
      approved: false,
      updatedAt: 'rev-0',
    } as PullRequestState,
    items: [] as Item[],
    open: [] as StackEntry[],
    copilotLoop: false,
    itemReads: 0,
    settings: { auto: true, quietMinutes: 5, digest: true, digestHour: 8, ...settings },
    watches: new Map<string, Watch>(),
    tells: [] as { threadId: string; text: string }[],
    digests: [] as Digest[],
  };
  let revision = 0;
  const deps: WatchDeps = {
    store: {
      get: async url => world.watches.get(url) ?? null,
      list: async () => [...world.watches.values()],
      set: async watch => void world.watches.set(watch.url, watch),
      delete: async url => void world.watches.delete(url),
    },
    target: async () => world.target,
    github: {
      state: async () => world.pr,
      snapshot: async () => {
        world.itemReads++;
        return { ...world.pr, items: world.items };
      },
      openPullRequests: async () => world.open,
    },
    copilotPluginDelivers: async () => world.copilotLoop,
    tell: async (threadId, text) => void world.tells.push({ threadId, text }),
    notify: async digest => {
      world.digests.push(digest);
      return { channels: ['web'] };
    },
    settings: async () => world.settings,
    now: () => world.now,
    warn: () => {},
  };
  const watcher = createWatcher(deps);
  const post = (...items: Item[]) => {
    world.items = [...world.items, ...items];
    world.pr = { ...world.pr, updatedAt: `rev-${++revision}` };
  };
  const check = async (options = SCHEDULED) => (await watcher.checkAll(null, options)).map(result => result.outcome?.kind);
  return { world, watcher, post, check };
}

describe('review batch', () => {
  it('tells the thread about a batch one time, and again only for a newer comment', async () => {
    const { world, watcher, post, check } = setup();
    post(item(-60));
    await watcher.start(THREAD, null);

    expect(await check()).toEqual(['silent']);
    expect(world.itemReads).toBe(1);

    post(item(1), item(2));
    world.now = START + 10 * MINUTE;
    expect(await check()).toEqual(['delivered']);
    expect(await check()).toEqual(['silent']);
    expect(world.tells).toHaveLength(1);
    expect(world.tells[0]!.text).toContain('2 new items, 3 open items');

    post(item(11, { url: `${URL}#discussion_r1`, lastAuthor: 'me' }));
    world.items = world.items.filter(found => found.at !== at(1));
    expect(await check()).toEqual(['silent']);

    post(item(12));
    world.now = START + 30 * MINUTE;
    expect(await check()).toEqual(['delivered']);
    expect(world.tells[1]!.text).toContain('1 new item, 3 open items');
  });

  it('sends the threads that are open at the start only with the backlog option', async () => {
    const { world, watcher, post, check } = setup();
    post(item(-60), item(-50, { lastAuthor: 'me' }), review(-40, 'COMMENTED', 'Looks fine.'));

    await watcher.start(THREAD, null);
    expect(await check()).toEqual(['silent']);

    await watcher.start(THREAD, null, true);
    expect(await check()).toEqual(['delivered']);
    expect(await check()).toEqual(['silent']);
    expect(world.tells).toHaveLength(1);
    expect(world.tells[0]!.text).toContain('A reviewer agent commented on PR #12: 1 new item, 1 open item.');
    expect(world.tells[0]!.text).toContain('Ask me before a force push.');
  });

  it('keeps a batch through the quiet time when GitHub reports no later change', async () => {
    const { world, watcher, post, check } = setup();
    await watcher.start(THREAD, null);
    post(item(1));
    world.now = START + 2 * MINUTE;

    expect(await check()).toEqual(['waiting']);
    world.now = START + 7 * MINUTE;
    expect(await check()).toEqual(['delivered']);
  });

  it.each([
    { name: 'no item', minutes: [], now: 20, decision: 'none' },
    { name: 'a comment in the quiet time', minutes: [18], now: 20, decision: 'wait' },
    { name: 'a quiet time with no comment', minutes: [10, 14], now: 20, decision: 'deliver' },
    { name: 'a reviewer that does not stop', minutes: [4, 19], now: 20, decision: 'deliver' },
  ])('decides "$decision" for $name', ({ minutes, now, decision }) => {
    expect(decide(minutes.map(minute => item(minute)), START + now * MINUTE, 5 * MINUTE)).toBe(decision);
  });

  it.each([
    {
      name: 'a labeled comment from the account of a person',
      fresh: [item(1)],
      has: ['A reviewer agent commented', 'I approve the commit and the push.'],
      lacks: ['Do not push'],
    },
    {
      name: 'a Copilot review that no loop delivers',
      fresh: [copilot(1), copilot(1)],
      has: ['A reviewer agent commented', '2 new items'],
      lacks: ['Do not push'],
    },
    {
      name: 'a Copilot review that the Copilot loop delivers',
      copilotLoop: true,
      fresh: [copilot(1), item(1)],
      has: ['1 new item, 2 open items'],
      lacks: [],
    },
    {
      name: 'a person',
      fresh: [person(1)],
      has: ['alice reviewed PR #12', 'Do not push.', 'Do not post it.'],
      lacks: ['I approve'],
    },
    {
      name: 'a person and a reviewer agent',
      fresh: [item(1), review(1, 'CHANGES_REQUESTED', '')],
      has: ['alice reviewed PR #12', 'Do not push.'],
      lacks: ['I approve'],
    },
    {
      name: 'a reviewer agent after the review of a person',
      before: [review(-60, 'APPROVED', '')],
      fresh: [item(1)],
      has: ['A reviewer agent commented', 'Ask me before a force push.'],
      lacks: ['I approve the commit and the push.'],
    },
    {
      name: 'a bot that writes a conversation comment',
      fresh: [item(1), botComment(1)],
      has: ['1 new item, 1 open item'],
      lacks: [],
    },
  ])('writes the message for $name', async ({ before = [], fresh, copilotLoop = false, has, lacks }) => {
    const { world, watcher, post, check } = setup();
    world.copilotLoop = copilotLoop;
    post(...before);
    await watcher.start(THREAD, null);
    post(...fresh);

    expect(await check(AT_ONCE)).toEqual(['delivered']);

    expect(world.tells).toHaveLength(1);
    for (const text of has) expect(world.tells[0]!.text).toContain(text);
    for (const text of lacks) expect(world.tells[0]!.text).not.toContain(text);
  });
});

describe('conflict with the base', () => {
  it('tells the thread one time for each conflict', async () => {
    const { world, watcher, check } = setup();
    await watcher.start(THREAD, null);

    world.pr = { ...world.pr, mergeable: 'CONFLICTING' };
    expect(await check(AT_ONCE)).toEqual(['delivered']);
    world.pr = { ...world.pr, mergeable: 'UNKNOWN' };
    expect(await check(AT_ONCE)).toEqual(['silent']);
    world.pr = { ...world.pr, mergeable: 'CONFLICTING' };
    expect(await check(AT_ONCE)).toEqual(['silent']);
    expect(world.tells).toHaveLength(1);
    expect(world.tells[0]!.text).toContain('I approve the rebase and the push');

    world.pr = { ...world.pr, mergeable: 'MERGEABLE' };
    await check(AT_ONCE);
    world.pr = { ...world.pr, mergeable: 'CONFLICTING', draft: false };
    expect(await check(AT_ONCE)).toEqual(['delivered']);
    expect(world.tells[1]!.text).toContain('Ask me before the push, because this PR is not a draft.');
  });

  it('says nothing about a conflict that is older than the watch, or that ends in the quiet time', async () => {
    const { world, watcher, check } = setup();
    world.pr = { ...world.pr, mergeable: 'CONFLICTING' };
    await watcher.start(THREAD, null);
    world.now += 6 * MINUTE;
    expect(await check()).toEqual(['silent']);

    world.pr = { ...world.pr, mergeable: 'MERGEABLE' };
    await check();
    world.pr = { ...world.pr, mergeable: 'CONFLICTING' };
    expect(await check()).toEqual(['silent']);
    world.pr = { ...world.pr, mergeable: 'MERGEABLE' };
    world.now += 6 * MINUTE;
    expect(await check()).toEqual(['silent']);

    world.pr = { ...world.pr, mergeable: 'CONFLICTING' };
    await check();
    world.now += 6 * MINUTE;
    expect(await check()).toEqual(['delivered']);
    expect(world.tells).toHaveLength(1);
  });
});

describe('watch', () => {
  it.each([
    { name: 'the pull request is merged', change: { pr: { state: 'MERGED' } } },
    { name: 'the thread is archived', change: { target: { gone: true, reason: 'Thread thr_1 is archived.' } } },
  ] as const)('stops when $name', async ({ change }) => {
    const { world, watcher, post, check } = setup();
    await watcher.start(THREAD, null);
    post(item(1));
    if ('pr' in change) world.pr = { ...world.pr, ...change.pr };
    else world.target = change.target;

    expect(await check(AT_ONCE)).toEqual(['stopped']);

    expect(world.watches.size).toBe(0);
    expect(world.tells).toEqual([]);
  });

  it('refuses a pull request from another author', async () => {
    const { world, watcher } = setup();
    world.pr = { ...world.pr, author: 'alice' };

    await expect(watcher.start(THREAD, null)).rejects.toThrow(WatchRefused);
    expect(world.watches.size).toBe(0);
  });

  it('watches each layer of the stack, and leaves a layer to the thread on its branch', async () => {
    const { world, watcher } = setup();
    const layer = (number: number, base: string, head: string) => ({ number, url: URL.replace('12', String(number)), base, head });
    world.open = [layer(11, 'main', 'a'), layer(12, 'a', 'b'), layer(13, 'b', 'c'), layer(20, 'main', 'z')];
    const owners = () => Object.fromEntries([...world.watches.values()].map(watch => [watch.number, watch.threadId]));

    await watcher.start(THREAD, null);
    expect(owners()).toEqual({ 11: THREAD, 12: THREAD, 13: THREAD });

    world.target = { gone: false, projectId: 'proj_1', hostId: 'host_1', branchPullRequestUrl: URL.replace('12', '13') };
    await watcher.start('thr_2', null);
    expect(owners()).toEqual({ 11: THREAD, 12: THREAD, 13: 'thr_2' });

    world.target = { gone: false, projectId: 'proj_1', hostId: 'host_1', branchPullRequestUrl: URL };
    world.now += 60 * MINUTE;
    await watcher.start(THREAD, null);
    expect(owners()).toEqual({ 11: THREAD, 12: THREAD, 13: 'thr_2' });
  });
});

describe('digest', () => {
  it('puts each pull request under the party that it waits for', () => {
    const watch = (number: number, overrides: Partial<Watch>) => ({
      repository: 'acme/app',
      number,
      title: 'Title',
      threadId: `thr_${number}`,
      draft: false,
      base: 'main',
      conflict: false,
      approved: false,
      openFromAgents: 0,
      openFromPersons: 0,
      ...overrides,
    });

    const digest = buildDigest([
      watch(1, { openFromPersons: 2, openFromAgents: 4 }),
      watch(2, { approved: true }),
      watch(3, { conflict: true }),
      watch(4, { openFromAgents: 1 }),
      watch(5, { draft: true }),
      watch(6, {}),
    ]);

    expect(digest.title).toBe('Pull requests: 2 need you, 1 wait for a reviewer');
    expect(digest.body).toBe('app#1: 2 comments from a person\napp#2: approved\nWait for a reviewer: app#6');
    expect(digest.text.split('\n').filter(line => !line.startsWith('- '))).toEqual([
      'Need you (2)',
      '',
      'In work (3)',
      '',
      'Wait for a reviewer (1)',
    ]);
  });

  it.each([
    { name: 'a weekday at the hour', date: new Date(2026, 0, 5, 8, 30), sent: 1 },
    { name: 'a weekday at another hour', date: new Date(2026, 0, 5, 9, 0), sent: 0 },
    { name: 'a Saturday at the hour', date: new Date(2026, 0, 10, 8, 0), sent: 0 },
    { name: 'a weekday at the hour with the digest off', date: new Date(2026, 0, 5, 8, 0), digest: false, sent: 0 },
    { name: 'a weekday at the hour with only a draft', date: new Date(2026, 0, 5, 8, 0), draft: true, sent: 0 },
  ])('sends $sent on $name', async ({ date, digest = true, draft = false, sent }) => {
    const { world, watcher } = setup({ digest });
    world.pr = { ...world.pr, draft };
    await watcher.start(THREAD, null);
    world.now = date.getTime();

    await watcher.digestTick();

    expect(world.digests).toHaveLength(sent);
  });
});
