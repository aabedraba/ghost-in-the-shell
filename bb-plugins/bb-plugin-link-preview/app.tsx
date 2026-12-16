import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import {
  definePluginApp,
  experimental_Icon as Icon,
  experimental_useSidebarThreads as useSidebarThreads,
  useRpc,
} from '@get-bb/plugin-sdk/app';
import type { Preview, rpcContract } from './server';
import { usePortalScopeProps } from './portal-scope';
import { classifyHref, formatBytes, shortUrl, textHostMismatch, type LinkTarget } from './link';

const OPEN_DELAY_MS = 450;
const CLOSE_DELAY_MS = 200;
const CARD_WIDTH = 360;
const GAP = 8;
const CARD_ATTR = 'data-bb-link-preview';

type Hovered = { anchor: HTMLAnchorElement; target: LinkTarget; text: string };

function anchorIn(event: Event): HTMLAnchorElement | null {
  for (const node of event.composedPath()) {
    if (node instanceof HTMLElement && node.hasAttribute(CARD_ATTR)) return null;
    if (node instanceof HTMLAnchorElement && node.getAttribute('href')) return node;
  }
  return null;
}

function inCard(event: Event): boolean {
  return event.composedPath().some((node) => node instanceof HTMLElement && node.hasAttribute(CARD_ATTR));
}

function useHoveredLink() {
  const [hovered, setHovered] = useState<Hovered | null>(null);
  const [repositionTick, setRepositionTick] = useState(0);
  const current = useRef<HTMLAnchorElement | null>(null);

  useEffect(() => {
    let openTimer: ReturnType<typeof setTimeout> | undefined;
    let closeTimer: ReturnType<typeof setTimeout> | undefined;
    const pointer = { x: -1, y: -1 };

    const close = () => {
      clearTimeout(openTimer);
      clearTimeout(closeTimer);
      current.current = null;
      setHovered(null);
    };
    const scheduleClose = () => {
      clearTimeout(openTimer);
      clearTimeout(closeTimer);
      closeTimer = setTimeout(close, CLOSE_DELAY_MS);
    };

    const onMove = (event: PointerEvent) => {
      pointer.x = event.clientX;
      pointer.y = event.clientY;
    };
    const onOver = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      onMove(event);
      if (inCard(event)) {
        clearTimeout(closeTimer);
        return;
      }
      const anchor = anchorIn(event);
      if (!anchor) {
        if (current.current) scheduleClose();
        return;
      }
      clearTimeout(closeTimer);
      if (anchor === current.current) return;
      const text = anchor.textContent ?? '';
      const target = classifyHref(anchor.getAttribute('href')!, window.location.origin, text);
      clearTimeout(openTimer);
      if (!target) {
        if (current.current) scheduleClose();
        return;
      }
      current.current = anchor;
      openTimer = setTimeout(() => setHovered({ anchor, target, text }), OPEN_DELAY_MS);
    };
    const onLeaveWindow = (event: PointerEvent) => {
      if (event.relatedTarget === null) scheduleClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    const onScroll = (event: Event) => {
      const anchor = current.current;
      if (!anchor || inCard(event)) return;
      const card = document.querySelector(`[${CARD_ATTR}]`);
      if (card && under(card, pointer.x, pointer.y)) return;
      if (!anchor.isConnected || !under(anchor, pointer.x, pointer.y)) close();
      else setRepositionTick((n) => n + 1);
    };
    const onDown = (event: PointerEvent) => {
      if (!inCard(event)) close();
    };

    document.addEventListener('pointermove', onMove, true);
    document.addEventListener('pointerover', onOver, true);
    document.addEventListener('pointerout', onLeaveWindow, true);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('scroll', onScroll, true);
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('blur', close);
    return () => {
      clearTimeout(openTimer);
      clearTimeout(closeTimer);
      document.removeEventListener('pointermove', onMove, true);
      document.removeEventListener('pointerover', onOver, true);
      document.removeEventListener('pointerout', onLeaveWindow, true);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('scroll', onScroll, true);
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('blur', close);
    };
  }, []);

  return { hovered, repositionTick };
}

function under(element: Element, x: number, y: number): boolean {
  return Array.from(element.getClientRects()).some(
    (rect) => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom,
  );
}

function usePosition(anchor: HTMLAnchorElement, card: RefObject<HTMLDivElement | null>, size: number, tick: number) {
  const [style, setStyle] = useState<CSSProperties>({ visibility: 'hidden', top: 0, left: 0 });
  useLayoutEffect(() => {
    const element = card.current;
    if (!element) return;
    const rects = Array.from(anchor.getClientRects());
    const rect = rects[0] ?? anchor.getBoundingClientRect();
    const width = Math.min(CARD_WIDTH, window.innerWidth - 2 * GAP);
    const height = element.offsetHeight;
    const left = Math.max(GAP, Math.min(rect.left, window.innerWidth - width - GAP));
    const last = rects[rects.length - 1] ?? rect;
    const below = last.bottom + GAP;
    const top =
      below + height <= window.innerHeight - GAP || rect.top - GAP - height < GAP
        ? Math.min(below, window.innerHeight - height - GAP)
        : rect.top - GAP - height;
    setStyle({ top: Math.max(GAP, top), left, width });
  }, [anchor, card, size, tick]);
  return style;
}

function Row({ icon, children, tone }: { icon: string; children: ReactNode; tone?: 'warn' | 'muted' }) {
  const color = tone === 'warn' ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground';
  return (
    <div className={`flex items-start gap-1.5 text-xs ${color}`}>
      <Icon name={icon} className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1 break-words">{children}</div>
    </div>
  );
}

function UrlText({ url }: { url: URL }) {
  return <div className="line-clamp-2 break-all font-mono text-[11px] text-muted-foreground">{url.href}</div>;
}

function WebPreview({ url, text }: { url: URL; text: string }) {
  const rpc = useRpc<typeof rpcContract>();
  const [state, setState] = useState<{ url: string; preview: Preview | null; error: string | null }>({
    url: url.href,
    preview: null,
    error: null,
  });
  useEffect(() => {
    let cancelled = false;
    setState({ url: url.href, preview: null, error: null });
    rpc.call('preview', { url: url.href }).then(
      (preview) => !cancelled && setState({ url: url.href, preview, error: null }),
      (cause: unknown) =>
        !cancelled && setState({ url: url.href, preview: null, error: cause instanceof Error ? cause.message : String(cause) }),
    );
    return () => {
      cancelled = true;
    };
  }, [rpc, url.href]);

  const preview = state.url === url.href ? state.preview : null;
  const final = preview && preview.finalUrl !== url.href ? new URL(preview.finalUrl) : null;
  const shownHost = textHostMismatch(text, final ?? url);
  const loading = preview === null && state.error === null;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Icon name={url.protocol === 'https:' ? 'Lock' : 'LockOpen'} className="size-3 shrink-0" aria-hidden />
            <span className="truncate">{preview?.siteName ?? url.host}</span>
          </div>
          {loading ? (
            <div className="flex flex-col gap-1.5 py-0.5" aria-label="Loading preview">
              <div className="h-3.5 w-3/4 animate-pulse rounded bg-muted" />
              <div className="h-3 w-full animate-pulse rounded bg-muted" />
            </div>
          ) : preview?.title ? (
            <div className="line-clamp-2 text-sm font-medium text-foreground">{preview.title}</div>
          ) : null}
          {preview?.description ? (
            <div className="line-clamp-3 text-xs text-muted-foreground">{preview.description}</div>
          ) : null}
        </div>
        {preview?.image ? (
          <img src={preview.image} alt="" className="size-16 shrink-0 rounded-md border border-border object-cover" />
        ) : null}
      </div>
      <UrlText url={url} />
      {url.protocol === 'http:' ? <Row icon="ShieldAlert" tone="warn">The connection to this site is not encrypted.</Row> : null}
      {shownHost ? (
        <Row icon="TriangleAlert" tone="warn">
          The link text shows {shownHost}, but the link goes to {(final ?? url).hostname}.
        </Row>
      ) : null}
      {final ? (
        <Row icon="CornerDownRight">
          Redirects to <span className="break-all font-mono text-[11px] text-foreground">{shortUrl(final)}</span>
          {preview && preview.redirects.length > 1 ? ` (${preview.redirects.length} steps)` : null}
        </Row>
      ) : null}
      {preview?.status && preview.status >= 400 ? (
        <Row icon="CircleAlert" tone="warn">
          The site answers with status {preview.status}. The page can be private, or it does not exist.
        </Row>
      ) : null}
      {preview?.contentType && !/html|xml/i.test(preview.contentType) ? (
        <Row icon="File">
          {preview.contentType}
          {preview.sizeBytes !== null ? `, ${formatBytes(preview.sizeBytes)}` : null}
        </Row>
      ) : null}
      {preview?.notFetched ? <Row icon="Info">{preview.notFetched}</Row> : null}
      {preview?.error ? <Row icon="CircleAlert">{preview.error}</Row> : null}
      {state.error ? <Row icon="CircleAlert">Could not load the preview: {state.error}</Row> : null}
    </div>
  );
}

function BbPreview({ url, threadId }: { url: URL; threadId: string | null }) {
  const { threads, projects } = useSidebarThreads();
  const thread = threadId ? threads.find((entry) => entry.id === threadId) : undefined;
  const project = thread ? projects.find((entry) => entry.id === thread.projectId) : undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon name={thread ? 'MessageSquare' : 'AppWindow'} className="size-3 shrink-0" aria-hidden />
        <span>{thread ? 'Thread in bb' : 'Page in bb'}</span>
      </div>
      {thread ? (
        <div className="line-clamp-2 text-sm font-medium text-foreground">{thread.displayTitle}</div>
      ) : null}
      {project ? <div className="text-xs text-muted-foreground">{project.name}</div> : null}
      <div className="break-all font-mono text-[11px] text-muted-foreground">
        {decodeURI(url.pathname)}
        {url.search}
        {url.hash}
      </div>
    </div>
  );
}


function Content({ hovered }: { hovered: Hovered }) {
  const { target, text } = hovered;
  switch (target.kind) {
    case 'web':
      return <WebPreview url={target.url} text={text} />;
    case 'bb':
      return <BbPreview url={target.url} threadId={target.threadId} />;
    case 'email':
      return (
        <Row icon="Mail">
          Sends an email to <span className="font-mono text-foreground">{target.address}</span>
        </Row>
      );
    case 'other':
      return (
        <div className="flex flex-col gap-1.5">
          <Row icon="ExternalLink">Opens a {target.scheme} link in another app.</Row>
          <div className="line-clamp-3 break-all font-mono text-[11px] text-muted-foreground">{target.href}</div>
        </div>
      );
  }
}

function Card({ hovered, repositionTick }: { hovered: Hovered; repositionTick: number }) {
  const card = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(0);
  useEffect(() => {
    const element = card.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setSize(element.offsetHeight));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const style = usePosition(hovered.anchor, card, size, repositionTick);
  const scope = usePortalScopeProps();
  return (
    <div
      ref={card}
      {...scope}
      {...{ [CARD_ATTR]: '' }}
      role="tooltip"
      style={{ position: 'fixed', zIndex: 2147483000, ...style }}
      className="rounded-lg border border-border bg-popover p-3 text-popover-foreground shadow-lg"
    >
      <Content hovered={hovered} />
    </div>
  );
}

function LinkPreviewOverlay() {
  const { hovered, repositionTick } = useHoveredLink();
  if (!hovered || !hovered.anchor.isConnected) return null;
  return createPortal(
    <Card key={hovered.anchor.href} hovered={hovered} repositionTick={repositionTick} />,
    document.body,
  );
}

export default definePluginApp((app) => {
  app.slots.experimental_appOverlay({ id: 'link-preview', component: LinkPreviewOverlay });
});
