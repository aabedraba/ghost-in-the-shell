import { randomUUID } from "node:crypto";
import { defineRpcContract, PLUGIN_CLI_OUTPUT_MAX_BYTES, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import {
  dashboardSchema,
  nameFromSlug,
  parseDashboardUrl,
  renderUrl,
  sameStack,
  sortDashboards,
  type Dashboard,
} from "./logic";

const DEFAULT_STACK_URL = "https://unikraft.grafana.net";
const SEED: Omit<Dashboard, "id" | "addedAt"> = {
  name: "HTTP APIs overview",
  url: "https://unikraft.grafana.net/d/http-apis-overview/http-apis-overview?from=now-6h&to=now&timezone=utc&var-datasource=grafanacloud-prom&var-env=production&var-service=consoled&var-exclude_routes=%2Fhealthz%7C%2Freadyz%7C%2Flivez%7C%2Fmetrics&refresh=1m",
};
const KV_KEY = "dashboards";
const MAX_DASHBOARDS = 100;
const PREVIEW_TTL_MS = 60_000;
const MAX_PREVIEW_BYTES = 8 * 1024 * 1024;
const RENDER_FETCH_TIMEOUT_MS = 90_000;
const API_TIMEOUT_MS = 20_000;

const themeSchema = z.enum(["light", "dark"]);

const previewSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("ready"), dataUrl: z.string(), renderedAt: z.number() }),
  z.object({ status: z.literal("no-token") }),
  z.object({ status: z.literal("other-stack") }),
  z.object({ status: z.literal("failed"), reason: z.string() }),
]);
export type Preview = z.infer<typeof previewSchema>;

const listSchema = z.object({
  dashboards: z.array(dashboardSchema),
  stackUrl: z.string(),
  hasToken: z.boolean(),
});
export type ListResponse = z.infer<typeof listSchema>;

export const rpcContract = defineRpcContract({
  list: { input: z.null(), output: listSchema },
  add: {
    input: z.object({ url: z.string().trim().min(1).max(4000), name: z.string().trim().max(200).optional() }),
    output: dashboardSchema,
  },
  remove: { input: z.object({ id: z.string().min(1) }), output: z.object({ ok: z.literal(true) }) },
  preview: {
    input: z.object({ id: z.string().min(1), theme: themeSchema, refresh: z.boolean().optional() }),
    output: previewSchema,
  },
  setToken: {
    input: z.object({ token: z.string().trim().min(8).max(1000) }),
    output: z.object({ ok: z.literal(true) }),
  },
  clearToken: { input: z.null(), output: z.object({ ok: z.literal(true) }) },
});

class GrafanaError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function explain(status: number, body: string): string {
  if (status === 401) return "Grafana refused the token. The token can be wrong, expired, or for another stack.";
  if (status === 403) return "The token cannot read dashboards. Give its service account the Viewer role.";
  if (status === 404) return "Grafana does not find the dashboard. The link can be old, or the token cannot see its folder.";
  if (status === 429) return "Grafana limits the requests from this token. Try again in a minute.";
  return `Grafana answered ${status}. ${body}`.trim();
}

export default async function plugin(bb: BbPluginApi) {
  const settings = bb.settings.define({
    stackUrl: {
      type: "string",
      label: "Grafana stack URL",
      description: "The origin of the Grafana stack that the token belongs to, such as https://unikraft.grafana.net.",
      default: DEFAULT_STACK_URL,
    },
    apiToken: {
      type: "string",
      label: "Service account token",
      description: "A Grafana service account token with the Viewer role. It renders the previews. Without it the page shows the list only.",
      secret: true,
    },
  });

  type Cached = { theme: string; at: number; preview: Preview };
  const previews = new Map<string, Cached>();
  const inFlight = new Map<string, Promise<Preview>>();
  settings.onChange(() => previews.clear());

  async function config(): Promise<{ stackUrl: string; token: string | null }> {
    const { stackUrl, apiToken } = await settings.get();
    return {
      stackUrl: typeof stackUrl === "string" && stackUrl.trim() !== "" ? stackUrl.trim().replace(/\/+$/, "") : DEFAULT_STACK_URL,
      token: typeof apiToken === "string" && apiToken.trim() !== "" ? apiToken.trim() : null,
    };
  }

  async function readAll(): Promise<Dashboard[]> {
    const stored = await bb.storage.kv.get<unknown>(KV_KEY);
    if (stored === undefined) {
      const seeded = [{ ...SEED, id: randomUUID(), addedAt: Date.now() }];
      await bb.storage.kv.set(KV_KEY, seeded);
      return seeded;
    }
    const parsed = z.array(dashboardSchema).safeParse(stored);
    if (!parsed.success) {
      bb.log.warn(`The stored dashboard list is not valid, so the page starts empty: ${parsed.error.message}`);
      return [];
    }
    return sortDashboards(parsed.data);
  }

  async function apiGet(stackUrl: string, token: string, path: string): Promise<unknown> {
    const response = await fetch(`${stackUrl}${path}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
    if (response.ok) return response.json();
    const body = (await response.text().catch(() => "")).slice(0, 300);
    throw new GrafanaError(response.status, explain(response.status, body));
  }

  async function titleOf(uid: string): Promise<string | null> {
    const { stackUrl, token } = await config();
    if (token === null) return null;
    try {
      const hits = z
        .array(z.object({ uid: z.string(), title: z.string() }))
        .parse(await apiGet(stackUrl, token, `/api/search?dashboardUIDs=${encodeURIComponent(uid)}&limit=1`));
      return hits.find((hit) => hit.uid === uid)?.title ?? null;
    } catch (cause) {
      bb.log.warn(`Could not read the title of dashboard ${uid}: ${String(cause)}`);
      return null;
    }
  }

  async function add(url: string, name: string | undefined): Promise<Dashboard> {
    const parsed = parseDashboardUrl(url);
    const dashboards = await readAll();
    if (dashboards.length >= MAX_DASHBOARDS) {
      throw new Error(`The list holds ${MAX_DASHBOARDS} dashboards. Remove one before you add another.`);
    }
    const clean = new URL(url.trim()).toString();
    const existing = dashboards.find((dashboard) => dashboard.url === clean);
    if (existing !== undefined) return existing;
    let title = name?.trim() || null;
    if (title === null && sameStack((await config()).stackUrl, parsed.origin)) title = await titleOf(parsed.uid);
    const dashboard: Dashboard = {
      id: randomUUID(),
      name: title ?? nameFromSlug(parsed.slug || parsed.uid),
      url: clean,
      addedAt: Date.now(),
    };
    await bb.storage.kv.set(KV_KEY, [...dashboards, dashboard]);
    return dashboard;
  }

  async function remove(id: string): Promise<void> {
    const dashboards = await readAll();
    await bb.storage.kv.set(
      KV_KEY,
      dashboards.filter((dashboard) => dashboard.id !== id),
    );
    previews.delete(id);
  }

  async function render(dashboard: Dashboard, theme: "light" | "dark"): Promise<Preview> {
    const { stackUrl, token } = await config();
    if (token === null) return { status: "no-token" };
    const parsed = parseDashboardUrl(dashboard.url);
    if (!sameStack(stackUrl, parsed.origin)) return { status: "other-stack" };
    const url = renderUrl(parsed, { theme });
    try {
      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${token}`, Accept: "image/png" },
        signal: AbortSignal.timeout(RENDER_FETCH_TIMEOUT_MS),
      });
      const type = (response.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
      if (!response.ok) {
        const body = (await response.text().catch(() => "")).slice(0, 300);
        return { status: "failed", reason: explain(response.status, body) };
      }
      if (!type.startsWith("image/")) {
        return { status: "failed", reason: `The renderer answered with "${type}" instead of an image.` };
      }
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.byteLength > MAX_PREVIEW_BYTES) {
        return { status: "failed", reason: "The rendered image is larger than 8 MB, so the page does not show it." };
      }
      return { status: "ready", dataUrl: `data:${type};base64,${bytes.toString("base64")}`, renderedAt: Date.now() };
    } catch (cause) {
      const reason = cause instanceof Error && cause.name === "TimeoutError" ? "The render took more than 90 seconds." : String(cause);
      bb.log.warn(`Could not render "${dashboard.name}": ${reason}`);
      return { status: "failed", reason };
    }
  }

  async function preview(id: string, theme: "light" | "dark", refresh: boolean): Promise<Preview> {
    const cached = previews.get(id);
    if (!refresh && cached !== undefined && cached.theme === theme && Date.now() - cached.at < PREVIEW_TTL_MS) {
      return cached.preview;
    }
    const key = `${id}:${theme}`;
    const pending = inFlight.get(key);
    if (pending !== undefined) return pending;
    const dashboard = (await readAll()).find((entry) => entry.id === id);
    if (dashboard === undefined) return { status: "failed", reason: "The dashboard is no longer in the list." };
    const job = render(dashboard, theme)
      .then((result) => {
        if (result.status === "ready" || result.status === "failed") previews.set(id, { theme, at: Date.now(), preview: result });
        return result;
      })
      .finally(() => inFlight.delete(key));
    inFlight.set(key, job);
    return job;
  }

  bb.rpc.register(rpcContract, {
    list: async () => {
      const [dashboards, { stackUrl, token }] = await Promise.all([readAll(), config()]);
      return { dashboards, stackUrl, hasToken: token !== null };
    },
    add: ({ url, name }) => add(url, name),
    remove: async ({ id }) => {
      await remove(id);
      return { ok: true as const };
    },
    preview: ({ id, theme, refresh }) => preview(id, theme, refresh === true),
    setToken: async ({ token }) => {
      const { stackUrl } = await config();
      // Check the token before it replaces a token that works.
      await apiGet(stackUrl, token, "/api/search?limit=1");
      await settings.experimental_set({ apiToken: token });
      previews.clear();
      return { ok: true as const };
    },
    clearToken: async () => {
      await settings.experimental_set({ apiToken: null });
      previews.clear();
      return { ok: true as const };
    },
  });

  const usage = [
    "Usage:",
    "  bb grafana list [--json]",
    "  bb grafana add <url> [--name <name>]",
    "  bb grafana remove <id|name>",
  ].join("\n");
  bb.cli.register({
    name: "grafana",
    summary: "List, add, and remove the Grafana dashboards that the Grafana page shows",
    commands: [
      { name: "list", summary: "List the dashboards with their ids and links", usage: "bb grafana list [--json]" },
      { name: "add", summary: "Add a dashboard from its link", usage: "bb grafana add <url> [--name <name>]" },
      { name: "remove", summary: "Remove a dashboard by id or name", usage: "bb grafana remove <id|name>" },
    ],
    async run(argv) {
      const [command, ...rest] = argv;
      try {
        if (command === "list") {
          const flags = new Set(rest);
          const dashboards = await readAll();
          const out = flags.has("--json")
            ? JSON.stringify(dashboards)
            : dashboards.map((dashboard) => `${dashboard.id}\t${dashboard.name}\t${dashboard.url}`).join("\n") ||
              "The list is empty. Add a dashboard with: bb grafana add <url>";
          return { exitCode: 0, stdout: out.slice(0, PLUGIN_CLI_OUTPUT_MAX_BYTES - 200) };
        }
        if (command === "add") {
          const nameAt = rest.indexOf("--name");
          const name = nameAt === -1 ? undefined : rest[nameAt + 1];
          const positional = rest.filter((arg, index) => index !== nameAt && index !== nameAt + 1);
          if (positional.length !== 1 || (nameAt !== -1 && name === undefined)) return { exitCode: 1, stdout: usage };
          const dashboard = await add(positional[0]!, name);
          return { exitCode: 0, stdout: `${dashboard.id}\t${dashboard.name}\t${dashboard.url}` };
        }
        if (command === "remove") {
          const target = rest.join(" ").trim();
          if (target === "") return { exitCode: 1, stdout: usage };
          const found = (await readAll()).filter((dashboard) => dashboard.id === target || dashboard.name === target);
          if (found.length === 0) return { exitCode: 1, stdout: `No dashboard has the id or name "${target}". Run: bb grafana list` };
          if (found.length > 1) return { exitCode: 1, stdout: `${found.length} dashboards have the name "${target}". Remove one by id.` };
          await remove(found[0]!.id);
          return { exitCode: 0, stdout: `Removed ${found[0]!.name}.` };
        }
        return { exitCode: command === undefined || command === "help" ? 0 : 1, stdout: usage };
      } catch (cause) {
        return { exitCode: 1, stdout: cause instanceof Error ? cause.message : String(cause) };
      }
    },
  });
}
