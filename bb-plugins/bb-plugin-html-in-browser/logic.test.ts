import { describe, expect, it } from 'vitest';
import { pageTarget, previewUrl } from './logic';

const ids = { threadId: 'thr_1', environmentId: 'env_1' };

describe('pageTarget', () => {
  it.each([
    ['workspace', ids, 'docs/plan.html', { kind: 'route', route: '/api/v1/environments/env_1/files/docs/plan.html' }],
    ['workspace', ids, 'my docs/a#b.html', { kind: 'route', route: '/api/v1/environments/env_1/files/my%20docs/a%23b.html' }],
    ['workspace', { ...ids, environmentId: null }, 'a.html', null],
    ['thread-storage', ids, 'plan/x.html', { kind: 'route', route: '/api/v1/threads/thr_1/thread-storage/files/plan/x.html' }],
    ['thread-storage', { ...ids, threadId: null }, 'a.html', null],
    ['host', ids, '/home/a/plan/x.html', { kind: 'host-preview', rootPath: '/home/a/plan', name: 'x.html' }],
    ['host', ids, '/x.html', { kind: 'host-preview', rootPath: '/', name: 'x.html' }],
    ['host', ids, 'relative/x.html', null],
  ] as const)('%s %o %s', (kind, sourceIds, path, expected) => {
    expect(pageTarget(path, { kind, ...sourceIds })).toEqual(expected);
  });
});

describe('previewUrl', () => {
  it('appends the encoded file name to the preview base', () => {
    expect(previewUrl('/api/v1/file-previews/abc', 'my plan.html')).toBe('/api/v1/file-previews/abc/my%20plan.html');
  });
});
