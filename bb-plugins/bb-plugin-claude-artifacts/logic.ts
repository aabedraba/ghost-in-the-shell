import { z } from "zod";
import type { Artifact } from "./contract";

const rawArtifactSchema = z.object({
  slug: z.string().min(1),
  title: z.string().optional(),
  url: z.string().url(),
  rel: z.string().optional(),
  kind: z.string().optional(),
  type_title: z.string().optional(),
  updated_at: z.string().optional(),
  last_opened_by_you: z.string().optional(),
  pinned: z.boolean().optional(),
  link_fails_for: z.string().optional(),
});
type RawArtifact = z.infer<typeof rawArtifactSchema>;

const listingSchema = z.object({ artifacts: z.array(z.unknown()) });

const contentPartSchema = z.object({ type: z.string(), text: z.string().optional() });
const streamLineSchema = z.object({
  type: z.string(),
  subtype: z.string().optional(),
  is_error: z.boolean().optional(),
  result: z.string().optional(),
  total_cost_usd: z.number().optional(),
  message: z
    .object({
      content: z.union([
        z.string(),
        z.array(
          z.object({
            type: z.string(),
            content: z.union([z.string(), z.array(contentPartSchema)]).optional(),
            is_error: z.boolean().optional(),
          }),
        ),
      ]),
    })
    .optional(),
});

function time(value: string | undefined): number | null {
  if (value === undefined) return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

/** The label that claude.ai shows under a card: the type name, or "Page" for a plain web page. */
export function kindOf(raw: Pick<RawArtifact, "type_title" | "kind">): string {
  const type = raw.type_title?.trim();
  if (type !== undefined && type !== "") return type;
  return "Page";
}

export function normalize(raw: RawArtifact): Artifact {
  return {
    slug: raw.slug,
    title: raw.title?.trim() || "Untitled",
    url: raw.url,
    kind: kindOf(raw),
    rel: raw.rel === "shared" ? "shared" : "mine",
    updatedAt: time(raw.updated_at),
    openedAt: time(raw.last_opened_by_you),
    pinned: raw.pinned === true,
    audience: raw.link_fails_for ?? null,
  };
}

export type StreamOutcome = {
  artifacts: Artifact[];
  costUsd: number | null;
  /** The text of the failed tool result or the failed run, when no listing arrived. */
  error: string | null;
};

/**
 * Reads the `--output-format stream-json` output of `claude -p` and keeps each
 * artifact listing that a tool returned. The model can page, so the listings
 * merge by slug and the last copy of an artifact wins.
 */
export function parseStream(stdout: string): StreamOutcome {
  const bySlug = new Map<string, Artifact>();
  let costUsd: number | null = null;
  let listings = 0;
  const errors: string[] = [];

  for (const line of stdout.split("\n")) {
    if (line.trim() === "") continue;
    let json: unknown;
    try {
      json = JSON.parse(line);
    } catch {
      continue;
    }
    const parsed = streamLineSchema.safeParse(json);
    if (!parsed.success) continue;
    const event = parsed.data;

    if (event.type === "result") {
      costUsd = event.total_cost_usd ?? costUsd;
      if (event.is_error === true || (event.subtype !== undefined && event.subtype !== "success")) {
        errors.push(event.result ?? `claude stopped with "${event.subtype ?? "error"}".`);
      }
      continue;
    }
    if (event.type !== "user" || event.message === undefined || typeof event.message.content === "string") continue;

    for (const block of event.message.content) {
      if (block.type !== "tool_result" || block.content === undefined) continue;
      const parts = typeof block.content === "string" ? [{ type: "text", text: block.content }] : block.content;
      for (const part of parts) {
        const text = part.text?.trim();
        if (text === undefined || text === "") continue;
        if (!text.startsWith("{")) {
          if (block.is_error === true) errors.push(text);
          continue;
        }
        let body: unknown;
        try {
          body = JSON.parse(text);
        } catch {
          continue;
        }
        const listing = listingSchema.safeParse(body);
        if (!listing.success) continue;
        listings += 1;
        for (const entry of listing.data.artifacts) {
          const raw = rawArtifactSchema.safeParse(entry);
          if (raw.success) bySlug.set(raw.data.slug, normalize(raw.data));
        }
      }
    }
  }

  return {
    artifacts: sortArtifacts([...bySlug.values()]),
    costUsd,
    error: listings > 0 ? null : (errors[0] ?? "claude returned no artifact listing."),
  };
}

export function lastActivity(artifact: Artifact): number {
  return Math.max(artifact.updatedAt ?? 0, artifact.openedAt ?? 0);
}

/** Pinned first, then by the most recent update or open, like the claude.ai gallery. */
export function sortArtifacts(artifacts: Artifact[]): Artifact[] {
  return [...artifacts].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return lastActivity(b) - lastActivity(a);
  });
}

export function relativeTime(at: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  return `${Math.floor(days / 365)}y ago`;
}

export type Filter = { kind: string | null; rel: "all" | "mine" | "shared"; query: string };

export function filterArtifacts(artifacts: Artifact[], filter: Filter): Artifact[] {
  const query = filter.query.trim().toLowerCase();
  return artifacts.filter(
    (artifact) =>
      (filter.kind === null || artifact.kind === filter.kind) &&
      (filter.rel === "all" || artifact.rel === filter.rel) &&
      (query === "" || artifact.title.toLowerCase().includes(query)),
  );
}

/** The kinds in the list, the most common first, for the filter tabs. */
export function kindsOf(artifacts: Artifact[]): string[] {
  const counts = new Map<string, number>();
  for (const artifact of artifacts) counts.set(artifact.kind, (counts.get(artifact.kind) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([kind]) => kind);
}
