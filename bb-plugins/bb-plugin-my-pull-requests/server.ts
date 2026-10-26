import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { defineRpcContract, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import {
  CHANGED_CHANNEL,
  linkThreads,
  mentionsPullRequest,
  repositoryFromRemote,
  type PullRequest,
  type ThreadSummary,
} from "./logic";

const linkedThreadSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  title: z.string(),
  branchName: z.string().nullable(),
  archived: z.boolean(),
  updatedAt: z.number(),
  link: z.enum(["branch", "mention"]),
});

const pullRequestRowSchema = z.object({
  number: z.number(),
  title: z.string(),
  url: z.string(),
  repository: z.string(),
  isDraft: z.boolean(),
  updatedAt: z.string(),
  headRefName: z.string(),
  baseRefName: z.string(),
  reviewDecision: z.string().nullable(),
  checks: z.enum(["success", "failure", "pending"]).nullable(),
  projectId: z.string().nullable(),
  threads: z.array(linkedThreadSchema),
});
export type PullRequestRow = z.infer<typeof pullRequestRowSchema>;

const snapshotSchema = z.object({
  pullRequests: z.array(pullRequestRowSchema),
  fetchedAt: z.number(),
});
type Snapshot = z.infer<typeof snapshotSchema>;

const responseSchema = snapshotSchema.extend({
  /** The error of the last background refresh, or null if it passed. The rows are then from `fetchedAt`. */
  refreshError: z.string().nullable(),
});
export type PullRequestsResponse = z.infer<typeof responseSchema>;

export const rpcContract = defineRpcContract({
  pullRequests: {
    input: z.object({ refresh: z.boolean().optional() }),
    output: responseSchema,
  },
  repositoryFilter: {
    input: z.null(),
    output: z.object({ repository: z.string().nullable() }),
  },
  setRepositoryFilter: {
    input: z.object({ repository: z.string().regex(/^[\w.-]+\/[\w.-]+$/).nullable() }),
    output: z.object({ repository: z.string().nullable() }),
  },
});

const CACHE_KEY = "snapshot";
const FILTER_KEY = "repository-filter";

const SEARCH_QUERY = "is:pr is:open author:@me archived:false sort:updated-desc";
const GRAPHQL = `query($q: String!) {
  search(query: $q, type: ISSUE, first: 100) {
    nodes {
      ... on PullRequest {
        number title url isDraft updatedAt headRefName baseRefName reviewDecision
        repository { nameWithOwner }
        commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
      }
    }
  }
}`;

const graphqlSchema = z.object({
  data: z.object({
    search: z.object({
      nodes: z.array(
        z.object({
          number: z.number(),
          title: z.string(),
          url: z.string(),
          isDraft: z.boolean(),
          updatedAt: z.string(),
          headRefName: z.string(),
          baseRefName: z.string(),
          reviewDecision: z.string().nullable(),
          repository: z.object({ nameWithOwner: z.string() }),
          commits: z.object({
            nodes: z.array(
              z.object({
                commit: z.object({
                  statusCheckRollup: z.object({ state: z.string() }).nullable(),
                }),
              }),
            ),
          }),
        }),
      ),
    }),
  }),
});

const CACHE_MS = 30_000;
const SEARCH_CONCURRENCY = 4;
const THREAD_PAGE = 200;

// The bb server can start from a GUI launch, which gives it a PATH without
// the Homebrew directories where gh usually lives.
const GH_PATH = [process.env.PATH, "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"]
  .filter(Boolean)
  .join(":");

const run = promisify(execFile);

function checkState(state: string | undefined): PullRequest["checks"] {
  if (state === "SUCCESS") return "success";
  if (state === "FAILURE" || state === "ERROR") return "failure";
  if (state === "PENDING" || state === "EXPECTED") return "pending";
  return null;
}

async function fetchPullRequests(): Promise<PullRequest[]> {
  let stdout: string;
  try {
    ({ stdout } = await run("gh", ["api", "graphql", "-f", `q=${SEARCH_QUERY}`, "-f", `query=${GRAPHQL}`], {
      env: { ...process.env, PATH: GH_PATH },
      timeout: 30_000,
      maxBuffer: 10 * 1024 * 1024,
    }));
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    throw new Error(
      `Could not read your pull requests from GitHub. Make sure the GitHub CLI is installed and "gh auth status" passes on the bb server. Detail: ${detail}`,
    );
  }
  return graphqlSchema.parse(JSON.parse(stdout)).data.search.nodes.map((node) => ({
    number: node.number,
    title: node.title,
    url: node.url,
    repository: node.repository.nameWithOwner,
    isDraft: node.isDraft,
    updatedAt: node.updatedAt,
    headRefName: node.headRefName,
    baseRefName: node.baseRefName,
    reviewDecision: node.reviewDecision,
    checks: checkState(node.commits.nodes[0]?.commit.statusCheckRollup?.state),
  }));
}

interface ThreadDto {
  id: string;
  projectId: string;
  title: string | null;
  titleFallback: string | null;
  environmentBranchName: string | null;
  archivedAt: number | null;
  updatedAt: number;
}

function summarize(thread: ThreadDto): ThreadSummary {
  return {
    id: thread.id,
    projectId: thread.projectId,
    title: thread.title ?? thread.titleFallback ?? thread.id,
    branchName: thread.environmentBranchName,
    archived: thread.archivedAt !== null,
    updatedAt: thread.updatedAt,
  };
}

async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]!);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

export default async function plugin(bb: BbPluginApi) {
  async function listThreads(): Promise<Map<string, ThreadSummary>> {
    const threads = new Map<string, ThreadSummary>();
    for (const archived of [false, true]) {
      for (let offset = 0; ; offset += THREAD_PAGE) {
        const page = await bb.sdk.threads.list({ archived, limit: THREAD_PAGE, offset });
        for (const thread of page) threads.set(thread.id, summarize(thread));
        if (page.length < THREAD_PAGE) break;
      }
    }
    return threads;
  }

  async function mentions(pullRequest: PullRequest, threads: Map<string, ThreadSummary>): Promise<Set<string>> {
    const found = new Set<string>();
    try {
      const result = await bb.sdk.threads.search({
        query: `${pullRequest.repository}/pull/${pullRequest.number}`,
        limitPerGroup: "50",
      });
      for (const { thread, matches } of [...result.active.results, ...result.archived.results]) {
        if (!matches.some((match) => mentionsPullRequest(match.text, pullRequest.number))) continue;
        found.add(thread.id);
        if (!threads.has(thread.id)) threads.set(thread.id, summarize(thread));
      }
    } catch (cause) {
      bb.log.warn(`Thread search failed for ${pullRequest.url}: ${String(cause)}`);
    }
    return found;
  }

  async function build(): Promise<Snapshot> {
    const [pullRequests, threads, projects] = await Promise.all([
      fetchPullRequests(),
      listThreads(),
      bb.sdk.projects.list(),
    ]);
    const projectsByRepository = new Map<string, string[]>();
    for (const project of projects) {
      const repository = repositoryFromRemote(project.gitRemoteUrl);
      if (repository === null) continue;
      projectsByRepository.set(repository, [...(projectsByRepository.get(repository) ?? []), project.id]);
    }
    const mentioned = await mapLimit(pullRequests, SEARCH_CONCURRENCY, (pullRequest) =>
      mentions(pullRequest, threads),
    );
    return {
      fetchedAt: Date.now(),
      pullRequests: pullRequests.map((pullRequest, index) => {
        const projectIds = projectsByRepository.get(pullRequest.repository.toLowerCase()) ?? [];
        return {
          ...pullRequest,
          projectId: projectIds[0] ?? null,
          threads: linkThreads({
            pullRequest,
            projectIds,
            threads: threads.values(),
            mentionedThreadIds: mentioned[index]!,
          }),
        };
      }),
    };
  }

  // The GitHub call is almost all of the build time, so a read never waits
  // for it when there is a snapshot. A stale read starts a background build
  // and the page reloads when CHANGED_CHANNEL fires. The kv copy makes the
  // first page open after a server restart fast too.
  let cached: Snapshot | null = null;
  let refreshError: string | null = null;
  let inFlight: Promise<Snapshot> | null = null;
  const stored = snapshotSchema.safeParse(await bb.storage.kv.get(CACHE_KEY));
  if (stored.success) cached = stored.data;

  function rebuild(): Promise<Snapshot> {
    inFlight ??= build()
      .then(async (value) => {
        cached = value;
        refreshError = null;
        await bb.storage.kv.set(CACHE_KEY, value).catch((cause: unknown) => {
          bb.log.warn(`Could not store the snapshot: ${String(cause)}`);
        });
        bb.realtime.publish(CHANGED_CHANNEL, { fetchedAt: value.fetchedAt });
        return value;
      })
      .finally(() => (inFlight = null));
    return inFlight;
  }

  async function snapshot(refresh: boolean): Promise<PullRequestsResponse> {
    if (refresh || cached === null) {
      const value = await rebuild();
      return { ...value, refreshError: null };
    }
    if (Date.now() - cached.fetchedAt >= CACHE_MS) {
      rebuild().catch((cause: unknown) => {
        refreshError = cause instanceof Error ? cause.message : String(cause);
        bb.log.warn(`Background refresh failed: ${refreshError}`);
      });
    }
    return { ...cached, refreshError };
  }

  bb.rpc.register(rpcContract, {
    pullRequests: ({ refresh }) => snapshot(refresh === true),
    repositoryFilter: async () => ({ repository: (await bb.storage.kv.get<string>(FILTER_KEY)) ?? null }),
    setRepositoryFilter: async ({ repository }) => {
      if (repository === null) await bb.storage.kv.delete(FILTER_KEY);
      else await bb.storage.kv.set(FILTER_KEY, repository);
      return { repository };
    },
  });

  const usage = "Usage: bb my-pull-requests list [--refresh] [--json]";
  bb.cli.register({
    name: "my-pull-requests",
    summary: "List your open pull requests and the bb threads linked to each",
    commands: [{ name: "list", summary: "List open pull requests and their threads", usage }],
    async run(argv) {
      const flags = new Set(argv.filter((arg) => arg.startsWith("--")));
      const [command, ...rest] = argv.filter((arg) => !arg.startsWith("--"));
      if (command !== "list" || rest.length > 0) {
        return { exitCode: command === undefined || command === "help" ? 0 : 1, stdout: usage };
      }
      const value = await snapshot(flags.has("--refresh"));
      if (flags.has("--json")) return { exitCode: 0, stdout: JSON.stringify(value) };
      const lines = value.pullRequests.flatMap((pullRequest) => [
        `${pullRequest.repository}#${pullRequest.number}${pullRequest.isDraft ? " (draft)" : ""}  ${pullRequest.title}`,
        ...(pullRequest.threads.length === 0
          ? ["  no thread"]
          : pullRequest.threads.map(
              (thread) =>
                `  ${thread.id}  ${thread.link}${thread.archived ? ", archived" : ""}  ${thread.title}`,
            )),
      ]);
      return { exitCode: 0, stdout: lines.length === 0 ? "You have no open pull requests." : lines.join("\n") };
    },
  });
}
