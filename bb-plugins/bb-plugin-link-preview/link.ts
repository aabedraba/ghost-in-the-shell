export type LinkTarget =
  | { kind: 'web'; url: URL }
  | { kind: 'bb'; url: URL; threadId: string | null }
  | { kind: 'email'; address: string }
  | { kind: 'other'; scheme: string; href: string };

export function classifyHref(href: string, appOrigin: string, text: string): LinkTarget | null {
  let url: URL;
  try {
    url = new URL(href, appOrigin);
  } catch {
    return null;
  }
  if (url.protocol === 'javascript:') return null;
  if (url.origin === appOrigin) {
    if (!/^(?:https?:\/\/|\/)|\bthr_[A-Za-z0-9]+/.test(text.trim())) return null;
    const threadId = /(?:^|\/)(thr_[A-Za-z0-9]+)(?:\/|$)/.exec(url.pathname)?.[1] ?? null;
    return { kind: 'bb', url, threadId };
  }
  if (url.protocol === 'https:' || url.protocol === 'http:') return { kind: 'web', url };
  if (url.protocol === 'mailto:') return { kind: 'email', address: decodeURIComponent(url.pathname) };
  return { kind: 'other', scheme: url.protocol.slice(0, -1), href: url.href };
}

const FILE_EXTENSIONS = new Set(
  'md mdx txt ts tsx js jsx mjs cjs json jsonc yml yaml toml lock html htm css scss py rs go rb sh zsh bash sql c h cc cpp hpp java kt swift pl php lua csv log pdf png jpg jpeg gif svg webp zip gz tar mov mp4 env ini cfg conf'.split(' '),
);

function bareHost(host: string): string {
  return host.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
}

export function textHostMismatch(text: string, target: URL): string | null {
  const shown = text.trim();
  const match = /^(?:[a-z][a-z0-9+.-]*:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?::\d+)?(?:[/?#]\S*)?$/i.exec(shown);
  if (!match) return null;
  const explicit = /^[a-z][a-z0-9+.-]*:\/\//i.test(shown) || /^www\./i.test(shown);
  const lastLabel = match[1]!.split('.').pop()!.toLowerCase();
  if (!explicit && FILE_EXTENSIONS.has(lastLabel)) return null;
  const shownHost = bareHost(match[1]!);
  const realHost = bareHost(target.hostname);
  if (shownHost === realHost || realHost.endsWith(`.${shownHost}`)) return null;
  return shownHost;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

export function shortUrl(url: URL): string {
  const path = url.pathname === '/' ? '' : decodeSafe(url.pathname);
  return `${url.host}${path}${url.search}${url.hash}`;
}

function decodeSafe(text: string): string {
  try {
    return decodeURI(text);
  } catch {
    return text;
  }
}
