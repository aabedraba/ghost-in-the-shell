import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { definePluginApp, useBbNavigate, useRpc } from "@get-bb/plugin-sdk/app";
import type { ListResponse, Preview, rpcContract } from "./server";
import { parseDashboardUrl, summaryChips, type Chip, type Dashboard } from "./logic";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

const LIST_POLL_MS = 30_000;
const PREVIEW_POLL_MS = 60_000;

type Theme = "light" | "dark";

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function readTheme(): Theme {
  const root = document.documentElement;
  if (root.classList.contains("dark") || root.dataset.theme === "dark") return "dark";
  if (root.classList.contains("light") || root.dataset.theme === "light") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function useTheme(): Theme {
  const [theme, setTheme] = useState<Theme>(readTheme);
  useEffect(() => {
    const update = () => setTheme(readTheme());
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", update);
    return () => {
      observer.disconnect();
      media.removeEventListener("change", update);
    };
  }, []);
  return theme;
}

function ago(time: number): string {
  const seconds = Math.round((Date.now() - time) / 1000);
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  return `${Math.round(minutes / 60)} h ago`;
}

function useDashboards() {
  const rpc = useRpc<typeof rpcContract>();
  const [list, setList] = useState<ListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    rpc.call("list", null).then(
      (value) => {
        setList(value);
        setError(null);
      },
      (cause: unknown) => setError(errorText(cause)),
    );
  }, [rpc]);
  useEffect(() => {
    load();
    const timer = window.setInterval(load, LIST_POLL_MS);
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);
  return { list, error, reload: load };
}

function Chips({ chips }: { chips: Chip[] }) {
  if (chips.length === 0) return null;
  return (
    <ul className="mt-1.5 flex flex-wrap gap-1">
      {chips.map((chip) => (
        <li
          key={chip.label}
          className="inline-flex max-w-full items-baseline gap-1 rounded-sm bg-muted px-1.5 py-0.5 text-[11px] leading-4 text-muted-foreground"
          title={`${chip.label}: ${chip.value}`}
        >
          <span className="shrink-0 opacity-70">{chip.label}</span>
          <span className="truncate text-foreground/80">{chip.value}</span>
        </li>
      ))}
    </ul>
  );
}

function PreviewImage({
  dashboard,
  theme,
  canRender,
  refreshKey,
}: {
  dashboard: Dashboard;
  theme: Theme;
  canRender: boolean;
  refreshKey: number;
}) {
  const rpc = useRpc<typeof rpcContract>();
  const box = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(false);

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
    if (!visible || !canRender) return;
    let cancelled = false;
    const load = (refresh: boolean) => {
      setLoading(true);
      rpc
        .call("preview", { id: dashboard.id, theme, refresh })
        .then(
          (value) => !cancelled && setPreview(value),
          (cause: unknown) => !cancelled && setPreview({ status: "failed", reason: errorText(cause) }),
        )
        .finally(() => !cancelled && setLoading(false));
    };
    load(refreshKey > 0);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") load(false);
    }, PREVIEW_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [visible, canRender, dashboard.id, theme, refreshKey, rpc]);

  const ready = preview?.status === "ready" ? preview : null;
  return (
    <div ref={box} className="relative aspect-video overflow-hidden border-b border-border bg-muted/40">
      {ready ? (
        <img src={ready.dataUrl} alt={`${dashboard.name}, rendered ${ago(ready.renderedAt)}`} className="size-full object-cover object-top" draggable={false} />
      ) : (
        <div className="flex size-full flex-col items-center justify-center gap-2 px-4 text-center text-xs text-muted-foreground">
          <Icon
            name="ChartLine"
            fallback="Activity"
            className={cn("size-6 text-muted-foreground/60", (loading || (canRender && preview === null)) && "animate-pulse")}
            aria-hidden
          />
          {!canRender ? (
            <span>Add a service account token to see a preview.</span>
          ) : preview === null ? (
            <span>Rendering…</span>
          ) : preview.status === "failed" ? (
            <span className="text-destructive">{preview.reason}</span>
          ) : preview.status === "other-stack" ? (
            <span>The token belongs to another stack, so there is no preview.</span>
          ) : null}
        </div>
      )}
      {ready && loading ? (
        <span className="absolute right-2 top-2 rounded-sm bg-background/80 px-1.5 py-0.5 text-[11px] text-muted-foreground">
          Rendering…
        </span>
      ) : null}
    </div>
  );
}

function DashboardCard({
  dashboard,
  theme,
  canRender,
  refreshKey,
  onRemove,
}: {
  dashboard: Dashboard;
  theme: Theme;
  canRender: boolean;
  refreshKey: number;
  onRemove: () => void;
}) {
  const navigate = useBbNavigate();
  const [confirming, setConfirming] = useState(false);
  const chips = useMemo(() => {
    try {
      return summaryChips(parseDashboardUrl(dashboard.url).params);
    } catch {
      return [];
    }
  }, [dashboard.url]);

  useEffect(() => {
    if (!confirming) return;
    const timer = window.setTimeout(() => setConfirming(false), 4000);
    return () => window.clearTimeout(timer);
  }, [confirming]);

  const open = (event: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; preventDefault: () => void }) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    if (navigate.openUrl(dashboard.url)) event.preventDefault();
  };

  return (
    <li className="group overflow-hidden rounded-lg border border-border bg-card transition-colors hover:border-foreground/30">
      <a href={dashboard.url} onClick={open} className="block focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" title={`Open ${dashboard.name} in Grafana`}>
        <PreviewImage dashboard={dashboard} theme={theme} canRender={canRender} refreshKey={refreshKey} />
      </a>
      <div className="px-3 py-2">
        <div className="flex items-center gap-1.5">
          <a href={dashboard.url} onClick={open} className="min-w-0 flex-1 truncate text-sm font-medium text-foreground hover:underline">
            {dashboard.name}
          </a>
          <button
            type="button"
            onClick={() => {
              if (confirming) onRemove();
              else setConfirming(true);
            }}
            className={cn(
              "shrink-0 rounded-sm px-1.5 py-0.5 text-[11px] transition-opacity",
              confirming
                ? "bg-destructive text-destructive-foreground"
                : "text-muted-foreground opacity-0 hover:bg-state-hover hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100",
            )}
            aria-label={confirming ? `Confirm the removal of ${dashboard.name}` : `Remove ${dashboard.name}`}
          >
            {confirming ? "Confirm" : "Remove"}
          </button>
        </div>
        <Chips chips={chips} />
      </div>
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

function AddForm({ onAdded }: { onAdded: () => void }) {
  const rpc = useRpc<typeof rpcContract>();
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    rpc
      .call("add", { url, name: name.trim() === "" ? undefined : name })
      .then(
        () => {
          setUrl("");
          setName("");
          onAdded();
        },
        (cause: unknown) => setError(errorText(cause)),
      )
      .finally(() => setSaving(false));
  };

  return (
    <form onSubmit={submit} className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="url"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="Paste a dashboard link, with its time range and variables"
          aria-label="Dashboard link"
          spellCheck={false}
          className="block min-w-64 flex-[3] rounded-md border border-input bg-background px-3 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <input
          type="text"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Name (optional)"
          aria-label="Dashboard name"
          className="block min-w-40 flex-1 rounded-md border border-input bg-background px-3 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <Button type="submit" size="sm" disabled={saving || url.trim() === ""}>
          <Icon name="Plus" className="size-4" />
          {saving ? "Adding…" : "Add"}
        </Button>
      </div>
      {error === null ? null : (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}

function TokenForm({ stackUrl, hasToken, onDone }: { stackUrl: string; hasToken: boolean; onDone: () => void }) {
  const rpc = useRpc<typeof rpcContract>();
  const navigate = useBbNavigate();
  const [token, setToken] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const serviceAccounts = `${stackUrl}/org/serviceaccounts`;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    rpc
      .call("setToken", { token })
      .then(
        () => {
          setToken("");
          onDone();
        },
        (cause: unknown) => setError(errorText(cause)),
      )
      .finally(() => setSaving(false));
  };

  const clear = () => {
    setSaving(true);
    rpc
      .call("clearToken", null)
      .then(onDone, (cause: unknown) => setError(errorText(cause)))
      .finally(() => setSaving(false));
  };

  return (
    <form onSubmit={submit} className="mx-auto max-w-lg space-y-3 rounded-lg border border-border bg-card p-5">
      <div className="space-y-1">
        <h2 className="text-base font-medium">Previews</h2>
        <p className="text-sm text-muted-foreground">
          The page renders each dashboard with the Grafana image renderer. That needs a service account token with the
          Viewer role. Create one under{" "}
          <a
            href={serviceAccounts}
            onClick={(event) => {
              if (navigate.openUrl(serviceAccounts)) event.preventDefault();
            }}
            className="text-foreground underline"
          >
            Administration, then Service accounts
          </a>
          .
        </p>
        <p className="text-xs text-muted-foreground">
          bb keeps the token on its server as a secret setting and sends it only to {stackUrl}. Change the stack in the
          plugin settings.
        </p>
      </div>
      <label className="block space-y-1">
        <span className="text-sm font-medium">Service account token</span>
        <input
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={token}
          onChange={(event) => setToken(event.target.value)}
          placeholder="glsa_..."
          className="block w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      </label>
      {error === null ? null : (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        {hasToken ? (
          <Button type="button" variant="ghost" size="sm" onClick={clear} disabled={saving}>
            Remove the token
          </Button>
        ) : null}
        <Button type="button" variant="ghost" size="sm" onClick={onDone} disabled={saving}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={saving || token.trim().length < 8}>
          {saving ? "Checking the token…" : "Save token"}
        </Button>
      </div>
    </form>
  );
}

function GrafanaPage() {
  const rpc = useRpc<typeof rpcContract>();
  const navigate = useBbNavigate();
  const theme = useTheme();
  const { list, error, reload } = useDashboards();
  const [editingToken, setEditingToken] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [actionError, setActionError] = useState<string | null>(null);

  const remove = (id: string) => {
    rpc.call("remove", { id }).then(reload, (cause: unknown) => setActionError(errorText(cause)));
  };

  return (
    <div className="h-full min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto box-border w-full max-w-6xl px-4 pb-6 pt-3 md:px-5 md:pt-4">
        {editingToken && list !== null ? (
          <div className="pt-6">
            <TokenForm
              stackUrl={list.stackUrl}
              hasToken={list.hasToken}
              onDone={() => {
                setEditingToken(false);
                reload();
                setRefreshKey((key) => key + 1);
              }}
            />
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="mr-auto text-base font-medium">Grafana dashboards</h1>
              <Button variant="ghost" size="sm" onClick={() => setRefreshKey((key) => key + 1)} disabled={list === null || !list.hasToken}>
                <Icon name="RefreshCw" className="size-4" />
                Render again
              </Button>
              {list !== null ? (
                <Button variant="outline" size="sm" onClick={() => navigate.openUrl(list.stackUrl)}>
                  <Icon name="ExternalLink" className="size-4" />
                  Open Grafana
                </Button>
              ) : null}
              <Button variant="ghost" size="sm" onClick={() => setEditingToken(true)} disabled={list === null}>
                <Icon name="Key" fallback="Settings" className="size-4" />
                {list?.hasToken ? "Token" : "Add a token"}
              </Button>
            </div>

            <div className="mt-3">
              <AddForm onAdded={reload} />
            </div>

            {error === null ? null : (
              <p role="alert" className="mt-3 text-sm text-destructive">
                {error}
              </p>
            )}
            {actionError === null ? null : (
              <p role="alert" className="mt-3 text-sm text-destructive">
                {actionError}
              </p>
            )}

            <div className="mt-4">
              {list === null ? (
                error === null ? <Notice>Loading the dashboards…</Notice> : null
              ) : list.dashboards.length === 0 ? (
                <Notice>The list is empty. Paste a dashboard link above to add one.</Notice>
              ) : (
                <ul className="grid grid-cols-[repeat(auto-fill,minmax(20rem,1fr))] gap-3">
                  {list.dashboards.map((dashboard) => (
                    <DashboardCard
                      key={dashboard.id}
                      dashboard={dashboard}
                      theme={theme}
                      canRender={list.hasToken}
                      refreshKey={refreshKey}
                      onRemove={() => remove(dashboard.id)}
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
    id: "grafana",
    title: "Grafana",
    icon: "ChartLine",
    path: "grafana",
    component: GrafanaPage,
  });
});
