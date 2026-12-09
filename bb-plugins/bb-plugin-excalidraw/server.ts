import { defineRpcContract, PLUGIN_CLI_OUTPUT_MAX_BYTES, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { API_BASE } from "./urls";
import {
  apiCollectionSchema,
  apiSceneSchema,
  collectionRowSchema,
  pageSchema,
  previewRequest,
  sceneRowSchema,
  sortScenes,
  toCollectionRow,
  toSceneRow,
  type ApiScene,
} from "./logic";

const libraryResponseSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("needs-key") }),
  z.object({
    status: z.literal("ready"),
    scenes: z.array(sceneRowSchema),
    collections: z.array(collectionRowSchema),
    fetchedAt: z.number(),
    truncated: z.boolean(),
  }),
]);
export type LibraryResponse = z.infer<typeof libraryResponseSchema>;

export const rpcContract = defineRpcContract({
  library: {
    input: z.object({ refresh: z.boolean().optional() }),
    output: libraryResponseSchema,
  },
  preview: {
    input: z.object({ sceneId: z.string().min(1).max(200) }),
    output: z.object({ dataUrl: z.string().nullable() }),
  },
  setApiKey: {
    input: z.object({ apiKey: z.string().trim().min(8).max(500) }),
    output: z.object({ ok: z.literal(true) }),
  },
  clearApiKey: {
    input: z.null(),
    output: z.object({ ok: z.literal(true) }),
  },
});

const CACHE_MS = 60_000;
const PAGE_SIZE = 100;
const MAX_SCENES = 2_000;
const MAX_PREVIEW_BYTES = 3 * 1024 * 1024;
const MAX_CACHED_PREVIEWS = 300;
const REQUEST_TIMEOUT_MS = 20_000;
const PREVIEW_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "image/svg+xml"]);

class ExcalidrawApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function apiGet(apiKey: string, path: string): Promise<unknown> {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (response.ok) return response.json();
  const body = (await response.text().catch(() => "")).slice(0, 300);
  if (response.status === 401) {
    throw new ExcalidrawApiError(401, "Excalidraw+ refused the API key. The key can be wrong or expired. Add a new key.");
  }
  if (response.status === 403) {
    throw new ExcalidrawApiError(403, `The API key cannot read scenes. Give the key read access to scenes. ${body}`.trim());
  }
  if (response.status === 429) {
    throw new ExcalidrawApiError(429, "Excalidraw+ limits the requests from this key. Try again in a minute.");
  }
  throw new ExcalidrawApiError(response.status, `Excalidraw+ answered ${response.status} for ${path}. ${body}`.trim());
}

async function listAll<T extends z.ZodType>(
  apiKey: string,
  path: string,
  item: T,
  max: number,
): Promise<{ items: z.infer<T>[]; truncated: boolean }> {
  const schema = pageSchema(item);
  const items: z.infer<T>[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const page = schema.parse(await apiGet(apiKey, `${path}?offset=${offset}&limit=${PAGE_SIZE}`));
    items.push(...page.data);
    if (!page.hasNextPage) return { items, truncated: false };
    if (items.length >= max) return { items: items.slice(0, max), truncated: true };
  }
}

export default async function plugin(bb: BbPluginApi) {
  const settings = bb.settings.define({
    apiKey: {
      type: "string",
      label: "Excalidraw+ API key",
      description: "A personal API key from Excalidraw+ workspace settings. It needs read access to scenes and collections.",
      secret: true,
    },
  });

  let library: Extract<LibraryResponse, { status: "ready" }> | null = null;
  let inFlight: Promise<Extract<LibraryResponse, { status: "ready" }>> | null = null;
  const previewUrls = new Map<string, string>();
  // Keyed by scene id and its update time, so a changed scene gets a new image.
  const previews = new Map<string, string | null>();

  function forget() {
    library = null;
    previewUrls.clear();
    previews.clear();
  }
  settings.onChange(forget);

  async function apiKey(): Promise<string | null> {
    const { apiKey } = await settings.get();
    return typeof apiKey === "string" && apiKey.trim() !== "" ? apiKey.trim() : null;
  }

  async function build(key: string) {
    const [scenes, collections] = await Promise.all([
      listAll(key, "/scenes", apiSceneSchema, MAX_SCENES),
      listAll(key, "/collections", apiCollectionSchema, 500),
    ]);
    const live = scenes.items.filter((scene: ApiScene) => scene.metadata.isDeleted !== true);
    previewUrls.clear();
    for (const { metadata } of live) {
      if (metadata.previewUrl) previewUrls.set(metadata.id, metadata.previewUrl);
    }
    return {
      status: "ready" as const,
      scenes: sortScenes(live.map(toSceneRow)),
      collections: collections.items.filter((collection) => collection.isDeleted !== true).map(toCollectionRow),
      fetchedAt: Date.now(),
      truncated: scenes.truncated,
    };
  }

  async function readLibrary(refresh: boolean): Promise<LibraryResponse> {
    const key = await apiKey();
    if (key === null) return { status: "needs-key" };
    if (!refresh && library !== null && Date.now() - library.fetchedAt < CACHE_MS) return library;
    inFlight ??= build(key)
      .then((value) => (library = value))
      .finally(() => (inFlight = null));
    return inFlight;
  }

  async function readPreview(sceneId: string): Promise<string | null> {
    const key = await apiKey();
    if (key === null) return null;
    if (library === null) await readLibrary(false);
    const previewUrl = previewUrls.get(sceneId);
    if (previewUrl === undefined) return null;
    const updated = library?.scenes.find((scene) => scene.id === sceneId)?.updated ?? "";
    const cacheKey = `${sceneId}@${updated}`;
    if (previews.has(cacheKey)) return previews.get(cacheKey) ?? null;

    let dataUrl: string | null = null;
    try {
      const request = previewRequest(previewUrl, key);
      const response = await fetch(request.url, {
        headers: request.headers,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const type = (response.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
      if (!response.ok) {
        bb.log.warn(`The preview of scene ${sceneId} answered ${response.status}.`);
      } else if (!PREVIEW_TYPES.has(type)) {
        bb.log.warn(`The preview of scene ${sceneId} has the type "${type}", which is not an image.`);
      } else {
        const bytes = Buffer.from(await response.arrayBuffer());
        if (bytes.byteLength <= MAX_PREVIEW_BYTES) dataUrl = `data:${type};base64,${bytes.toString("base64")}`;
      }
    } catch (cause) {
      bb.log.warn(`Could not load the preview of scene ${sceneId}: ${String(cause)}`);
    }
    if (previews.size >= MAX_CACHED_PREVIEWS) previews.delete(previews.keys().next().value!);
    previews.set(cacheKey, dataUrl);
    return dataUrl;
  }

  bb.rpc.register(rpcContract, {
    library: ({ refresh }) => readLibrary(refresh === true),
    preview: async ({ sceneId }) => ({ dataUrl: await readPreview(sceneId) }),
    setApiKey: async ({ apiKey }) => {
      // Check the key before it replaces a key that works.
      await apiGet(apiKey, "/collections?offset=0&limit=1");
      await settings.experimental_set({ apiKey });
      forget();
      return { ok: true as const };
    },
    clearApiKey: async () => {
      await settings.experimental_set({ apiKey: null });
      forget();
      return { ok: true as const };
    },
  });

  const usage = "Usage: bb excalidraw list [--refresh] [--json]";
  bb.cli.register({
    name: "excalidraw",
    summary: "List the scenes in your Excalidraw+ workspace",
    commands: [{ name: "list", summary: "List scenes with their links", usage }],
    async run(argv) {
      const flags = new Set(argv.filter((arg) => arg.startsWith("--")));
      const [command, ...rest] = argv.filter((arg) => !arg.startsWith("--"));
      if (command !== "list" || rest.length > 0) {
        return { exitCode: command === undefined || command === "help" ? 0 : 1, stdout: usage };
      }
      const value = await readLibrary(flags.has("--refresh"));
      if (value.status === "needs-key") {
        return {
          exitCode: 1,
          stdout: "No Excalidraw+ API key. Open the Excalidraw page in bb, or run: bb plugin config excalidraw set apiKey <key>",
        };
      }
      const names = new Map(value.collections.map((collection) => [collection.id, collection.name]));
      const out = flags.has("--json")
        ? JSON.stringify(value.scenes)
        : value.scenes
            .map((scene) => {
              const collection = scene.collectionId === null ? "" : names.get(scene.collectionId) ?? "";
              return `${scene.pinned ? "* " : ""}${scene.name}\t${collection}\t${scene.updated ?? ""}\t${scene.url}`;
            })
            .join("\n") || "The workspace has no scenes.";
      return { exitCode: 0, stdout: out.slice(0, PLUGIN_CLI_OUTPUT_MAX_BYTES - 200) };
    },
  });
}
