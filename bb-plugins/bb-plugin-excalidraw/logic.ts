import { z } from "zod";
import { API_BASE, APP_ORIGIN } from "./urls";

// The API answers with more fields than these. Zod drops the rest, and
// `.nullish()` keeps one odd row from failing the whole list.
export const apiSceneSchema = z.object({
  metadata: z.object({
    id: z.string(),
    workspace: z.string(),
    name: z.string().nullish(),
    isUntitled: z.boolean().nullish(),
    created: z.string().nullish(),
    updated: z.string().nullish(),
    previewUrl: z.string().nullish(),
    previewBackground: z.string().nullish(),
    isDeleted: z.boolean().nullish(),
    isPrivate: z.boolean().nullish(),
    collection: z.string().nullish(),
    pinned: z.boolean().nullish(),
    totalElements: z.number().nullish(),
  }),
});
export type ApiScene = z.infer<typeof apiSceneSchema>;

export const apiCollectionSchema = z.object({
  id: z.string(),
  name: z.string().nullish(),
  isDeleted: z.boolean().nullish(),
  emoji: z.object({ native: z.string().nullish() }).nullish(),
});
export type ApiCollection = z.infer<typeof apiCollectionSchema>;

export function pageSchema<T extends z.ZodType>(item: T) {
  return z.object({ data: z.array(item), hasNextPage: z.boolean() });
}

export const sceneRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  url: z.string(),
  collectionId: z.string().nullable(),
  created: z.string().nullable(),
  updated: z.string().nullable(),
  pinned: z.boolean(),
  isPrivate: z.boolean(),
  hasPreview: z.boolean(),
  previewBackground: z.string().nullable(),
  elements: z.number().nullable(),
});
export type SceneRow = z.infer<typeof sceneRowSchema>;

export const collectionRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  emoji: z.string().nullable(),
});
export type CollectionRow = z.infer<typeof collectionRowSchema>;

export function sceneUrl(workspace: string, sceneId: string): string {
  return `${APP_ORIGIN}/s/${encodeURIComponent(workspace)}/${encodeURIComponent(sceneId)}`;
}

export function toSceneRow({ metadata }: ApiScene): SceneRow {
  const name = metadata.name?.trim();
  return {
    id: metadata.id,
    name: name && metadata.isUntitled !== true ? name : "Untitled",
    url: sceneUrl(metadata.workspace, metadata.id),
    collectionId: metadata.collection ?? null,
    created: metadata.created ?? null,
    updated: metadata.updated ?? null,
    pinned: metadata.pinned === true,
    isPrivate: metadata.isPrivate === true,
    hasPreview: Boolean(metadata.previewUrl),
    previewBackground: metadata.previewBackground ?? null,
    elements: metadata.totalElements ?? null,
  };
}

export function toCollectionRow(collection: ApiCollection): CollectionRow {
  return {
    id: collection.id,
    name: collection.name?.trim() || (collection.id === "private" ? "Private" : "Untitled collection"),
    emoji: collection.emoji?.native ?? null,
  };
}

export function sortScenes(scenes: SceneRow[]): SceneRow[] {
  return [...scenes].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return (Date.parse(b.updated ?? "") || 0) - (Date.parse(a.updated ?? "") || 0);
  });
}

/**
 * The preview URL can point to the API itself or to a storage host. Only the
 * API host gets the key, so that the key never goes to a third party.
 */
export function previewRequest(previewUrl: string, apiKey: string): { url: string; headers: Record<string, string> } {
  const url = new URL(previewUrl, API_BASE);
  if (url.protocol !== "https:") throw new Error(`The preview URL is not HTTPS: ${url.origin}`);
  const headers: Record<string, string> = {};
  if (url.hostname === new URL(API_BASE).hostname) headers.Authorization = `Bearer ${apiKey}`;
  return { url: url.toString(), headers };
}
