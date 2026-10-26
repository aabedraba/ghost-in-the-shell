import { useCallback, useEffect, useState } from 'react';
import {
  definePluginApp,
  experimental_Icon as Icon,
  UrlLink,
  useBbNavigate,
  useSdk,
  type PluginFileOpenerProps,
} from '@get-bb/plugin-sdk/app';
import { EXTENSIONS, HOST_PREVIEW_TTL_MS, pageTarget, previewUrl } from './logic';

type State =
  | { status: 'opening' }
  | { status: 'opened'; url: string; expiresAtMs: number | null }
  | { status: 'blocked'; url: string; expiresAtMs: number | null }
  | { status: 'error'; message: string };

// bb mounts the opener more than once for one open request, and each mount
// that calls openUrl adds a Browser tab. All mounts of the same file in this
// window share lastAutoOpen, so that only the first mount opens a tab.
const AUTO_OPEN_WINDOW_MS = 5_000;
const lastAutoOpen = new Map<string, number>();

function claimAutoOpen(key: string): boolean {
  const now = Date.now();
  const last = lastAutoOpen.get(key);
  if (last !== undefined && now - last < AUTO_OPEN_WINDOW_MS) return false;
  lastAutoOpen.set(key, now);
  return true;
}

const BUTTON_CLASS =
  'inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-3 text-sm ' +
  'text-foreground hover:bg-accent disabled:pointer-events-none disabled:opacity-50';

function OpenInBrowser({ path, source, Original }: PluginFileOpenerProps) {
  const sdk = useSdk();
  const navigate = useBbNavigate();
  const [state, setState] = useState<State>({ status: 'opening' });
  const [showSource, setShowSource] = useState(false);
  const { kind, threadId, environmentId, experimental_hostId: hostId } = source;
  const fileKey = JSON.stringify([kind, threadId, environmentId, hostId ?? null, path]);

  const open = useCallback(
    async ({ launch, isCancelled }: { launch: boolean; isCancelled: () => boolean }) => {
      setState({ status: 'opening' });
      try {
        const target = pageTarget(path, { kind, threadId, environmentId });
        if (!target) throw new Error(`bb gave no location for ${path}.`);
        let route: string;
        let expiresAtMs: number | null = null;
        if (target.kind === 'route') {
          route = target.route;
        } else {
          const preview = await sdk.files.createPreview({
            hostId: hostId ?? (await hostOfThread(sdk, threadId, environmentId)),
            rootPath: target.rootPath,
            ttlMs: HOST_PREVIEW_TTL_MS,
          });
          route = previewUrl(preview.baseUrl, target.name);
          expiresAtMs = preview.expiresAtMs;
        }
        if (isCancelled()) return;
        // An origin-relative route keeps the address on the server that serves this page,
        // so a local bb opens it on 127.0.0.1 and needs no bb connect address.
        const url = new URL(route, window.location.href).href;
        const opened = !launch || navigate.openUrl(url);
        setState({ status: opened ? 'opened' : 'blocked', url, expiresAtMs });
      } catch (cause) {
        if (!isCancelled()) setState({ status: 'error', message: cause instanceof Error ? cause.message : String(cause) });
      }
    },
    // Do not add sdk or navigate: bb does not promise a stable identity for them,
    // and each rerun of the effect below opens one more Browser tab.
    [fileKey],
  );

  useEffect(() => {
    let cancelled = false;
    void open({ launch: claimAutoOpen(fileKey), isCancelled: () => cancelled });
    return () => {
      cancelled = true;
    };
  }, [open, fileKey]);

  const name = path.slice(path.lastIndexOf('/') + 1);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-col gap-3 border-b border-border px-4 py-4 text-sm">
        <div className="flex items-center gap-2">
          <Icon name="Globe" className="size-4 text-muted-foreground" />
          <span className="min-w-0 truncate font-medium">{name}</span>
        </div>
        <Status state={state} />
        <div className="flex flex-wrap gap-2">
          <button type="button" className={BUTTON_CLASS} disabled={state.status === 'opening'} onClick={() => void open({ launch: true, isCancelled: () => false })}>
            <Icon name="ExternalLink" className="size-4" />
            Open in browser
          </button>
          <button type="button" className={BUTTON_CLASS} onClick={() => setShowSource(value => !value)}>
            <Icon name="Code" className="size-4" />
            {showSource ? 'Hide source' : 'Show source'}
          </button>
        </div>
      </div>
      {showSource ? (
        <div className="min-h-0 flex-1">
          <Original />
        </div>
      ) : null}
    </div>
  );
}

async function hostOfThread(
  sdk: ReturnType<typeof useSdk>,
  threadId: string | null,
  environmentId: string | null,
): Promise<string | undefined> {
  const envId = environmentId ?? (threadId ? (await sdk.threads.get({ threadId })).environmentId : null);
  return envId ? (await sdk.environments.get({ environmentId: envId })).hostId : undefined;
}

function Status({ state }: { state: State }) {
  switch (state.status) {
    case 'opening':
      return <p className="text-muted-foreground">The plugin opens the page in the browser.</p>;
    case 'error':
      return (
        <p role="alert" className="text-destructive-text">
          Cannot open the page. {state.message}
        </p>
      );
    case 'opened':
    case 'blocked':
      return (
        <div className="flex flex-col gap-1 text-muted-foreground">
          <p>
            {state.status === 'opened'
              ? 'The page is open in the browser.'
              : 'This window cannot open the browser. Open the link instead.'}
          </p>
          <UrlLink href={state.url} className="truncate font-mono text-xs underline">
            {state.url}
          </UrlLink>
          {state.expiresAtMs === null ? null : (
            <p className="text-xs">
              This link expires at{new Date(state.expiresAtMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.
              To get a new link, click Open in browser.
            </p>
          )}
        </div>
      );
  }
}

export default definePluginApp(app => {
  app.slots.fileOpener({
    id: 'browser',
    title: 'Browser',
    extensions: EXTENSIONS,
    component: OpenInBrowser,
  });
});
