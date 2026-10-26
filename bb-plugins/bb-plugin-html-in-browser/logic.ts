import type { PluginFileOpenerSource } from '@get-bb/plugin-sdk/app';

export const EXTENSIONS = ['html', 'htm'] as const;

// The bb server caps a host file preview at one hour.
export const HOST_PREVIEW_TTL_MS = 60 * 60 * 1000;

export type PageTarget =
  | { kind: 'route'; route: string }
  | { kind: 'host-preview'; rootPath: string; name: string };

const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

export function pageTarget(
  path: string,
  source: Pick<PluginFileOpenerSource, 'kind' | 'threadId' | 'environmentId'>,
): PageTarget | null {
  if (path === '' || path.endsWith('/')) return null;
  switch (source.kind) {
    case 'workspace':
      if (!source.environmentId) return null;
      return {
        kind: 'route',
        route: `/api/v1/environments/${encodeURIComponent(source.environmentId)}/files/${encodePath(path)}`,
      };
    case 'thread-storage':
      if (!source.threadId) return null;
      return {
        kind: 'route',
        route: `/api/v1/threads/${encodeURIComponent(source.threadId)}/thread-storage/files/${encodePath(path)}`,
      };
    case 'host': {
      if (!path.startsWith('/')) return null;
      // Serve the parent folder, so that relative links to CSS, scripts and images resolve.
      const slash = path.lastIndexOf('/');
      return { kind: 'host-preview', rootPath: path.slice(0, slash) || '/', name: path.slice(slash + 1) };
    }
  }
}

export function previewUrl(baseUrl: string, name: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/${encodeURIComponent(name)}`;
}
