/** The realtime channel that the server publishes on when a background refresh replaces the snapshot. */
export const CHANGED_CHANNEL = "pull-requests-changed";

export type CheckState = "success" | "failure" | "pending";

export interface PullRequest {
  number: number;
  title: string;
  url: string;
  repository: string;
  isDraft: boolean;
  updatedAt: string;
  headRefName: string;
  baseRefName: string;
  reviewDecision: string | null;
  checks: CheckState | null;
}

export interface ThreadSummary {
  id: string;
  projectId: string;
  title: string;
  branchName: string | null;
  archived: boolean;
  updatedAt: number;
}

/** `branch`: the thread's environment is on the head branch. `mention`: a thread message names the pull request. */
export type LinkKind = "branch" | "mention";

export interface LinkedThread extends ThreadSummary {
  link: LinkKind;
}

/** Returns `owner/repo` in lowercase for a GitHub remote, or null for any other host. */
export function repositoryFromRemote(remoteUrl: string | null): string | null {
  const match = remoteUrl?.trim().match(/github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i);
  return match ? `${match[1]}/${match[2]}`.toLowerCase() : null;
}

/** bb names a managed worktree branch `<prefix>/<slug>-<threadId>`. */
export function threadIdInBranch(branch: string): string | null {
  return branch.match(/(?:^|[-/])(thr_[a-z0-9]+)$/)?.[1] ?? null;
}

/**
 * Thread search matches the words of the query anywhere in a thread, so a hit
 * for `owner/repo/pull/12` can come from `pull/123` in one message and `12` in
 * another. A hit counts only if a snippet names this exact number.
 */
export function mentionsPullRequest(text: string, number: number): boolean {
  return new RegExp(`(?:/pull/|#)${number}(?!\\d)`).test(text);
}

export function linkThreads(options: {
  pullRequest: PullRequest;
  projectIds: readonly string[];
  threads: Iterable<ThreadSummary>;
  mentionedThreadIds: ReadonlySet<string>;
}): LinkedThread[] {
  const { pullRequest, projectIds, mentionedThreadIds } = options;
  const branchThreadId = threadIdInBranch(pullRequest.headRefName);
  const linked: LinkedThread[] = [];
  for (const thread of options.threads) {
    const onBranch =
      thread.id === branchThreadId ||
      (thread.branchName === pullRequest.headRefName && projectIds.includes(thread.projectId));
    if (onBranch) linked.push({ ...thread, link: "branch" });
    else if (mentionedThreadIds.has(thread.id)) linked.push({ ...thread, link: "mention" });
  }
  return linked.sort(
    (a, b) =>
      Number(a.link === "mention") - Number(b.link === "mention") ||
      Number(a.archived) - Number(b.archived) ||
      b.updatedAt - a.updatedAt,
  );
}

export function newThreadPrompt(pullRequest: PullRequest): string {
  return [
    `Work on my pull request ${pullRequest.url} ("${pullRequest.title}").`,
    `The head branch is \`${pullRequest.headRefName}\` and the base branch is \`${pullRequest.baseRefName}\`.`,
  ].join("\n");
}
