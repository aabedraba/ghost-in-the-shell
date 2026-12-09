import { defineRpcContract, PLUGIN_CLI_OUTPUT_MAX_BYTES, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { artifactSchema, hostContract, type ListResult } from "./contract";
import { relativeTime } from "./logic";

const SNAPSHOT_KEY = "snapshot";
const HOST_KEY = "hostId";
const HOST_CALL_TIMEOUT_MS = 120_000;
/** The page asks for a new list when it opens and the list is older than this. */
const STALE_AFTER_MS = 10 * 60_000;

const snapshotSchema = z.object({
  hostId: z.string(),
  hostName: z.string(),
  fetchedAt: z.number(),
  artifacts: z.array(artifactSchema),
});
type Snapshot = z.infer<typeof snapshotSchema>;

const hostOptionSchema = z.object({ id: z.string(), name: z.string(), connected: z.boolean() });
type HostOption = z.infer<typeof hostOptionSchema>;

const stateSchema = z.object({
  snapshot: snapshotSchema.nullable(),
  refreshing: z.boolean(),
  lastError: z.string().nullable(),
  hostId: z.string().nullable(),
  hosts: z.array(hostOptionSchema),
});
export type State = z.infer<typeof stateSchema>;

export const rpcContract = defineRpcContract({
  state: { input: z.object({ autoRefresh: z.boolean() }), output: stateSchema },
  refresh: { input: z.null(), output: stateSchema },
  setHost: { input: z.object({ hostId: z.string().min(1) }), output: stateSchema },
});

function message(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

export default async function plugin(bb: BbPluginApi) {
  const host = bb.hosts.experimental_client({ contract: hostContract });
  let inFlight: Promise<void> | null = null;
  let lastError: string | null = null;

  async function readSnapshot(): Promise<Snapshot | null> {
    const stored = await bb.storage.kv.get<unknown>(SNAPSHOT_KEY);
    if (stored === undefined) return null;
    const parsed = snapshotSchema.safeParse(stored);
    if (!parsed.success) {
      bb.log.warn(`The stored artifact list is not valid, so the page waits for a new one: ${parsed.error.message}`);
      return null;
    }
    return parsed.data;
  }

  async function readHostId(): Promise<string | null> {
    const stored = await bb.storage.kv.get<unknown>(HOST_KEY);
    return typeof stored === "string" && stored !== "" ? stored : null;
  }

  async function hostOptions(): Promise<HostOption[]> {
    const hosts = await bb.sdk.hosts.list();
    return hosts
      .filter((entry) => entry.lifecycle.phase === "active")
      .map((entry) => ({ id: entry.id, name: entry.name, connected: entry.status === "connected" }));
  }

  async function listOn(hostId: string): Promise<ListResult> {
    return host.call("listArtifacts", {}, { hostId, timeoutMs: HOST_CALL_TIMEOUT_MS });
  }

  /**
   * Each enrolled machine has its own Claude Code login, and only one of them can
   * be the claude.ai account that owns the artifacts. Without a chosen machine,
   * ask each connected machine and keep the one with the most artifacts.
   */
  async function pickHost(options: HostOption[]): Promise<{ option: HostOption; result: ListResult }> {
    const connected = options.filter((option) => option.connected);
    if (connected.length === 0) throw new Error("No bb machine is connected. Connect the machine that has your Claude Code login, then refresh.");
    const results = await Promise.allSettled(connected.map((option) => listOn(option.id)));
    let best: { option: HostOption; result: ListResult } | null = null;
    const failures: string[] = [];
    results.forEach((outcome, index) => {
      const option = connected[index]!;
      if (outcome.status === "rejected") {
        failures.push(`${option.name}: ${message(outcome.reason)}`);
        return;
      }
      if (best === null || outcome.value.artifacts.length > best.result.artifacts.length) best = { option, result: outcome.value };
    });
    if (best === null) throw new Error(`No machine could list the artifacts. ${failures.join(" ")}`);
    return best;
  }

  async function refreshNow(): Promise<void> {
    const options = await hostOptions();
    const chosen = await readHostId();
    let picked: { option: HostOption; result: ListResult };
    const option = chosen === null ? undefined : options.find((entry) => entry.id === chosen);
    if (option === undefined) {
      picked = await pickHost(options);
      await bb.storage.kv.set(HOST_KEY, picked.option.id);
    } else {
      if (!option.connected) throw new Error(`The machine "${option.name}" is not connected. Connect it, or pick another machine.`);
      picked = { option, result: await listOn(option.id) };
    }
    const snapshot: Snapshot = {
      hostId: picked.option.id,
      hostName: picked.option.name,
      fetchedAt: Date.now(),
      artifacts: picked.result.artifacts,
    };
    await bb.storage.kv.set(SNAPSHOT_KEY, snapshot);
    const cost = picked.result.costUsd === null ? "" : `, $${picked.result.costUsd.toFixed(4)}`;
    bb.log.info(`Listed ${snapshot.artifacts.length} artifacts on ${snapshot.hostName} in ${picked.result.durationMs} ms${cost}.`);
  }

  function refresh(): Promise<void> {
    if (inFlight !== null) return inFlight;
    inFlight = refreshNow()
      .then(
        () => {
          lastError = null;
        },
        (cause: unknown) => {
          lastError = message(cause);
          bb.log.warn(`Could not refresh the artifact list: ${lastError}`);
        },
      )
      .finally(() => {
        inFlight = null;
      });
    return inFlight;
  }

  async function state(): Promise<State> {
    const [snapshot, hostId, hosts] = await Promise.all([readSnapshot(), readHostId(), hostOptions().catch(() => [])]);
    return { snapshot, refreshing: inFlight !== null, lastError, hostId, hosts };
  }

  bb.rpc.register(rpcContract, {
    state: async ({ autoRefresh }) => {
      const snapshot = await readSnapshot();
      if (autoRefresh && inFlight === null && (snapshot === null || Date.now() - snapshot.fetchedAt > STALE_AFTER_MS)) {
        void refresh();
      }
      return state();
    },
    refresh: async () => {
      void refresh();
      return state();
    },
    setHost: async ({ hostId }) => {
      const options = await hostOptions();
      if (!options.some((option) => option.id === hostId)) throw new Error(`bb has no machine with the id "${hostId}".`);
      await bb.storage.kv.set(HOST_KEY, hostId);
      void refresh();
      return state();
    },
  });

  const usage = ["Usage:", "  bb claude-artifacts list [--json] [--refresh] [--mine|--shared]"].join("\n");
  bb.cli.register({
    name: "claude-artifacts",
    summary: "List the artifacts of your claude.ai account",
    commands: [{ name: "list", summary: "List the artifacts with their type, time and link", usage: "bb claude-artifacts list [--json] [--refresh] [--mine|--shared]" }],
    async run(argv) {
      const [command, ...rest] = argv;
      if (command !== "list") return { exitCode: command === undefined || command === "help" ? 0 : 1, stdout: usage };
      const flags = new Set(rest);
      if (flags.has("--refresh") || (await readSnapshot()) === null) await refresh();
      const snapshot = await readSnapshot();
      if (snapshot === null) return { exitCode: 1, stdout: lastError ?? "There is no artifact list yet. Run: bb claude-artifacts list --refresh" };
      const rel = flags.has("--mine") ? "mine" : flags.has("--shared") ? "shared" : null;
      const artifacts = snapshot.artifacts.filter((artifact) => rel === null || artifact.rel === rel);
      const now = Date.now();
      const out = flags.has("--json")
        ? JSON.stringify({ fetchedAt: snapshot.fetchedAt, host: snapshot.hostName, artifacts })
        : [
            `${artifacts.length} artifacts from ${snapshot.hostName}, listed ${relativeTime(snapshot.fetchedAt, now)}.`,
            ...artifacts.map((artifact) => {
              const when = artifact.updatedAt ?? artifact.openedAt;
              return [artifact.rel, artifact.kind, when === null ? "-" : relativeTime(when, now), artifact.title, artifact.url].join("\t");
            }),
          ].join("\n");
      return { exitCode: 0, stdout: out.slice(0, PLUGIN_CLI_OUTPUT_MAX_BYTES - 200) };
    },
  });
}
