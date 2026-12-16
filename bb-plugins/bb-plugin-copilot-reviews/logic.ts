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

type PromptRequest = Pick<ReviewRequest, 'host' | 'repository' | 'number' | 'url' | 'round' | 'rounds'>;

const THREADS_QUERY =
  'query($owner: String!, $name: String!, $number: Int!) { repository(owner: $owner, name: $name) { pullRequest(number: $number) { reviewThreads(last: 100) { nodes { id isResolved comments(first: 1) { nodes { pullRequestReview { databaseId } } } } } } } }';
const RESOLVE_MUTATION = 'mutation($id: ID!) { resolveReviewThread(input: {threadId: $id}) { thread { isResolved } } }';

export function reviewPrompt(request: PromptRequest, review: Review): string {
  const { repository, number, url, round, rounds } = request;
  const hostFlag = request.host === 'github.com' ? '' : ` --hostname ${request.host}`;
  const api = `gh api${hostFlag}`;
  const pull = `repos/${repository}/pulls/${number}`;
  const [owner, name] = repository.split('/');
  const openThreads = `.data.repository.pullRequest.reviewThreads.nodes[] | select(.isResolved | not) | select(.comments.nodes[0].pullRequestReview.databaseId == ${review.id}) | .id`;
  const last = round >= rounds;
  const lastStep = last
    ? [
        '6. Do not ask for a new review, because this is the last round. Tell me that the Copilot review loop is done.',
        '   Give one line for each comment of this round: the URL of the comment, then your change or your pushback.',
      ]
    : [
        `6. Run \`bb copilot-reviews request\`. This command asks Copilot for review round ${round + 1}. This thread gets that review when Copilot answers.`,
        '   If the review has no comments and you changed nothing, do not run the command. Tell me that Copilot has no more comments.',
      ];
  return [
    `/receiving-code-review GitHub Copilot reviewed pull request #${number} (${url}). This is review round ${round} of ${rounds}. The review is ${review.url}.`,
    '',
    'Read the review and its inline comments first:',
    '',
    `    ${api} ${pull}/reviews/${review.id} --jq .body`,
    `    ${api} --paginate ${pull}/reviews/${review.id}/comments`,
    '',
    'Then do these steps in order:',
    '',
    '1. Apply the skill to each comment. If a comment needs a redesign, stop and ask me before you change anything.',
    '   A redesign is a change to the approach, to a public interface, or to the scope of the pull request. After I answer, continue with step 2.',
    '2. For each other comment, make the fix, or push back with a technical reason.',
    '3. Commit the fixes. Then push the commit to the branch of the pull request. I approve this commit and this push now, so do not ask again.',
    '   If there is nothing to commit, skip this step.',
    '4. Reply to each comment in its thread on GitHub. Say what you changed, or why you changed nothing:',
    '',
    `    ${api} ${pull}/comments/<comment-id>/replies -f body='<your reply>'`,
    '',
    '5. Resolve each thread of this review on GitHub. Do this also for a thread where you pushed back.',
    '   This command gives the IDs of the open threads of this review:',
    '',
    `    ${api} graphql -f owner=${owner} -f name=${name} -F number=${number} -f query='${THREADS_QUERY}' --jq '${openThreads}'`,
    '',
    '   Resolve each thread with this command:',
    '',
    `    ${api} graphql -f id=<thread-id> -f query='${RESOLVE_MUTATION}'`,
    '',
    ...lastStep,
  ].join('\n');
}

export function recallPrompt(request: Pick<ReviewRequest, 'number' | 'url'>): string {
  return `/recall my work on pull request #${request.number} (${request.url})`;
}
