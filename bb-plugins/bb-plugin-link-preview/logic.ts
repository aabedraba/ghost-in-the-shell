import { isIP } from 'node:net';

export type PageMeta = {
  title: string | null;
  description: string | null;
  siteName: string | null;
  imageUrl: string | null;
};

const MAX_TEXT = 300;

export function isPublicAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return isPublicV4(ip);
  if (family !== 6) return false;
  const lower = ip.toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
  if (mapped) return isPublicV4(mapped[1]!);
  if (lower === '::' || lower === '::1') return false;
  const first = parseInt(lower.split(':')[0] || '0', 16);
  if ((first & 0xfe00) === 0xfc00) return false;
  if ((first & 0xffc0) === 0xfe80) return false;
  if ((first & 0xff00) === 0xff00) return false;
  return true;
}

function isPublicV4(ip: string): boolean {
  const [a, b] = ip.split('.').map(Number) as [number, number, number, number];
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  return true;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : whole;
    }
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

function clean(text: string | undefined): string | null {
  if (text === undefined) return null;
  const value = decodeEntities(text).replace(/\s+/g, ' ').trim();
  if (value === '') return null;
  return value.length > MAX_TEXT ? `${value.slice(0, MAX_TEXT - 1)}…` : value;
}

function attributes(tag: string): Map<string, string> {
  const result = new Map<string, string>();
  for (const match of tag.matchAll(/([a-zA-Z:_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
    result.set(match[1]!.toLowerCase(), match[2] ?? match[3] ?? match[4] ?? '');
  }
  return result;
}

export function parsePageMeta(html: string, baseUrl: string): PageMeta {
  const bodyAt = html.search(/<body[\s>]/i);
  const head = bodyAt > 0 ? html.slice(0, bodyAt) : html;
  const meta = new Map<string, string>();
  for (const match of head.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = attributes(match[0]);
    const key = (attrs.get('property') ?? attrs.get('name'))?.toLowerCase();
    const content = attrs.get('content');
    if (key && content !== undefined && !meta.has(key)) meta.set(key, content);
  }
  const titleTag = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1];
  const image = meta.get('og:image') ?? meta.get('og:image:url') ?? meta.get('twitter:image');
  return {
    title: clean(meta.get('og:title') ?? meta.get('twitter:title') ?? titleTag),
    description: clean(meta.get('og:description') ?? meta.get('twitter:description') ?? meta.get('description')),
    siteName: clean(meta.get('og:site_name')),
    imageUrl: image ? absoluteHttpUrl(decodeEntities(image.trim()), baseUrl) : null,
  };
}

function absoluteHttpUrl(value: string, baseUrl: string): string | null {
  try {
    const url = new URL(value, baseUrl);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

export type GitHubRef =
  | { kind: 'pull' | 'issue'; owner: string; repo: string; number: number }
  | { kind: 'repo'; owner: string; repo: string };

const GITHUB_RESERVED = new Set([
  'orgs', 'settings', 'notifications', 'marketplace', 'explore', 'topics', 'sponsors', 'login', 'about', 'features',
  'pricing', 'search', 'apps', 'enterprise', 'collections', 'trending', 'codespaces', 'pulls', 'issues', 'new',
]);

export function parseGitHubRef(url: URL): GitHubRef | null {
  if (url.hostname !== 'github.com' && url.hostname !== 'www.github.com') return null;
  const [owner, repo, section, number, ...rest] = url.pathname.split('/').filter(Boolean);
  if (!owner || !repo || GITHUB_RESERVED.has(owner.toLowerCase())) return null;
  const name = /^[A-Za-z0-9-]+$/.test(owner) && /^[A-Za-z0-9._-]+$/.test(repo) ? { owner, repo } : null;
  if (!name || repo === '.' || repo === '..') return null;
  if (section === undefined) return { kind: 'repo', ...name };
  if ((section === 'pull' || section === 'issues') && number && /^\d+$/.test(number) && rest.length <= 2) {
    return { kind: section === 'pull' ? 'pull' : 'issue', ...name, number: Number(number) };
  }
  return null;
}
