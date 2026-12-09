import type { Review, ReviewRequest } from './contract';
import {
  advance,
  automationName,
  copilotReviewIds,
  hasTimedOut,
  newCopilotReview,
  parsePullRequestUrl,
  recallPrompt,
  reviewPrompt,
  type PullRequestRef,
} from './logic';

export interface LoopSettings {
  rounds: number;
  recall: boolean;
  waitHours: number;
}

export type Target =
  | { ok: true; projectId: string; hostId: string; url: string; state: 'draft' | 'open' | 'merged' | 'closed' }
  | { ok: false; reason: string };

/** The parts of bb and GitHub that the review loop uses. */
export interface LoopDeps {
  store: {
    get(threadId: string): Promise<ReviewRequest | null>;
    set(request: ReviewRequest): Promise<void>;
    delete(threadId: string): Promise<void>;
  };
  /**
   * The pull request of the thread. `ok: false` is a final answer, such as an
   * archived thread. A failure that can go away, such as a machine that is
   * offline, must throw.
   */
  target(threadId: string): Promise<Target>;
  github: {
    listReviews(hostId: string, pullRequest: PullRequestRef): Promise<Review[]>;
    requestReview(hostId: string, pullRequest: PullRequestRef): Promise<void>;
  };
  automations: {
    create(input: { projectId: string; name: string; threadId: string }): Promise<string>;
    delete(input: { projectId: string; automationId: string }): Promise<void>;
  };
  tell(threadId: string, text: string): Promise<void>;
  settings(): Promise<LoopSettings>;
  now(): number;
  changed(): void;
  warn(message: string): void;
}

export interface AutomationRef {
  projectId: string;
  automationId: string;
}

/** A problem that the user can correct. Its message is user-facing copy. */
export class LoopError extends Error {}

export type RequestOutcome =
  | { kind: 'started'; request: ReviewRequest }
  | { kind: 'waiting'; request: ReviewRequest }
  | { kind: 'complete'; request: ReviewRequest };

export type CheckOutcome =
  | { kind: 'silent' }
  | { kind: 'delivered'; request: ReviewRequest; review: Review }
  | { kind: 'stopped'; reason: string };

export function createLoop(deps: LoopDeps) {
  const tails = new Map<string, Promise<unknown>>();

  // A check from the automation and a request from the card can arrive for
  // one thread at the same time, and each one reads then writes the record.
  function serialize<T>(threadId: string, work: () => Promise<T>): Promise<T> {
    const run = (tails.get(threadId) ?? Promise.resolve()).then(work, work);
    const tail = run.catch(() => {});
    tails.set(threadId, tail);
    void tail.then(() => {
      if (tails.get(threadId) === tail) tails.delete(threadId);
    });
    return run;
  }

  async function deleteAutomation(projectId: string, automationId: string | null) {
    if (automationId === null) return;
    await deps.automations.delete({ projectId, automationId }).catch((cause: unknown) => {
      deps.warn(`Could not delete automation ${automationId}: ${String(cause)}`);
    });
  }

  async function stop(request: ReviewRequest, reason: string): Promise<CheckOutcome> {
    await deps.store.delete(request.threadId);
    deps.changed();
    await deleteAutomation(request.projectId, request.automationId);
    return { kind: 'stopped', reason };
  }

  async function request(threadId: string, options: { restart: boolean }): Promise<RequestOutcome> {
    const current = await deps.store.get(threadId);
    const next = advance(current, options.restart);
    if (next.kind !== 'start') return { kind: next.kind, request: current! };

    const target = await deps.target(threadId);
    if (!target.ok) throw new LoopError(target.reason);
    if (target.state !== 'open' && target.state !== 'draft') {
      throw new LoopError(`The pull request of this thread is ${target.state}, so Copilot cannot review it.`);
    }
    const pullRequest = parsePullRequestUrl(target.url);
    if (pullRequest === null) throw new LoopError(`"${target.url}" is not the URL of a GitHub pull request.`);

    const rounds = next.round === 1 ? (await deps.settings()).rounds : current!.rounds;
    // The reviews that exist before the request tell a later check which
    // review is the answer to this request.
    const knownReviewIds = copilotReviewIds(await deps.github.listReviews(target.hostId, pullRequest));
    await deps.github.requestReview(target.hostId, pullRequest);

    const draft = { repository: pullRequest.repository, number: pullRequest.number, round: next.round, rounds };
    let automationId: string;
    try {
      automationId = await deps.automations.create({
        projectId: target.projectId,
        name: automationName(draft),
        threadId,
      });
    } catch (cause) {
      throw new LoopError(
        `Copilot has the review request, but bb could not create the automation that waits for the review: ${String(cause)}`,
      );
    }
    const record: ReviewRequest = {
      threadId,
      projectId: target.projectId,
      hostId: target.hostId,
      ...pullRequest,
      url: target.url,
      round: next.round,
      rounds,
      phase: 'waiting',
      knownReviewIds,
      automationId,
      requestedAt: deps.now(),
    };
    await deps.store.set(record);
    deps.changed();
    return { kind: 'started', request: record };
  }

  async function check(threadId: string, caller: AutomationRef | null): Promise<CheckOutcome> {
    let current = await deps.store.get(threadId);
    const waits = current !== null && current.phase === 'waiting';
    const owns = caller === null || current?.automationId === null || current?.automationId === caller.automationId;
    if (current === null || !waits || !owns) {
      // An automation that watches no request stays in the list and runs each
      // minute, so the check removes it.
      if (caller !== null) await deleteAutomation(caller.projectId, caller.automationId);
      return { kind: 'stopped', reason: `Thread ${threadId} does not wait for a Copilot review.` };
    }
    if (current.automationId === null && caller !== null) {
      current = { ...current, automationId: caller.automationId };
      await deps.store.set(current);
    }

    const target = await deps.target(threadId);
    if (!target.ok) return stop(current, target.reason);
    if (target.state === 'merged' || target.state === 'closed') {
      return stop(current, `Pull request #${current.number} is ${target.state}.`);
    }

    const reviews = await deps.github.listReviews(current.hostId, current);
    const review = newCopilotReview(reviews, current.knownReviewIds);
    if (review === null) {
      const { waitHours } = await deps.settings();
      if (!hasTimedOut(current, waitHours, deps.now())) return { kind: 'silent' };
      const reason = `Copilot did not review pull request #${current.number} in ${waitHours} hours.`;
      deps.warn(`${reason} The request of thread ${threadId} stops.`);
      return stop(current, reason);
    }

    await deps.tell(threadId, reviewPrompt(current, review));
    const answered: ReviewRequest = { ...current, phase: 'answered', automationId: null };
    await deps.store.set(answered);
    deps.changed();
    if (current.round >= current.rounds && (await deps.settings()).recall) {
      await deps.tell(threadId, recallPrompt(current)).catch((cause: unknown) => {
        deps.warn(`Could not queue /recall in thread ${threadId}: ${String(cause)}`);
      });
    }
    await deleteAutomation(current.projectId, current.automationId);
    return { kind: 'delivered', request: answered, review };
  }

  async function cancel(threadId: string): Promise<boolean> {
    const current = await deps.store.get(threadId);
    if (current === null) return false;
    await stop(current, 'Canceled.');
    return true;
  }

  return {
    request: (threadId: string, options: { restart: boolean }) => serialize(threadId, () => request(threadId, options)),
    check: (threadId: string, caller: AutomationRef | null) => serialize(threadId, () => check(threadId, caller)),
    cancel: (threadId: string) => serialize(threadId, () => cancel(threadId)),
  };
}

export type Loop = ReturnType<typeof createLoop>;
