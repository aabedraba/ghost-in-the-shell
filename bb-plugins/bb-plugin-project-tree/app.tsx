import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import {
  definePluginApp,
  experimental_FileLink as FileLink,
  experimental_usePluginId,
  useSdk,
} from "@get-bb/plugin-sdk/app";
import { buildTree, type TreeNode } from "./logic";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

// The listing is one request, so a limit keeps a very large checkout from
// freezing the panel. The tab says so when it reaches the limit.
const PATH_LIMIT = 20_000;
const INDENT_PX = 12;

type Listing =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "no-environment" }
  | { status: "ready"; environmentId: string; tree: TreeNode[]; truncated: boolean };

function useListing(threadId: string) {
  const sdk = useSdk();
  const [listing, setListing] = useState<Listing>({ status: "loading" });
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((value) => value + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    (async () => {
      const thread = await sdk.threads.get({ threadId, signal });
      if (thread.environmentId === null) return { status: "no-environment" } as const;
      const result = await sdk.environments.paths({
        environmentId: thread.environmentId,
        includeDirectories: "true",
        includeFiles: "true",
        limit: String(PATH_LIMIT),
        signal,
      });
      return {
        status: "ready",
        environmentId: thread.environmentId,
        tree: buildTree(result.paths),
        truncated: result.truncated,
      } as const;
    })().then(
      (next) => {
        if (!signal.aborted) setListing(next);
      },
      (cause: unknown) => {
        if (signal.aborted) return;
        setListing({ status: "error", message: cause instanceof Error ? cause.message : String(cause) });
      },
    );
    return () => controller.abort();
  }, [sdk, threadId, version]);

  // Agents change files while the tab is in the background, so read the tree
  // again each time the window comes back into view.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  return { listing, refresh };
}

// The panel unmounts the tab when another tab is selected, so the open
// directories live in localStorage to survive the switch.
function useExpanded(environmentId: string | null) {
  const pluginId = experimental_usePluginId();
  const key = environmentId === null ? null : `${pluginId}:expanded:${environmentId}`;
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    if (key === null) return;
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
      setExpanded(new Set(Array.isArray(stored) ? stored.filter((item) => typeof item === "string") : []));
    } catch {
      setExpanded(new Set());
    }
  }, [key]);

  const update = useCallback(
    (next: Set<string>) => {
      setExpanded(next);
      if (key !== null) localStorage.setItem(key, JSON.stringify([...next]));
    },
    [key],
  );

  const toggle = useCallback(
    (path: string) => {
      const next = new Set(expanded);
      if (!next.delete(path)) next.add(path);
      update(next);
    },
    [expanded, update],
  );

  return { expanded, toggle, collapseAll: () => update(new Set()) };
}

const ROW = "flex w-full min-w-0 items-center gap-1.5 rounded-sm py-0.5 pr-2 text-left text-[13px] leading-5 hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

function TreeRows({
  nodes,
  depth,
  environmentId,
  expanded,
  toggle,
}: {
  nodes: TreeNode[];
  depth: number;
  environmentId: string;
  expanded: ReadonlySet<string>;
  toggle: (path: string) => void;
}) {
  return (
    <ul role={depth === 0 ? "tree" : "group"} className="min-w-0">
      {nodes.map((node) => {
        const indent = { paddingLeft: 4 + depth * INDENT_PX };
        if (node.kind === "file") {
          return (
            <li key={node.path} role="treeitem" className="min-w-0">
              <FileLink
                target={{ kind: "workspace", environmentId, path: node.path }}
                className={cn(ROW, "text-foreground no-underline")}
                style={indent}
                title={node.path}
              >
                <span className="size-3.5 shrink-0" aria-hidden="true" />
                <Icon name="File" className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                <span className="truncate">{node.name}</span>
              </FileLink>
            </li>
          );
        }
        const open = expanded.has(node.path);
        return (
          <li key={node.path} role="treeitem" aria-expanded={open} className="min-w-0">
            <button type="button" className={ROW} style={indent} title={node.path} onClick={() => toggle(node.path)}>
              <Icon
                name={open ? "ChevronDown" : "ChevronRight"}
                className="size-3.5 shrink-0 text-muted-foreground"
                aria-hidden
              />
              <Icon name={open ? "FolderOpen" : "Folder"} fallback="Folder" className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <span className="truncate">{node.name}</span>
            </button>
            {open ? (
              <TreeRows
                nodes={node.children}
                depth={depth + 1}
                environmentId={environmentId}
                expanded={expanded}
                toggle={toggle}
              />
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function Notice({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "error" }) {
  return (
    <p role={tone === "error" ? "alert" : "status"} className={cn("px-3 py-2 text-sm", tone === "error" ? "text-destructive" : "text-muted-foreground")}>
      {children}
    </p>
  );
}

function HeaderButton({ label, icon, onClick }: { label: string; icon: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="inline-flex size-6 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
    >
      <Icon name={icon} className="size-3.5" aria-hidden />
    </button>
  );
}

function ProjectTreeTab({ threadId }: { threadId: string }) {
  const { listing, refresh } = useListing(threadId);
  const environmentId = listing.status === "ready" ? listing.environmentId : null;
  const { expanded, toggle, collapseAll } = useExpanded(environmentId);

  const body = useMemo(() => {
    switch (listing.status) {
      case "loading":
        return <Notice>Loading the project tree…</Notice>;
      case "error":
        return <Notice tone="error">Could not read the project tree: {listing.message}</Notice>;
      case "no-environment":
        return <Notice>This thread has no environment, so there are no files to show.</Notice>;
      case "ready":
        return listing.tree.length === 0 ? (
          <Notice>The project has no files.</Notice>
        ) : (
          <>
            {listing.truncated ? (
              <Notice>The project has more than {PATH_LIMIT.toLocaleString()} paths. The tree shows the first {PATH_LIMIT.toLocaleString()}.</Notice>
            ) : null}
            <TreeRows nodes={listing.tree} depth={0} environmentId={listing.environmentId} expanded={expanded} toggle={toggle} />
          </>
        );
    }
  }, [listing, expanded, toggle]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center justify-end gap-0.5 border-b border-border px-2 py-1">
        <HeaderButton label="Collapse all" icon="ChevronsUp" onClick={collapseAll} />
        <HeaderButton label="Refresh" icon="ArrowReloadHorizontal" onClick={refresh} />
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-1 py-1">{body}</div>
    </div>
  );
}

export default definePluginApp((app) => {
  app.slots.experimental_tab({
    context: { kind: "thread" },
    availability: "action",
    id: "project-tree",
    title: "Project tree",
    icon: "FolderOpen",
    tooltip: "Browse the files in this thread's environment",
    layout: "flush",
    component: ProjectTreeTab,
  });
});
