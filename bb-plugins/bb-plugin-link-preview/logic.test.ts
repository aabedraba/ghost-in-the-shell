import { describe, expect, it } from 'vitest';
import { classifyHref, textHostMismatch } from './link';
import { isPublicAddress, parseGitHubRef, parsePageMeta } from './logic';

describe('isPublicAddress', () => {
  it.each([
    ['93.184.216.34', true],
    ['2606:4700::6810:84e5', true],
    ['127.0.0.1', false],
    ['10.1.2.3', false],
    ['172.20.0.1', false],
    ['192.168.1.1', false],
    ['169.254.169.254', false],
    ['100.100.1.1', false],
    ['0.0.0.0', false],
    ['::1', false],
    ['::ffff:127.0.0.1', false],
    ['fd00::1', false],
    ['fe80::1', false],
    ['not-an-ip', false],
  ])('%s is public: %s', (ip, expected) => {
    expect(isPublicAddress(ip)).toBe(expected);
  });
});

describe('parsePageMeta', () => {
  it('prefers Open Graph tags, decodes entities, and resolves a relative image', () => {
    const html = `<html><head>
      <title>Fallback title</title>
      <meta content="Tom &amp; Jerry &#8212; S1" property="og:title">
      <meta name="description" content="Plain description">
      <meta property='og:site_name' content='Example'>
      <meta property="og:image" content="/img/card.png">
      </head><body><meta property="og:description" content="from the body"></body></html>`;
    expect(parsePageMeta(html, 'https://example.com/a/b')).toEqual({
      title: 'Tom & Jerry — S1',
      description: 'Plain description',
      siteName: 'Example',
      imageUrl: 'https://example.com/img/card.png',
    });
  });

  it('falls back to the title tag and drops an image with a non-web scheme', () => {
    const html = '<title>\n  Only   a title </title><meta property="og:image" content="javascript:alert(1)">';
    expect(parsePageMeta(html, 'https://example.com/')).toEqual({
      title: 'Only a title',
      description: null,
      siteName: null,
      imageUrl: null,
    });
  });
});

describe('textHostMismatch', () => {
  it.each([
    ['github.com', 'https://evil.example/login', 'github.com'],
    ['https://paypal.com/login', 'https://paypa1.com/login', 'paypal.com'],
    ['github.com/org/repo', 'https://www.github.com/org/repo', null],
    ['example.com', 'https://docs.example.com/x', null],
    ['the docs', 'https://evil.example/', null],
    ['README.md', 'https://evil.example/', null],
  ])('text %s linking to %s warns about %s', (text, href, expected) => {
    expect(textHostMismatch(text, new URL(href))).toBe(expected);
  });
});

describe('classifyHref', () => {
  const origin = 'https://bb.example';
  it.each([
    ['https://bb.example/projects/p/threads/thr_abc123', 'https://bb.example/projects/p/threads/thr_abc123', { kind: 'bb', threadId: 'thr_abc123' }],
    ['/settings/updates', '/settings/updates', { kind: 'bb', threadId: null }],
    ['https://example.com/x', 'the docs', { kind: 'web' }],
    ['mailto:a%40b@example.com', 'mail me', { kind: 'email', address: 'a@b@example.com' }],
    ['vscode://file/a.ts', 'a.ts', { kind: 'other', scheme: 'vscode' }],
  ])('%s with text %s', (href, text, expected) => {
    expect(classifyHref(href, origin, text)).toMatchObject(expected);
  });

  it.each([
    ['javascript:alert(1)', 'click'],
    ['http://[bad', 'bad'],
    ['/projects/p/threads/thr_abc123', 'Fix the login bug'],
    ['/settings/mobile', 'Mobile apps'],
  ])('ignores %s with text %s', (href, text) => {
    expect(classifyHref(href, origin, text)).toBeNull();
  });
});

describe('parseGitHubRef', () => {
  it.each([
    ['https://github.com/unikraft-cloud/agent/pull/817', { kind: 'pull', owner: 'unikraft-cloud', repo: 'agent', number: 817 }],
    ['https://github.com/unikraft-cloud/agent/pull/817/files', { kind: 'pull', number: 817 }],
    ['https://github.com/o/r/issues/12#issuecomment-1', { kind: 'issue', number: 12 }],
    ['https://www.github.com/o/my.repo', { kind: 'repo', owner: 'o', repo: 'my.repo' }],
  ])('%s', (href, expected) => {
    expect(parseGitHubRef(new URL(href))).toMatchObject(expected);
  });

  it.each([
    'https://github.com/o/r/blob/main/a.ts',
    'https://github.com/settings/profile',
    'https://github.com/o/..',
    'https://gist.github.com/o/abc',
  ])('ignores %s', (href) => {
    expect(parseGitHubRef(new URL(href))).toBeNull();
  });
});
