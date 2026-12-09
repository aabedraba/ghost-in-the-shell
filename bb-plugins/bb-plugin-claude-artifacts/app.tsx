import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { definePluginApp, useBbNavigate, useRpc } from "@get-bb/plugin-sdk/app";
import type { Artifact } from "./contract";
import type { State, rpcContract } from "./server";
import { filterArtifacts, kindsOf, relativeTime, type Filter } from "./logic";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

const IDLE_POLL_MS = 60_000;
const BUSY_POLL_MS = 2_000;

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}

function useArtifactState() {
  const rpc = useRpc<typeof rpcContract>();
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState<string | null>(null);

  const apply = useCallback((promise: Promise<State>) => {
    promise.then(
      (value) => {
        setState(value);
        setError(null);
      },
      (cause: unknown) => setError(errorText(cause)),
    );
  }, []);

  const load = useCallback((autoRefresh: boolean) => apply(rpc.call("state", { autoRefresh })), [apply, rpc]);

  useEffect(() => {
    load(true);
    const onFocus = () => load(true);
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [load]);

  const refreshing = state?.refreshing ?? false;
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") load(false);
    }, refreshing ? BUSY_POLL_MS : IDLE_POLL_MS);
    return () => window.clearInterval(timer);
  }, [load, refreshing]);

  return {
    state,
    error,
    refresh: () => apply(rpc.call("refresh", null)),
    setHost: (hostId: string) => apply(rpc.call("setHost", { hostId })),
  };
}

function Lines({ count, className }: { count: number; className?: string }) {
  return (
    <div className={cn("space-y-1.5", className)} aria-hidden>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="h-1.5 rounded-full bg-foreground/10" style={{ width: `${92 - ((index * 17) % 34)}%` }} />
      ))}
    </div>
  );
}

/**
 * A drawn stand-in for the artifact. claude.ai serves artifacts only to a signed-in
 * browser and forbids embedding, so the page cannot show the real content.
 */
function Thumbnail({ artifact, now }: { artifact: Artifact; now: number }) {
  const date = artifact.updatedAt === null ? null : new Date(artifact.updatedAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  const kind = artifact.kind.toLowerCase();

  let paper: ReactNode;
  if (kind === "slides") {
    paper = (
      <div className="flex aspect-video w-[72%] flex-col justify-between rounded-md border border-border bg-background p-[5%] shadow-sm">
        <div className="h-1.5 w-8 rounded-full bg-primary/50" aria-hidden />
        <div className="space-y-1.5">
          <p className="line-clamp-2 text-[15px] font-semibold leading-tight tracking-tight text-foreground">{artifact.title}</p>
          <Lines count={2} className="w-3/4" />
        </div>
        <div className="flex justify-between text-[8px] uppercase tracking-wider text-muted-foreground" aria-hidden>
          <span>{date ?? ""}</span>
          <span>{artifact.updatedAt === null ? "" : relativeTime(artifact.updatedAt, now)}</span>
        </div>
      </div>
    );
  } else if (kind === "docs") {
    paper = (
      <div className="absolute inset-x-[12%] top-[13%] bottom-0 rounded-t-md border border-b-0 border-border bg-background px-[6%] pt-[6%] shadow-sm">
        <p className="line-clamp-2 font-serif text-[19px] leading-[1.15] text-foreground">{artifact.title}</p>
        {date === null ? null : <span className="mt-1.5 inline-block rounded-sm bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">{date}</span>}
        <Lines count={5} className="mt-2.5" />
      </div>
    );
  } else if (kind === "data" || kind === "sheets") {
    paper = (
      <div className="absolute inset-x-[9%] top-[13%] bottom-0 overflow-hidden rounded-t-md border border-b-0 border-border bg-background shadow-sm">
        <p className="truncate border-b border-border px-3 py-1.5 text-[11px] font-semibold text-foreground">{artifact.title}</p>
        <div className="grid grid-cols-4" aria-hidden>
          {Array.from({ length: 24 }, (_, index) => (
            <div key={index} className={cn("h-4 border-b border-r border-border/70", index < 4 && "bg-muted")} />
          ))}
        </div>
      </div>
    );
  } else if (kind.includes("design")) {
    paper = (
      <div className="absolute inset-x-[9%] top-[13%] bottom-0 rounded-t-md border border-b-0 border-border bg-background p-3 shadow-sm">
        <p className="truncate text-[12px] font-semibold text-foreground">{artifact.title}</p>
        <div className="mt-3 grid grid-cols-3 gap-2" aria-hidden>
          <div className="aspect-square rounded-md bg-primary/25" />
          <div className="aspect-square rounded-full bg-foreground/15" />
          <div className="aspect-square rounded-md bg-foreground/10" />
        </div>
      </div>
    );
  } else {
    paper = (
      <div className="absolute inset-x-[9%] top-[13%] bottom-0 rounded-t-md border border-b-0 border-border bg-background px-[5%] pt-[5%] shadow-sm">
        <p className="text-[8px] uppercase tracking-wider text-muted-foreground" aria-hidden>
          {artifact.rel === "shared" ? "Shared with you" : "Page"}
          {date === null ? "" : ` · ${date}`}
        </p>
        <p className="mt-1 line-clamp-2 text-[17px] font-bold leading-tight tracking-tight text-foreground">{artifact.title}</p>
        <Lines count={2} className="mt-2" />
        <div className="mt-2.5 grid grid-cols-4 gap-1.5" aria-hidden>
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="h-7 rounded-sm bg-muted" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className={cn("relative flex aspect-[16/9] items-center justify-center overflow-hidden rounded-2xl bg-muted/70 transition-colors group-hover:bg-muted")}>
      {paper}
    </div>
  );
}

function ArtifactCard({ artifact, now }: { artifact: Artifact; now: number }) {
  const navigate = useBbNavigate();
  const open = (event: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; preventDefault: () => void }) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    if (navigate.openUrl(artifact.url)) event.preventDefault();
  };
  const when = artifact.updatedAt ?? artifact.openedAt;
  const meta = [artifact.kind === "Page" ? null : artifact.kind, when === null ? null : relativeTime(when, now)].filter((part): part is string => part !== null);

  return (
    <li>
      <a
        href={artifact.url}
        onClick={open}
        title={artifact.title}
        className="group block rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
      >
        <Thumbnail artifact={artifact} now={now} />
        <div className="flex items-start gap-2 px-1 pt-2.5">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] text-foreground">{artifact.title}</p>
            <p className="mt-0.5 text-sm text-muted-foreground">{meta.join(" · ")}</p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 pt-1 text-muted-foreground">
            {artifact.pinned ? <Icon name="Pin" className="size-4" aria-label="Pinned" /> : null}
            {artifact.rel === "shared" ? <Icon name="UserRound" className="size-4" aria-label="Shared with you" /> : null}
          </div>
        </div>
      </a>
    </li>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="rounded-lg border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
      {children}
    </div>
  );
}

function Tab({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "shrink-0 rounded-full px-3 py-1 text-sm transition-colors",
        active ? "bg-foreground text-background" : "text-muted-foreground hover:bg-state-hover hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

function ArtifactsPage() {
  const navigate = useBbNavigate();
  const now = useNow(60_000);
  const { state, error, refresh, setHost } = useArtifactState();
  const [filter, setFilter] = useState<Filter>({ kind: null, rel: "all", query: "" });

  const artifacts = state?.snapshot?.artifacts ?? [];
  const kinds = useMemo(() => kindsOf(artifacts), [artifacts]);
  const shown = useMemo(() => filterArtifacts(artifacts, filter), [artifacts, filter]);
  const snapshot = state?.snapshot ?? null;
  const refreshing = state?.refreshing ?? false;

  return (
    <div className="h-full min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto box-border w-full max-w-6xl px-4 pb-8 pt-3 md:px-5 md:pt-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="mr-auto text-base font-medium">Claude artifacts</h1>
          <span className="text-xs text-muted-foreground">
            {refreshing ? "Listing…" : snapshot === null ? "" : `Listed ${relativeTime(snapshot.fetchedAt, now)} from`}
          </span>
          {state !== null && state.hosts.length > 1 ? (
            <select
              value={state.hostId ?? ""}
              onChange={(event) => setHost(event.target.value)}
              aria-label="The machine whose Claude Code login lists the artifacts"
              className="rounded-md border border-input bg-background px-2 py-1 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {state.hostId === null ? <option value="">Pick a machine</option> : null}
              {state.hosts.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                  {option.connected ? "" : " (not connected)"}
                </option>
              ))}
            </select>
          ) : snapshot !== null ? (
            <span className="text-xs text-muted-foreground">{snapshot.hostName}</span>
          ) : null}
          <Button variant="ghost" size="sm" onClick={refresh} disabled={state === null || refreshing}>
            <Icon name="ArrowReloadHorizontal" fallback="RotateCcw" className={cn("size-4", refreshing && "animate-spin")} />
            Refresh
          </Button>
          <Button variant="outline" size="sm" onClick={() => navigate.openUrl("https://claude.ai/code/artifacts")}>
            <Icon name="ExternalLink" className="size-4" />
            Open claude.ai
          </Button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
            <Tab active={filter.kind === null} onClick={() => setFilter({ ...filter, kind: null })}>
              All
            </Tab>
            {kinds.map((kind) => (
              <Tab key={kind} active={filter.kind === kind} onClick={() => setFilter({ ...filter, kind })}>
                {kind === "Page" ? "Pages" : kind}
              </Tab>
            ))}
          </div>
          <select
            value={filter.rel}
            onChange={(event) => setFilter({ ...filter, rel: event.target.value as Filter["rel"] })}
            aria-label="Owner"
            className="rounded-md border border-input bg-background px-2 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="all">Mine and shared</option>
            <option value="mine">Mine</option>
            <option value="shared">Shared with me</option>
          </select>
          <input
            type="search"
            value={filter.query}
            onChange={(event) => setFilter({ ...filter, query: event.target.value })}
            placeholder="Search titles"
            aria-label="Search titles"
            className="block w-48 rounded-md border border-input bg-background px-3 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        {[error, state?.lastError ?? null].filter((text): text is string => text !== null).map((text) => (
          <p key={text} role="alert" className="mt-3 text-sm text-destructive">
            {text}
          </p>
        ))}

        <div className="mt-5">
          {state === null ? (
            error === null ? <Notice>Loading…</Notice> : null
          ) : snapshot === null ? (
            <Notice>
              {refreshing
                ? "Listing your artifacts. The first list asks each connected machine, so it can take up to a minute."
                : "There is no list yet. Select Refresh to list your artifacts."}
            </Notice>
          ) : shown.length === 0 ? (
            <Notice>{artifacts.length === 0 ? "This claude.ai account has no artifacts. Pick another machine if a different login owns them." : "No artifact matches the filters."}</Notice>
          ) : (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-x-6 gap-y-7">
              {shown.map((artifact) => (
                <ArtifactCard key={artifact.slug} artifact={artifact} now={now} />
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

export default definePluginApp((app) => {
  app.slots.navPanel({
    id: "claude-artifacts",
    title: "Artifacts",
    icon: "GridView",
    path: "claude-artifacts",
    component: ArtifactsPage,
  });
});
