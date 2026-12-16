import { execFile } from 'node:child_process';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { defineRpcContract, type BbPluginApi } from '@get-bb/plugin-sdk';
import { z } from 'zod';
import { isPublicAddress, parseGitHubRef, parsePageMeta, type GitHubRef } from './logic';

const FETCH_TIMEOUT_MS = 6_000;
const MAX_REDIRECTS = 5;
const MAX_HTML_BYTES = 512 * 1024;
const MAX_IMAGE_BYTES = 300 * 1024;
const CACHE_TTL_MS = 10 * 60_000;
const ERROR_TTL_MS = 60_000;
const CACHE_MAX = 300;
const GH_TIMEOUT_MS = 5_000;
const USER_AGENT = 'Mozilla/5.0 (compatible; bb-link-preview/0.1)';

const previewSchema = z.object({
  url: z.string(),
  finalUrl: z.string(),
  redirects: z.array(z.string()),
  status: z.number().nullable(),
  contentType: z.string().nullable(),
  sizeBytes: z.number().nullable(),
  title: z.string().nullable(),
  description: z.string().nullable(),
  siteName: z.string().nullable(),
  image: z.string().nullable(),
  notFetched: z.string().nullable(),
  error: z.string().nullable(),
});
export type Preview = z.infer<typeof previewSchema>;

export const rpcContract = defineRpcContract({
  preview: { input: z.object({ url: z.string().url().max(4096) }), output: previewSchema },
});

class NotPublicError extends Error {}

async function assertPublicHost(url: URL): Promise<void> {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new NotPublicError(host);
  }
  const addresses = isIP(host) ? [host] : (await lookup(host, { all: true })).map((entry) => entry.address);
  if (addresses.length === 0 || !addresses.every(isPublicAddress)) throw new NotPublicError(host);
}

async function readCapped(response: Response, maxBytes: number): Promise<{ bytes: Uint8Array; complete: boolean }> {
  const reader = response.body?.getReader();
  if (!reader) return { bytes: new Uint8Array(), complete: true };
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.byteLength;
    if (size >= maxBytes) {
      await reader.cancel().catch(() => {});
      return { bytes: concat(chunks, maxBytes), complete: false };
    }
  }
  return { bytes: concat(chunks, size), complete: true };
}

function concat(chunks: Uint8Array[], limit: number): Uint8Array {
  const out = new Uint8Array(Math.min(limit, chunks.reduce((n, c) => n + c.byteLength, 0)));
  let offset = 0;
  for (const chunk of chunks) {
    const part = chunk.subarray(0, out.byteLength - offset);
    out.set(part, offset);
    offset += part.byteLength;
    if (offset >= out.byteLength) break;
  }
  return out;
}

async function fetchFollowing(start: URL, signal: AbortSignal, accept: string) {
  const redirects: string[] = [];
  let current = start;
  for (let hop = 0; ; hop++) {
    await assertPublicHost(current);
    const response = await fetch(current, {
      redirect: 'manual',
      signal,
      headers: { 'user-agent': USER_AGENT, accept, 'accept-language': 'en' },
    });
    const location = response.headers.get('location');
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel().catch(() => {});
      if (hop >= MAX_REDIRECTS) throw new Error(`The link redirects more than ${MAX_REDIRECTS} times.`);
      current = new URL(location, current);
      if (current.protocol !== 'https:' && current.protocol !== 'http:') {
        throw new Error(`The link redirects to a ${current.protocol} address.`);
      }
      redirects.push(current.href);
      continue;
    }
    return { response, finalUrl: current, redirects };
  }
}

function charsetOf(contentType: string | null): string {
  const charset = /charset=([^;]+)/i.exec(contentType ?? '')?.[1]?.trim().replace(/"/g, '');
  try {
    new TextDecoder(charset);
    return charset ?? 'utf-8';
  } catch {
    return 'utf-8';
  }
}

async function fetchImage(url: string, signal: AbortSignal): Promise<string | null> {
  try {
    const { response } = await fetchFollowing(new URL(url), signal, 'image/*');
    const type = response.headers.get('content-type')?.split(';')[0]?.trim() ?? '';
    const declared = Number(response.headers.get('content-length'));
    if (!response.ok || !/^image\/(png|jpe?g|gif|webp|avif)$/.test(type) || declared > MAX_IMAGE_BYTES) {
      await response.body?.cancel().catch(() => {});
      return null;
    }
    const { bytes, complete } = await readCapped(response, MAX_IMAGE_BYTES);
    if (!complete) return null;
    return `data:${type};base64,${Buffer.from(bytes).toString('base64')}`;
  } catch {
    return null;
  }
}

function describeError(cause: unknown, host: string): string {
  if (cause instanceof Error && (cause.name === 'TimeoutError' || cause.name === 'AbortError')) {
    return `${host} did not answer in ${FETCH_TIMEOUT_MS / 1000} seconds.`;
  }
  const code = (cause as { cause?: { code?: string }; code?: string })?.cause?.code ?? (cause as { code?: string })?.code;
  if (code === 'ENOTFOUND') return `The name ${host} does not resolve.`;
  if (code === 'ECONNREFUSED') return `${host} refused the connection.`;
  if (code && /CERT|SSL|TLS/.test(code)) return `The certificate of ${host} is not valid.`;
  return cause instanceof Error ? cause.message : String(cause);
}

function ghApi(path: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    execFile('gh', ['api', path], { timeout: GH_TIMEOUT_MS, maxBuffer: 2 * 1024 * 1024 }, (error, stdout) => {
      if (error) return reject(error);
      try {
        resolve(JSON.parse(stdout));
      } catch (cause) {
        reject(cause);
      }
    });
  });
}

const ghUser = z.object({ login: z.string() }).nullable();
const ghPull = z.object({
  title: z.string(),
  state: z.string(),
  draft: z.boolean().optional(),
  merged: z.boolean().optional(),
  user: ghUser,
  head: z.object({ ref: z.string() }),
  base: z.object({ ref: z.string() }),
});
const ghIssue = z.object({
  title: z.string(),
  state: z.string(),
  user: ghUser,
  comments: z.number(),
  pull_request: z.unknown().optional(),
});
const ghRepo = z.object({
  full_name: z.string(),
  description: z.string().nullable(),
  private: z.boolean(),
  stargazers_count: z.number(),
  language: z.string().nullable(),
});

function sentence(text: string | null): string | null {
  const value = text?.trim();
  if (!value) return null;
  return /[.!?]$/.test(value) ? value : `${value}.`;
}

async function githubDetails(ref: GitHubRef): Promise<Pick<Preview, 'title' | 'description' | 'siteName'> | null> {
  const repo = `repos/${ref.owner}/${ref.repo}`;
  try {
    if (ref.kind === 'issue') {
      const issue = ghIssue.parse(await ghApi(`${repo}/issues/${ref.number}`));
      if (issue.pull_request === undefined) {
        const state = issue.state === 'closed' ? 'Closed' : 'Open';
        const author = issue.user ? ` by ${issue.user.login}` : '';
        const comments = issue.comments === 1 ? '1 comment' : `${issue.comments} comments`;
        return {
          title: issue.title,
          siteName: `${ref.owner}/${ref.repo}#${ref.number}`,
          description: `${state} issue${author}, ${comments}.`,
        };
      }
    }
    if (ref.kind !== 'repo') {
      const pr = ghPull.parse(await ghApi(`${repo}/pulls/${ref.number}`));
      const state = pr.merged ? 'Merged' : pr.state === 'closed' ? 'Closed' : pr.draft ? 'Draft' : 'Open';
      const author = pr.user ? ` by ${pr.user.login}` : '';
      return {
        title: pr.title,
        siteName: `${ref.owner}/${ref.repo}#${ref.number}`,
        description: `${state} pull request${author}: ${pr.head.ref} into ${pr.base.ref}.`,
      };
    }
    const info = ghRepo.parse(await ghApi(repo));
    const facts = [info.private ? 'Private repository' : 'Public repository', info.language, `${info.stargazers_count} stars`];
    return {
      title: info.full_name,
      siteName: 'GitHub',
      description: [sentence(info.description), `${facts.filter(Boolean).join(', ')}.`].filter(Boolean).join(' '),
    };
  } catch {
    return null;
  }
}

async function buildPreview(raw: string): Promise<Preview> {
  const start = new URL(raw);
  const empty: Preview = {
    url: start.href,
    finalUrl: start.href,
    redirects: [],
    status: null,
    contentType: null,
    sizeBytes: null,
    title: null,
    description: null,
    siteName: null,
    image: null,
    notFetched: null,
    error: null,
  };
  if (start.protocol !== 'https:' && start.protocol !== 'http:') {
    return { ...empty, notFetched: 'bb previews only web links.' };
  }
  const github = parseGitHubRef(start);
  const details = github ? await githubDetails(github) : null;
  if (details) return { ...empty, status: 200, contentType: 'text/html', ...details };
  const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  try {
    const { response, finalUrl, redirects } = await fetchFollowing(
      start,
      signal,
      'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
    );
    const contentType = response.headers.get('content-type');
    const length = response.headers.get('content-length');
    const preview: Preview = {
      ...empty,
      finalUrl: finalUrl.href,
      redirects,
      status: response.status,
      contentType: contentType?.split(';')[0]?.trim() ?? null,
      sizeBytes: length !== null && /^\d+$/.test(length) ? Number(length) : null,
    };
    if (response.status >= 400 || !/html|xml/i.test(contentType ?? '')) {
      await response.body?.cancel().catch(() => {});
      return preview;
    }
    const { bytes } = await readCapped(response, MAX_HTML_BYTES);
    const html = new TextDecoder(charsetOf(contentType)).decode(bytes);
    const meta = parsePageMeta(html, finalUrl.href);
    const image = meta.imageUrl ? await fetchImage(meta.imageUrl, signal) : null;
    return { ...preview, title: meta.title, description: meta.description, siteName: meta.siteName, image };
  } catch (cause) {
    if (cause instanceof NotPublicError) {
      return { ...empty, notFetched: `${cause.message} is a local or private address, so bb does not fetch it.` };
    }
    return { ...empty, error: describeError(cause, start.host) };
  }
}

export default async function linkPreviewPlugin(bb: BbPluginApi) {
  const cache = new Map<string, { at: number; value: Promise<Preview> }>();

  function preview(url: string): Promise<Preview> {
    const now = Date.now();
    const hit = cache.get(url);
    if (hit && now - hit.at < CACHE_TTL_MS) return hit.value;
    const value: Promise<Preview> = buildPreview(url).then(
      (result) => {
        const entry = cache.get(url);
        if (result.error !== null && entry?.value === value) entry.at = Date.now() - CACHE_TTL_MS + ERROR_TTL_MS;
        return result;
      },
      (cause: unknown) => {
        if (cache.get(url)?.value === value) cache.delete(url);
        throw cause;
      },
    );
    cache.delete(url);
    cache.set(url, { at: now, value });
    while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
    return value;
  }

  bb.rpc.register(rpcContract, {
    preview: ({ url }) => preview(url),
  });
}
