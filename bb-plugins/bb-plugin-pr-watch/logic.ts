import type { Item, StackEntry, ThreadItem, Watch } from './contract';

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

export function canonicalUrl({ host, repository, number }: PullRequestRef): string {
  return `https://${host}/${repository}/pull/${number}`;
}

const COPILOT_LOGIN = 'copilot-pull-request-reviewer';

// A reviewer agent that posts with the account of a person starts each
// comment with a label, such as `ai bug medium:` or `ai:`.
const AGENT_LABEL = /^\s*ai(\s+[\w-]+){0,3}\s*:/i;

export function isFromAgent(item: Pick<Item, 'bot' | 'text'>): boolean {
  return item.bot || AGENT_LABEL.test(item.text);
}

export function unansweredThreads(items: readonly Item[], author: string): ThreadItem[] {
  return items.filter(
    (item): item is ThreadItem => item.kind === 'thread' && !item.resolved && item.lastAuthor !== author,
  );
}

function needsAnswer(item: Exclude<Item, ThreadItem>, author: string): boolean {
  if (item.author === author) return false;
  if (item.kind === 'review') return item.text !== '' || item.state === 'CHANGES_REQUESTED';
  return !item.bot;
}

export function batchItems(items: readonly Item[], author: string, from: string): Item[] {
  const others = items.filter(item => item.kind !== 'thread' && item.at > from && needsAnswer(item, author));
  return [...unansweredThreads(items, author), ...others];
}

export function freshItems(
  items: readonly Item[],
  author: string,
  since: string,
  options: { skipCopilot: boolean; includeOlderThreads: boolean },
): Item[] {
  return batchItems(items, author, since).filter(item => {
    if (options.skipCopilot && item.author === COPILOT_LOGIN) return false;
    return item.at > since || (options.includeOlderThreads && item.kind === 'thread');
  });
}

export function newestTime(items: readonly Item[], fallback: string): string {
  return items.reduce((newest, item) => (item.at > newest ? item.at : newest), fallback);
}

export function hasPersonReview(items: readonly Item[], author: string): boolean {
  return items.some(item => {
    if (item.author === author || isFromAgent(item)) return false;
    if (item.kind === 'thread') return true;
    // When a reviewer sends only inline comments, GitHub adds a `COMMENTED` review with no body.
    // The review threads hold those comments.
    if (item.kind === 'review') return item.text !== '' || item.state === 'APPROVED' || item.state === 'CHANGES_REQUESTED';
    return false;
  });
}

export type Decision = 'none' | 'wait' | 'deliver';

const MAX_QUIET_TIMES = 3;

export function decide(fresh: readonly Item[], now: number, quietMs: number): Decision {
  if (fresh.length === 0) return 'none';
  if (quietMs <= 0) return 'deliver';
  const times = fresh.map(item => Date.parse(item.at));
  const quiet = now - Math.max(...times) >= quietMs;
  const waitedLong = now - Math.min(...times) >= MAX_QUIET_TIMES * quietMs;
  return quiet || waitedLong ? 'deliver' : 'wait';
}

function count(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? '' : 's'}`;
}

function hostHint(host: string): string {
  return host === 'github.com' ? '' : ` Add \`--hostname ${host}\` to each gh command.`;
}

type MessageWatch = Pick<Watch, 'host' | 'number' | 'url' | 'draft' | 'base'>;

export function reviewMessage(
  watch: MessageWatch,
  fresh: readonly Item[],
  open: number,
  personReviewed: boolean,
): string {
  const header = `${count(fresh.length, 'new item')}, ${count(open, 'open item')}. ${watch.url}`;
  const list = 'Run `bb pr-watch batch` to list the open items. Answer them as one batch.';
  if (fresh.every(isFromAgent)) {
    const push = personReviewed
      ? 'A person reviewed this PR. Add new commits and push them one time. I approve that push. Ask me before a force push.'
      : 'Commit and push one time. I approve the commit and the push.';
    return [
      `/receiving-code-review A reviewer agent commented on PR #${watch.number}: ${header}`,
      '',
      `1. ${list}`,
      '2. If an item needs a redesign or a new layer, ask me first.',
      `3. Fix or decline each other item. ${push}`,
      `4. Reply to each item on GitHub, then resolve its thread.${hostHint(watch.host)}`,
    ].join('\n');
  }
  const persons = [...new Set(fresh.filter(item => !isFromAgent(item)).map(item => item.author))].join(', ');
  return [
    `/receiving-code-review ${persons} reviewed PR #${watch.number}: ${header}`,
    '',
    `1. ${list}`,
    '2. Make each fix as a local commit. Do not push.',
    '3. Write a reply for each item. Do not post it.',
    '4. Show me each item with your decision, the reply, and the commit. Then ask me for approval.',
  ].join('\n');
}

export function conflictMessage(watch: MessageWatch, personReviewed: boolean): string {
  const reason = personReviewed ? 'a person reviewed this PR' : 'this PR is not a draft';
  const push =
    watch.draft && !personReviewed
      ? 'I approve the rebase and the push with `--force-with-lease`.'
      : `Ask me before the push, because ${reason}.`;
  return [
    `PR #${watch.number} has a conflict with its base branch \`${watch.base}\`. ${watch.url}`,
    '',
    `Rebase the branch: \`gh stack sync\` for a stack, or a rebase onto \`origin/${watch.base}\`. Then run the checks again. ${push}`,
  ].join('\n');
}

export function otherLayers(entries: readonly StackEntry[], number: number): StackEntry[] {
  const self = entries.find(entry => entry.number === number);
  if (self === undefined) return [];
  const stack = new Map<number, StackEntry>([[self.number, self]]);
  for (let grew = true; grew; ) {
    grew = false;
    const heads = new Set([...stack.values()].map(entry => entry.head));
    const bases = new Set([...stack.values()].map(entry => entry.base));
    for (const entry of entries) {
      if (stack.has(entry.number)) continue;
      if (heads.has(entry.base) || bases.has(entry.head)) {
        stack.set(entry.number, entry);
        grew = true;
      }
    }
  }
  stack.delete(number);
  return [...stack.values()];
}

const RANK = { stack: 0, branch: 1, manual: 2 } as const;

export function outranks(claim: Watch['origin'], current: Watch['origin']): boolean {
  return RANK[claim] > RANK[current];
}

type DigestWatch = Pick<
  Watch,
  'repository' | 'number' | 'title' | 'threadId' | 'draft' | 'base' | 'conflict' | 'approved' | 'openFromAgents' | 'openFromPersons'
>;

export interface Digest {
  title: string;
  body: string;
  text: string;
  needsAttention: boolean;
}

export function buildDigest(watches: readonly DigestWatch[]): Digest {
  const needYou: string[] = [];
  const inWork: string[] = [];
  const waiting: string[] = [];
  // bb cuts the body of a notification at 180 characters.
  const short: string[] = [];
  const waitingNames: string[] = [];
  for (const watch of [...watches].sort((a, b) => a.repository.localeCompare(b.repository) || a.number - b.number)) {
    const name = `${watch.repository.split('/')[1]}#${watch.number}`;
    const add = (lines: string[], state: string) => {
      lines.push(`- ${name} ${watch.title}: ${state} (${watch.threadId})`);
      if (lines === needYou) short.push(`${name}: ${state}`);
      if (lines === waiting) waitingNames.push(name);
    };
    if (watch.openFromPersons > 0) add(needYou, `${count(watch.openFromPersons, 'comment')} from a person`);
    else if (watch.approved) add(needYou, 'approved');
    else if (watch.conflict) add(inWork, `conflict with ${watch.base}`);
    else if (watch.openFromAgents > 0) add(inWork, `${count(watch.openFromAgents, 'comment')} from a reviewer agent`);
    else if (watch.draft) add(inWork, 'draft');
    else add(waiting, 'no open comment');
  }
  const section = (heading: string, lines: string[]) => (lines.length === 0 ? [] : [`${heading} (${lines.length})`, ...lines, '']);
  const text = [
    ...section('Need you', needYou),
    ...section('In work', inWork),
    ...section('Wait for a reviewer', waiting),
  ]
    .join('\n')
    .trim();
  return {
    title: `Pull requests: ${needYou.length} need you, ${waiting.length} wait for a reviewer`,
    body: [...short, ...(waitingNames.length === 0 ? [] : [`Wait for a reviewer: ${waitingNames.join(', ')}`])].join('\n'),
    needsAttention: needYou.length + waiting.length > 0,
    text: text === '' ? 'No thread watches a pull request.' : text,
  };
}
