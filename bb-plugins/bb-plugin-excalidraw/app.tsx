import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { definePluginApp, useBbNavigate, useRpc } from "@get-bb/plugin-sdk/app";
import type { LibraryResponse, rpcContract } from "./server";
import type { CollectionRow, SceneRow } from "./logic";
import { APP_ORIGIN } from "./urls";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

const COLLECTION_KEY = "excalidraw:collection";
const POLL_MS = 120_000;

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // A private window can refuse storage. The filter then resets on reload.
  }
}

function ago(iso: string | null): string {
  const time = Date.parse(iso ?? "");
  if (Number.isNaN(time)) return "";
  const minutes = Math.round((Date.now() - time) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} d ago`;
  return new Date(time).toLocaleDateString();
}

function useLibrary() {
  const rpc = useRpc<typeof rpcContract>();
  const [library, setLibrary] = useState<LibraryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(
    (refresh: boolean) => {
      setLoading(true);
      rpc
        .call("library", { refresh })
        .then(
          (value) => {
            setLibrary(value);
            setError(null);
          },
          (cause: unknown) => setError(errorText(cause)),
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
  return { library, error, loading, reload: load };
}

function Preview({ scene }: { scene: SceneRow }) {
  const rpc = useRpc<typeof rpcContract>();
  const box = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [dataUrl, setDataUrl] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    const node = box.current;
    if (node === null) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "200px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || !scene.hasPreview) return;
    let cancelled = false;
    rpc.call("preview", { sceneId: scene.id }).then(
      ({ dataUrl }) => !cancelled && setDataUrl(dataUrl),
      () => !cancelled && setDataUrl(null),
    );
    return () => {
      cancelled = true;
    };
  }, [visible, scene.id, scene.updated, scene.hasPreview, rpc]);

  return (
    <div
      ref={box}
      className="relative flex aspect-[4/3] items-center justify-center overflow-hidden border-b border-border bg-muted/40"
      style={scene.previewBackground && dataUrl ? { backgroundColor: scene.previewBackground } : undefined}
    >
      {dataUrl ? (
        <img src={dataUrl} alt="" className="size-full object-contain p-2" draggable={false} />
      ) : (
        <Icon
          name="PenTool"
          fallback="Image"
          className={cn("size-6 text-muted-foreground/60", dataUrl === undefined && scene.hasPreview && "animate-pulse")}
          aria-hidden
        />
      )}
    </div>
  );
}

function SceneCard({ scene, collection }: { scene: SceneRow; collection: CollectionRow | undefined }) {
  const navigate = useBbNavigate();
  return (
    <li>
      <a
        href={scene.url}
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey) return;
          if (navigate.openUrl(scene.url)) event.preventDefault();
        }}
        className="group block overflow-hidden rounded-lg border border-border bg-card transition-colors hover:border-foreground/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        title={`Open ${scene.name} in Excalidraw+`}
      >
        <Preview scene={scene} />
        <div className="px-3 py-2">
          <div className="flex items-center gap-1.5">
            {scene.pinned ? (
              <Icon name="Pin" fallback="Star" className="size-3.5 shrink-0 text-muted-foreground" aria-label="Pinned" />
            ) : null}
            <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground group-hover:underline">
              {scene.name}
            </span>
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            {collection ? (
              <span className="min-w-0 truncate">
                {collection.emoji ? `${collection.emoji} ` : ""}
                {collection.name}
              </span>
            ) : null}
            {collection && scene.updated ? <span aria-hidden="true">·</span> : null}
            {scene.updated ? <span className="shrink-0">{ago(scene.updated)}</span> : null}
          </div>
        </div>
      </a>
    </li>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
      {children}
    </div>
  );
}

function ApiKeyForm({ onSaved, onCancel }: { onSaved: () => void; onCancel?: () => void }) {
  const rpc = useRpc<typeof rpcContract>();
  const navigate = useBbNavigate();
  const [apiKey, setApiKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    rpc
      .call("setApiKey", { apiKey })
      .then(
        () => {
          setApiKey("");
          onSaved();
        },
        (cause: unknown) => setError(errorText(cause)),
      )
      .finally(() => setSaving(false));
  };

  return (
    <form onSubmit={submit} className="mx-auto max-w-lg space-y-3 rounded-lg border border-border bg-card p-5">
      <div className="space-y-1">
        <h2 className="text-base font-medium">Connect Excalidraw+</h2>
        <p className="text-sm text-muted-foreground">
          Create a personal API key in{" "}
          <a
            href={APP_ORIGIN}
            onClick={(event) => {
              if (navigate.openUrl(APP_ORIGIN)) event.preventDefault();
            }}
            className="text-foreground underline"
          >
            Excalidraw+
          </a>{" "}
          under workspace settings, then API keys. Give it read access. If you cannot create a personal key, ask a
          workspace admin to allow personal keys.
        </p>
        <p className="text-xs text-muted-foreground">bb keeps the key on its server as a secret setting.</p>
      </div>
      <label className="block space-y-1">
        <span className="text-sm font-medium">API key</span>
        <input
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={apiKey}
          onChange={(event) => setApiKey(event.target.value)}
          placeholder="sk-..."
          className="block w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      </label>
      {error === null ? null : (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        {onCancel ? (
          <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" size="sm" disabled={saving || apiKey.trim().length < 8}>
          {saving ? "Checking the key…" : "Save key"}
        </Button>
      </div>
    </form>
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

function ExcalidrawPage() {
  const rpc = useRpc<typeof rpcContract>();
  const navigate = useBbNavigate();
  const { library, error, loading, reload } = useLibrary();
  const [query, setQuery] = useState("");
  const [collectionId, setCollectionId] = useState<string | null>(() => readStored(COLLECTION_KEY));
  const [changingKey, setChangingKey] = useState(false);

  const selectCollection = (id: string | null) => {
    setCollectionId(id);
    writeStored(COLLECTION_KEY, id);
  };

  const ready = library?.status === "ready" ? library : null;
  const collections = useMemo(() => new Map((ready?.collections ?? []).map((c) => [c.id, c])), [ready]);
  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const scene of ready?.scenes ?? []) {
      if (scene.collectionId !== null) map.set(scene.collectionId, (map.get(scene.collectionId) ?? 0) + 1);
    }
    return map;
  }, [ready]);
  const selected = collectionId !== null && collections.has(collectionId) ? collectionId : null;
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const visible = (ready?.scenes ?? []).filter(
    (scene) =>
      (selected === null || scene.collectionId === selected) &&
      words.every((word) => scene.name.toLowerCase().includes(word)),
  );

  const disconnect = () => {
    void rpc.call("clearApiKey", null).then(() => reload(false), () => {});
  };

  return (
    <div className="h-full min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto box-border w-full max-w-6xl px-4 pb-6 pt-3 md:px-5 md:pt-4">
        {library?.status === "needs-key" || changingKey ? (
          <div className="pt-6">
            <ApiKeyForm
              onSaved={() => {
                setChangingKey(false);
                reload(true);
              }}
              onCancel={changingKey && library?.status === "ready" ? () => setChangingKey(false) : undefined}
            />
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-48 flex-1">
                <Icon
                  name="Search"
                  className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden
                />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search scenes"
                  aria-label="Search scenes"
                  className="block w-full rounded-md border border-input bg-background py-1.5 pl-8 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>
              <Button variant="ghost" size="sm" onClick={() => reload(true)} disabled={loading}>
                <Icon name="RefreshCw" className={cn("size-4", loading && "animate-spin")} />
                Refresh
              </Button>
              <Button variant="outline" size="sm" onClick={() => navigate.openUrl(APP_ORIGIN)}>
                <Icon name="ExternalLink" className="size-4" />
                Open Excalidraw+
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setChangingKey(true)}>
                <Icon name="Key" fallback="Settings" className="size-4" />
                API key
              </Button>
            </div>

            {ready !== null && ready.collections.length > 1 ? (
              <div role="group" aria-label="Filter by collection" className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
                <FilterChip pressed={selected === null} count={ready.scenes.length} onClick={() => selectCollection(null)}>
                  All scenes
                </FilterChip>
                {ready.collections
                  .filter((collection) => (counts.get(collection.id) ?? 0) > 0)
                  .map((collection) => (
                    <FilterChip
                      key={collection.id}
                      pressed={selected === collection.id}
                      count={counts.get(collection.id) ?? 0}
                      onClick={() => selectCollection(collection.id)}
                    >
                      {collection.emoji ? <span aria-hidden="true">{collection.emoji}</span> : null}
                      {collection.name}
                    </FilterChip>
                  ))}
              </div>
            ) : null}

            {error === null ? null : (
              <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 text-sm text-destructive">
                <span className="min-w-0 flex-1">{error}</span>
                <Button variant="outline" size="sm" onClick={() => setChangingKey(true)}>
                  Change the key
                </Button>
                <Button variant="ghost" size="sm" onClick={disconnect}>
                  Remove the key
                </Button>
              </div>
            )}
            {ready?.truncated ? (
              <p role="status" className="mt-3 text-sm text-amber-600 dark:text-amber-400">
                The workspace has more scenes than this page loads. Use the search in Excalidraw+ to find the others.
              </p>
            ) : null}

            <div className="mt-4">
              {ready === null ? (
                error === null ? <Notice>Loading your scenes…</Notice> : null
              ) : ready.scenes.length === 0 ? (
                <Notice>Your Excalidraw+ workspace has no scenes that this key can read.</Notice>
              ) : visible.length === 0 ? (
                <Notice>No scene matches the search.</Notice>
              ) : (
                <ul className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-3">
                  {visible.map((scene) => (
                    <SceneCard
                      key={scene.id}
                      scene={scene}
                      collection={scene.collectionId === null ? undefined : collections.get(scene.collectionId)}
                    />
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default definePluginApp((app) => {
  app.slots.navPanel({
    id: "excalidraw",
    title: "Excalidraw",
    icon: "PenTool",
    path: "excalidraw",
    component: ExcalidrawPage,
  });
});
