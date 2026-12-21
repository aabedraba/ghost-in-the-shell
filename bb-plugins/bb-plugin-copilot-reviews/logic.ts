import type { Review, ReviewRequest } from './contract';

export interface PullRequestRef {
  host: string;
  repository: string;
  number: number;
}

export function parsePullRequestUrl(url: string): PullRequestRef | null {
  const match = /^https:\/\/([^/\s]+)\/([^/\s]+\/[^/\s]+)\/pull\/(\d+)(?:[/?#].*)?$/.exec(url.trim());
  if (match === null) return null;
  return { host: match[1]!, repository: match[2]!, number: Number(match[3]) };
}

// The REST API gives `copilot-pull-request-reviewer[bot]`, and the GraphQL API
// gives the same name without the suffix.
export function isCopilot(login: string): boolean {
  return /^copilot-pull-request-reviewer(\[bot\])?$/i.test(login) || login === 'Copilot';
}

export function copilotReviewIds(reviews: readonly Review[]): number[] {
  return reviews.filter(review => isCopilot(review.login)).map(review => review.id);
}

/** The oldest Copilot review that did not exist when the plugin sent the request. */
export function newCopilotReview(reviews: readonly Review[], knownReviewIds: readonly number[]): Review | null {
  const known = new Set(knownReviewIds);
  const fresh = reviews.filter(review => isCopilot(review.login) && !known.has(review.id));
  return fresh.sort((a, b) => a.id - b.id)[0] ?? null;
}

export type Advance = { kind: 'start'; round: number } | { kind: 'waiting' } | { kind: 'complete' };

/**
 * Decides what a request does to the review loop of a thread. A loop that got
 * its last review starts again only with `restart`, so that an agent that
 * repeats the command after the last round does not start a new loop.
 */
export function advance(current: Pick<ReviewRequest, 'phase' | 'round' | 'rounds'> | null, restart: boolean): Advance {
  if (current === null) return { kind: 'start', round: 1 };
  if (current.phase === 'waiting') return { kind: 'waiting' };
  if (current.round < current.rounds) return { kind: 'start', round: current.round + 1 };
  return restart ? { kind: 'start', round: 1 } : { kind: 'complete' };
}

export function automationName(request: Pick<ReviewRequest, 'repository' | 'number' | 'round' | 'rounds'>): string {
  return `Copilot review: ${request.repository}#${request.number} (round ${request.round} of ${request.rounds})`;
}

export function hasTimedOut(request: Pick<ReviewRequest, 'requestedAt'>, waitHours: number, now: number): boolean {
  return now - request.requestedAt > waitHours * 60 * 60 * 1000;
}

type PromptRequest = Pick<ReviewRequest, 'host' | 'number' | 'round' | 'rounds'>;

export function reviewPrompt(request: PromptRequest, review: Review): string {
  const { host, number, round, rounds } = request;
  const lastStep =
    round >= rounds
      ? '5. This is the last round. Tell me that the Copilot review loop is done, with one line for each comment: its URL and what you did.'
      : `5. Run \`bb copilot-reviews request\` for round ${round + 1}. If the review had no comments, do not run it. Tell me that Copilot has no more comments.`;
  return [
    `/receiving-code-review Copilot reviewed PR #${number}, round ${round} of ${rounds}: ${review.url}`,
    '',
    '1. If a comment needs a redesign, ask me first. A redesign changes the approach, a public interface, or the scope of the PR.',
    '2. Fix each other comment, or push back with a technical reason.',
    '3. Commit and push the fixes. I approve the commit and the push.',
    '4. Reply to each comment on GitHub. Then resolve each thread of this review.',
    lastStep,
    '',
    host === 'github.com'
      ? 'The copilot-reviews skill has the gh commands.'
      : `The copilot-reviews skill has the gh commands. Add \`--hostname ${host}\` to each one.`,
  ].join('\n');
}

export function recallPrompt(request: Pick<ReviewRequest, 'number' | 'url'>): string {
  return `/recall my work on pull request #${request.number} (${request.url})`;
}
