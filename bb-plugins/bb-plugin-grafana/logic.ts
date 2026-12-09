import { z } from "zod";

export const dashboardSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(200),
  url: z.string().url(),
  addedAt: z.number(),
});
export type Dashboard = z.infer<typeof dashboardSchema>;

export type ParsedDashboardUrl = {
  origin: string;
  uid: string;
  slug: string;
  params: URLSearchParams;
};

export const RENDER_WIDTH = 1200;
export const RENDER_HEIGHT = 675;
export const RENDER_TIMEOUT_S = 60;

export function parseDashboardUrl(raw: string): ParsedDashboardUrl {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error("The dashboard link is not a URL. Paste the link from the browser address bar.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("The dashboard link must start with https:// or http://.");
  }
  const match = /^\/d\/([^/]+)(?:\/([^/]*))?\/?$/.exec(url.pathname);
  if (match === null) {
    throw new Error("The link is not a dashboard link. A dashboard link has the form https://<stack>/d/<uid>/<name>.");
  }
  return { origin: url.origin, uid: match[1]!, slug: match[2] ?? "", params: url.searchParams };
}

export function nameFromSlug(slug: string): string {
  const words = slug.split(/[-_]+/).filter(Boolean);
  if (words.length === 0) return "Dashboard";
  return words.map((word, index) => (index === 0 ? word[0]!.toUpperCase() + word.slice(1) : word)).join(" ");
}

export type Chip = { label: string; value: string };

const RELATIVE = /^now-(\d+)([smhdwMy])$/;
const UNIT: Record<string, string> = { s: "s", m: "min", h: "h", d: "d", w: "w", M: "mo", y: "y" };

function timeRange(from: string | null, to: string | null): string | null {
  if (from === null && to === null) return null;
  const relative = from === null ? null : RELATIVE.exec(from);
  if (relative !== null && (to === null || to === "now")) {
    return `last ${relative[1]}${UNIT[relative[2]!] ?? relative[2]}`;
  }
  return `${from ?? "…"} to ${to ?? "now"}`;
}

/** The facts on a card: the time range, then each dashboard variable. */
export function summaryChips(params: URLSearchParams): Chip[] {
  const chips: Chip[] = [];
  const range = timeRange(params.get("from"), params.get("to"));
  if (range !== null) chips.push({ label: "time", value: range });
  for (const [key, value] of params) {
    if (!key.startsWith("var-") || value === "") continue;
    chips.push({ label: key.slice(4), value: value.length > 24 ? `${value.slice(0, 23)}…` : value });
  }
  return chips;
}

export type RenderOptions = { theme: "light" | "dark"; width?: number; height?: number };

/** The image renderer URL of a dashboard, with the same time range and variables as the link. */
export function renderUrl(parsed: ParsedDashboardUrl, options: RenderOptions): string {
  const params = new URLSearchParams(parsed.params);
  params.delete("refresh");
  params.delete("kiosk");
  params.set("width", String(options.width ?? RENDER_WIDTH));
  params.set("height", String(options.height ?? RENDER_HEIGHT));
  params.set("theme", options.theme);
  params.set("timeout", String(RENDER_TIMEOUT_S));
  params.set("kiosk", "");
  const slug = parsed.slug === "" ? "" : `/${encodeURIComponent(parsed.slug)}`;
  return `${parsed.origin}/render/d/${encodeURIComponent(parsed.uid)}${slug}?${params.toString()}`;
}

/** True when a token for `stackUrl` can go to `origin`. The token never leaves its own stack. */
export function sameStack(stackUrl: string, origin: string): boolean {
  try {
    return new URL(stackUrl).origin === origin;
  } catch {
    return false;
  }
}

export function sortDashboards(dashboards: Dashboard[]): Dashboard[] {
  return [...dashboards].sort((a, b) => a.addedAt - b.addedAt);
}
