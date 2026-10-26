import { useCallback, useEffect, useRef, useState } from "react";
import type { MouseEvent, ReactNode } from "react";
import { definePluginApp, useBbNavigate, useRealtime, useRpc } from "@get-bb/plugin-sdk/app";
import type { PullRequestRow, PullRequestsResponse, rpcContract } from "./server";
import { CHANGED_CHANNEL, newThreadPrompt } from "./logic";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

const POLL_MS = 60_000;

function useSnapshot() {
  const rpc = useRpc<typeof rpcContract>();
  const [snapshot, setSnapshot] = useState<PullRequestsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(
    (refresh: boolean) => {
      setLoading(true);
      rpc
        .call("pullRequests", { refresh })
        .then(
          (value) => {
            setSnapshot(value);
            setError(null);
          },
          (cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)),
        )
        .finally(() => setLoading(false));
    },
    [rpc],
  );
  useEffect(() => {
    load(false);
    const timer = window.setInterval(() => load(false), POLL_MS);
    return () => window.clearInterval(timer);
  }, [load]);
  useRealtime(CHANGED_CHANNEL, () => load(false));
  return { snapshot, error, loading, refresh: () => load(true) };
}

/**
 * The selected repository lives in the page URL. The server keeps the last
 * choice, so the page opens on it when the sidebar link opens the page root.
 */
function useRepositoryFilter(subPath: string) {
  const rpc = useRpc<typeof rpcContract>();
  const navigate = useBbNavigate();
  const settled = useRef(false);
  const show = useCallback(
    (repository: string | null) =>
      navigate.toPluginPanel("pull-requests", { subPath: repository ?? "", replace: true }),
    [navigate],
  );

  useEffect(() => {
    if (subPath !== "") {
      settled.current = true;
      void rpc.call("setRepositoryFilter", { repository: subPath }).catch(() => {});
      return;
    }
    rpc.call("repositoryFilter", null).then(
      ({ repository }) => {
        // A click during the read wins over the stored choice.
        if (settled.current) return;
        settled.current = true;
        if (repository !== null) show(repository);
      },
      () => (settled.current = true),
    );
    // Only the first render restores the stored choice. Later, an empty
    // subPath means that the user picked All repositories.
  }, []);

  return (repository: string | null) => {
    settled.current = true;
    void rpc.call("setRepositoryFilter", { repository }).catch(() => {});
    show(repository);
  };
}

function ago(timestamp: number): string {
  const minutes = Math.round((Date.now() - timestamp) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}

const CHECKS: Record<NonNullable<PullRequestRow["checks"]>, { label: string; className: string }> = {
  success: { label: "Checks pass", className: "text-emerald-600 dark:text-emerald-400" },
  failure: { label: "Checks fail", className: "text-destructive" },
  pending: { label: "Checks running", className: "text-amber-600 dark:text-amber-400" },
};

const REVIEW: Record<string, string> = {
  APPROVED: "Approved",
  CHANGES_REQUESTED: "Changes requested",
  REVIEW_REQUIRED: "Review required",
};

function Dot() {
  return <span aria-hidden="true">·</span>;
}

function PullRequestItem({ pullRequest }: { pullRequest: PullRequestRow }) {
  const navigate = useBbNavigate();
  const checks = pullRequest.checks === null ? null : CHECKS[pullRequest.checks];
  const review = pullRequest.reviewDecision === null ? null : REVIEW[pullRequest.reviewDecision];
  const openThread = (event: MouseEvent, threadId: string) =>
    navigate.toThread(threadId, { split: event.metaKey || event.ctrlKey });

  return (
    <li className="py-3">
      <div className="flex items-start gap-3">
        <Icon
          name={pullRequest.isDraft ? "GitPullRequestDraft" : "GitPullRequest"}
          fallback="GitBranch"
          className={cn("mt-0.5 size-4 shrink-0", pullRequest.isDraft ? "text-muted-foreground" : "text-emerald-600 dark:text-emerald-400")}
          aria-label={pullRequest.isDraft ? "Draft" : "Open"}
        />
        <div className="min-w-0 flex-1">
          <a
            href={pullRequest.url}
            onClick={(event) => {
              if (navigate.openUrl(pullRequest.url)) event.preventDefault();
            }}
            className="block truncate text-sm font-medium text-foreground hover:underline"
            title={pullRequest.title}
          >
            {pullRequest.title}
          </a>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
            <span>
              #{pullRequest.number}
            </span>
            <Dot />
            <code className="max-w-64 truncate" title={`${pullRequest.headRefName} into ${pullRequest.baseRefName}`}>
              {pullRequest.headRefName}
            </code>
            {checks === null ? null : (
              <>
                <Dot />
                <span className={checks.className}>{checks.label}</span>
              </>
            )}
            {review === undefined || review === null ? null : (
              <>
                <Dot />
                <span>{review}</span>
              </>
            )}
            <Dot />
            <span>Updated {ago(Date.parse(pullRequest.updatedAt))}</span>
          </div>
        </div>
        {pullRequest.threads.length === 0 ? (
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              navigate.toCompose({
                ...(pullRequest.projectId === null ? {} : { projectId: pullRequest.projectId }),
                initialPrompt: newThreadPrompt(pullRequest),
                focusPrompt: true,
              })
            }
          >
            <Icon name="Plus" className="size-4" />
            New thread
          </Button>
        ) : null}
      </div>
      {pullRequest.threads.length === 0 ? null : (
        <ul className="mt-2 ml-7 space-y-0.5">
          {pullRequest.threads.map((thread) => (
            <li key={thread.id}>
              <button
                type="button"
                onClick={(event) => openThread(event, thread.id)}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-sm hover:bg-state-hover"
                title="Open the thread. Press Command or Ctrl to open it in a split."
              >
                <Icon name="MessageSquare" fallback="MessagesSquare" className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                <span className={cn("min-w-0 flex-1 truncate", thread.archived && "text-muted-foreground")}>
                  {thread.title}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {thread.link === "branch" ? "On the branch" : "Mentions it"}
                  {thread.archived ? ", archived" : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
      {children}
    </div>
  );
}

function PullRequestList({ pullRequests }: { pullRequests: readonly PullRequestRow[] }) {
  return (
    <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card px-4">
      {pullRequests.map((pullRequest) => (
        <PullRequestItem key={pullRequest.url} pullRequest={pullRequest} />
      ))}
    </ul>
  );
}

function RepositoryName({ repository }: { repository: string }) {
  const [owner, name] = repository.split("/");
  return (
    <span className="truncate">
      <span className="text-muted-foreground">{owner}/</span>
      {name}
    </span>
  );
}

function FilterChip({
  pressed,
  count,
  onClick,
  children,
}: {
  pressed: boolean;
  count: number;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs",
        pressed
          ? "border-foreground/30 bg-state-active text-foreground"
          : "border-border text-muted-foreground hover:bg-state-hover hover:text-foreground",
      )}
    >
      {children}
      <span className="tabular-nums text-muted-foreground">{count}</span>
    </button>
  );
}

function PullRequestsPage({ subPath }: { subPath: string }) {
  const { snapshot, error, loading, refresh } = useSnapshot();
  const withoutThread = snapshot?.pullRequests.filter((pullRequest) => pullRequest.threads.length === 0).length ?? 0;

  // The server sorts by the last update, so each group keeps that order and
  // the repository with the newest update comes first.
  const byRepository = new Map<string, PullRequestRow[]>();
  for (const pullRequest of snapshot?.pullRequests ?? []) {
    byRepository.set(pullRequest.repository, [...(byRepository.get(pullRequest.repository) ?? []), pullRequest]);
  }
  const selected = byRepository.has(subPath) ? subPath : null;
  const select = useRepositoryFilter(subPath);

  return (
    <div className="h-full min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto box-border w-full max-w-3xl px-4 pb-4 pt-3 md:px-5 md:pt-4">
        <div className="flex items-center gap-2">
          <p className="min-w-0 flex-1 text-sm text-muted-foreground">
            {snapshot === null
              ? "Your open pull requests on GitHub, with the bb threads that work on them."
              : `${snapshot.pullRequests.length} open, ${withoutThread} without a thread. Updated ${ago(snapshot.fetchedAt)}.`}
          </p>
          <Button variant="ghost" size="sm" onClick={refresh} disabled={loading}>
            <Icon name="RefreshCw" className={cn("size-4", loading && "animate-spin")} />
            Refresh
          </Button>
        </div>
        {byRepository.size > 1 ? (
          <div role="group" aria-label="Filter by repository" className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
            <FilterChip pressed={selected === null} count={snapshot?.pullRequests.length ?? 0} onClick={() => select(null)}>
              All repositories
            </FilterChip>
            {[...byRepository].map(([repository, pullRequests]) => (
              <FilterChip
                key={repository}
                pressed={selected === repository}
                count={pullRequests.length}
                onClick={() => select(repository)}
              >
                <RepositoryName repository={repository} />
              </FilterChip>
            ))}
          </div>
        ) : null}
        {error === null ? null : (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {error}
          </p>
        )}
        {snapshot?.refreshError == null ? null : (
          <p role="status" className="mt-3 text-sm text-amber-600 dark:text-amber-400">
            Could not refresh the list, so it shows the result from {ago(snapshot.fetchedAt)}. {snapshot.refreshError}
          </p>
        )}
        <div className="mt-3">
          {snapshot === null ? (
            error === null ? <Notice>Loading your pull requests…</Notice> : null
          ) : snapshot.pullRequests.length === 0 ? (
            <Notice>You have no open pull requests on GitHub.</Notice>
          ) : selected !== null ? (
            <PullRequestList pullRequests={byRepository.get(selected)!} />
          ) : (
            <div className="space-y-5">
              {[...byRepository].map(([repository, pullRequests]) => (
                <section key={repository} aria-label={repository}>
                  <button
                    type="button"
                    onClick={() => select(repository)}
                    className="mb-1.5 flex items-center gap-2 text-sm font-medium hover:underline"
                    title={`Show only ${repository}`}
                  >
                    <Icon name="BookMarked" fallback="Folder" className="size-4 text-muted-foreground" aria-hidden />
                    <RepositoryName repository={repository} />
                    <span className="text-xs font-normal tabular-nums text-muted-foreground">{pullRequests.length}</span>
                  </button>
                  <PullRequestList pullRequests={pullRequests} />
                </section>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default definePluginApp((app) => {
  app.slots.navPanel({
    id: "pull-requests",
    title: "Pull requests",
    icon: "GitPullRequest",
    path: "pull-requests",
    component: PullRequestsPage,
  });
});
