import { describe, expect, it } from 'vitest';
import type { Review, ReviewRequest } from './contract';
import { parsePullRequestUrl } from './logic';
import { createLoop, type LoopDeps, type LoopSettings, type Target } from './loop';

const THREAD = 'thr_1';
const URL = 'https://github.com/acme/app/pull/12';
const HOUR = 60 * 60 * 1000;

function copilot(id: number): Review {
  return { id, login: 'copilot-pull-request-reviewer[bot]', url: `${URL}#pullrequestreview-${id}` };
}

function setup(overrides: Partial<LoopSettings> = {}) {
  const world = {
    now: 1_000_000,
    reviews: [] as Review[],
    target: { ok: true, projectId: 'proj_1', hostId: 'host_1', url: URL, state: 'open' } as Target,
    settings: { rounds: 2, recall: true, waitHours: 3, ...overrides },
    records: new Map<string, ReviewRequest>(),
    automations: new Set<string>(),
    reviewRequests: 0,
    tells: [] as string[],
  };
  let nextAutomation = 1;
  const deps: LoopDeps = {
    store: {
      get: async threadId => world.records.get(threadId) ?? null,
      set: async request => void world.records.set(request.threadId, request),
      delete: async threadId => void world.records.delete(threadId),
    },
    target: async () => world.target,
    github: {
      listReviews: async () => world.reviews,
      requestReview: async () => void world.reviewRequests++,
    },
    automations: {
      create: async () => {
        const id = `auto_${nextAutomation++}`;
        world.automations.add(id);
        return id;
      },
      delete: async ({ automationId }) => void world.automations.delete(automationId),
    },
    tell: async (_threadId, text) => void world.tells.push(text),
    settings: async () => world.settings,
    now: () => world.now,
    changed: () => {},
    warn: () => {},
  };
  const loop = createLoop(deps);
  const caller = () => ({ projectId: 'proj_1', automationId: world.records.get(THREAD)!.automationId! });
  return { world, loop, caller };
}

describe('review loop', () => {
  it('delivers only a Copilot review that is newer than the request', async () => {
    const { world, loop, caller } = setup();
    world.reviews = [copilot(10), { id: 11, login: 'octocat', url: `${URL}#pullrequestreview-11` }];
    await loop.request(THREAD, { restart: false });
    world.reviews.push({ id: 12, login: 'octocat', url: `${URL}#pullrequestreview-12` });

    expect(await loop.check(THREAD, caller())).toEqual({ kind: 'silent' });
    expect(world.tells).toEqual([]);

    world.reviews.push(copilot(13));
    const outcome = await loop.check(THREAD, caller());

    expect(outcome).toMatchObject({ kind: 'delivered', review: { id: 13 } });
    expect(world.tells).toHaveLength(1);
    expect(world.tells[0]).toContain('/receiving-code-review');
    expect(world.tells[0]).toContain('round 1 of 2');
    expect(world.tells[0]).toContain('reviews/13/comments');
    expect(world.tells[0]).toContain('pullRequestReview.databaseId == 13');
    expect(world.tells[0]).toContain('resolveReviewThread');
    expect(world.tells[0]).toContain('bb copilot-reviews request');
    expect(world.automations.size).toBe(0);
  });

  it.each([
    { recall: true, tells: 2 },
    { recall: false, tells: 1 },
  ])('ends the loop in the last round when recall is $recall', async ({ recall, tells }) => {
    const { world, loop, caller } = setup({ rounds: 1, recall });
    await loop.request(THREAD, { restart: false });
    world.reviews.push(copilot(20));

    await loop.check(THREAD, caller());

    expect(world.tells).toHaveLength(tells);
    expect(world.tells[0]).not.toContain('bb copilot-reviews request');
    expect(world.tells[0]).toContain('the Copilot review loop is done');
    if (recall) expect(world.tells[1]).toMatch(/^\/recall /);
  });

  it('moves to the next round, and starts again after the last round only with restart', async () => {
    const { world, loop, caller } = setup();
    const deliver = async (id: number) => {
      world.reviews.push(copilot(id));
      await loop.check(THREAD, caller());
    };

    expect(await loop.request(THREAD, { restart: false })).toMatchObject({ kind: 'started', request: { round: 1 } });
    expect(await loop.request(THREAD, { restart: true })).toMatchObject({ kind: 'waiting' });
    expect(world.reviewRequests).toBe(1);

    await deliver(30);
    expect(await loop.request(THREAD, { restart: false })).toMatchObject({ kind: 'started', request: { round: 2 } });

    await deliver(31);
    expect(await loop.request(THREAD, { restart: false })).toMatchObject({ kind: 'complete' });
    expect(world.reviewRequests).toBe(2);
    expect(await loop.request(THREAD, { restart: true })).toMatchObject({ kind: 'started', request: { round: 1 } });
  });

  it.each<[string, (world: ReturnType<typeof setup>['world']) => void]>([
    ['the pull request is merged', world => void (world.target = { ...world.target, state: 'merged' } as Target)],
    ['the thread is archived', world => void (world.target = { ok: false, reason: 'Thread thr_1 is archived.' })],
    ['Copilot does not answer in the wait time', world => void (world.now += 3 * HOUR + 1)],
  ])('stops and deletes the automation when %s', async (_name, change) => {
    const { world, loop, caller } = setup();
    await loop.request(THREAD, { restart: false });
    const automation = caller();
    change(world);

    expect(await loop.check(THREAD, automation)).toMatchObject({ kind: 'stopped' });
    expect(world.records.size).toBe(0);
    expect(world.automations.size).toBe(0);
    expect(world.tells).toEqual([]);
  });

  it('deletes an automation that does not belong to the request', async () => {
    const { world, loop } = setup();
    await loop.request(THREAD, { restart: false });
    world.automations.add('auto_old');
    world.reviews.push(copilot(40));

    const outcome = await loop.check(THREAD, { projectId: 'proj_1', automationId: 'auto_old' });

    expect(outcome).toMatchObject({ kind: 'stopped' });
    expect(world.automations.has('auto_old')).toBe(false);
    expect(world.tells).toEqual([]);
    expect(world.records.get(THREAD)?.phase).toBe('waiting');
  });

  it('refuses a pull request that is closed', async () => {
    const { world, loop } = setup();
    world.target = { ...world.target, state: 'closed' } as Target;

    await expect(loop.request(THREAD, { restart: false })).rejects.toThrow('is closed');
    expect(world.reviewRequests).toBe(0);
  });
});

describe('parsePullRequestUrl', () => {
  it.each([
    ['https://github.com/acme/app/pull/12', { host: 'github.com', repository: 'acme/app', number: 12 }],
    ['https://github.com/acme/app/pull/12/files#diff-1', { host: 'github.com', repository: 'acme/app', number: 12 }],
    ['https://ghe.example.com/acme/app/pull/7', { host: 'ghe.example.com', repository: 'acme/app', number: 7 }],
    ['https://github.com/acme/app/issues/12', null],
    ['https://github.com/acme/app/pull/12abc', null],
  ])('%s', (url, expected) => {
    expect(parsePullRequestUrl(url)).toEqual(expected);
  });
});
