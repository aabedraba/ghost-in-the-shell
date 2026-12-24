import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import { experimental_defineHostEntry } from '@get-bb/plugin-sdk/host';
import { z } from 'zod';
import { GH_TIMEOUT_MS, hostContract, type Item, type PullRequestState } from './contract';

const TEXT_LIMIT = 400;

function graphql(host: string, query: string, fields: string[], signal: AbortSignal): Promise<unknown> {
  const args = ['api', 'graphql', '--hostname', host, '-f', `query=${query}`, ...fields];
  return new Promise((resolve, reject) => {
    execFile(
      'gh',
      args,
      {
        cwd: homedir(),
        signal,
        timeout: GH_TIMEOUT_MS,
        maxBuffer: 16 * 1024 * 1024,
        env: { ...process.env, GH_PROMPT_DISABLED: '1', NO_COLOR: '1' },
      },
      (error, stdout, stderr) => {
        if (error === null) {
          resolve(JSON.parse(stdout));
          return;
        }
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          reject(new Error('The GitHub CLI (`gh`) is not on the PATH of this machine. Install it, then run `gh auth login`.'));
          return;
        }
        reject(new Error(`\`gh api graphql\` failed: ${stderr.trim() || error.message}`));
      },
    );
  });
}

const authorSchema = z
  .object({ login: z.string(), __typename: z.string().optional() })
  .nullable()
  .transform(author => ({ login: author?.login ?? 'ghost', bot: author?.__typename === 'Bot' }));

const STATE_FIELDS = `
  title state isDraft baseRefName mergeable reviewDecision updatedAt
  author { login __typename }`;

const stateSchema = z.object({
  title: z.string(),
  state: z.enum(['OPEN', 'CLOSED', 'MERGED']),
  isDraft: z.boolean(),
  baseRefName: z.string(),
  mergeable: z.enum(['MERGEABLE', 'CONFLICTING', 'UNKNOWN']),
  reviewDecision: z.string().nullable(),
  updatedAt: z.string(),
  author: authorSchema,
});

const ITEM_FIELDS = `
  reviewThreads(last: 100) {
    nodes {
      id isResolved
      first: comments(first: 1) { nodes { body url author { login __typename } } }
      last: comments(last: 1) { nodes { createdAt author { login __typename } } }
    }
  }
  reviews(last: 50) { nodes { state body submittedAt url author { login __typename } } }
  comments(last: 50) { nodes { body createdAt url author { login __typename } } }`;

const itemsSchema = z.object({
  reviewThreads: z.object({
    nodes: z.array(
      z.object({
        id: z.string(),
        isResolved: z.boolean(),
        first: z.object({ nodes: z.array(z.object({ body: z.string(), url: z.string(), author: authorSchema })) }),
        last: z.object({ nodes: z.array(z.object({ createdAt: z.string(), author: authorSchema })) }),
      }),
    ),
  }),
  reviews: z.object({
    nodes: z.array(
      z.object({
        state: z.string(),
        body: z.string(),
        submittedAt: z.string().nullable(),
        url: z.string(),
        author: authorSchema,
      }),
    ),
  }),
  comments: z.object({
    nodes: z.array(z.object({ body: z.string(), createdAt: z.string(), url: z.string(), author: authorSchema })),
  }),
});

const envelopeSchema = z.object({
  data: z.object({
    viewer: z.object({ login: z.string() }),
    repository: z.object({ pullRequest: z.unknown() }),
  }),
});

async function readPullRequest<T extends z.ZodType>(
  ref: { host: string; repository: string; number: number },
  fields: string,
  schema: T,
  signal: AbortSignal,
): Promise<{ viewer: string; pullRequest: z.infer<T> }> {
  const [owner, name] = ref.repository.split('/') as [string, string];
  const query = `query($owner: String!, $name: String!, $number: Int!) {
    viewer { login }
    repository(owner: $owner, name: $name) { pullRequest(number: $number) { ${fields} } }
  }`;
  const found = envelopeSchema.parse(
    await graphql(ref.host, query, ['-f', `owner=${owner}`, '-f', `name=${name}`, '-F', `number=${ref.number}`], signal),
  );
  return { viewer: found.data.viewer.login, pullRequest: schema.parse(found.data.repository.pullRequest) };
}

function toState(viewer: string, found: z.infer<typeof stateSchema>): PullRequestState {
  return {
    viewer,
    author: found.author.login,
    title: found.title,
    state: found.state,
    draft: found.isDraft,
    base: found.baseRefName,
    mergeable: found.mergeable,
    approved: found.reviewDecision === 'APPROVED',
    updatedAt: found.updatedAt,
  };
}

function short(text: string): string {
  const trimmed = text.trim();
  return trimmed.length > TEXT_LIMIT ? `${trimmed.slice(0, TEXT_LIMIT)}…` : trimmed;
}

function toItems(found: z.infer<typeof itemsSchema>): Item[] {
  const items: Item[] = [];
  for (const thread of found.reviewThreads.nodes) {
    const first = thread.first.nodes[0];
    const last = thread.last.nodes[0];
    if (first === undefined || last === undefined) continue;
    items.push({
      kind: 'thread',
      nodeId: thread.id,
      resolved: thread.isResolved,
      author: first.author.login,
      bot: first.author.bot,
      lastAuthor: last.author.login,
      at: last.createdAt,
      text: short(first.body),
      url: first.url,
    });
  }
  for (const review of found.reviews.nodes) {
    if (review.submittedAt === null) continue;
    items.push({
      kind: 'review',
      state: review.state,
      author: review.author.login,
      bot: review.author.bot,
      at: review.submittedAt,
      text: short(review.body),
      url: review.url,
    });
  }
  for (const comment of found.comments.nodes) {
    items.push({
      kind: 'comment',
      author: comment.author.login,
      bot: comment.author.bot,
      at: comment.createdAt,
      text: short(comment.body),
      url: comment.url,
    });
  }
  return items;
}

const openPullRequestsSchema = z.object({
  data: z.object({
    search: z.object({
      nodes: z.array(
        z
          .object({ number: z.number(), url: z.string(), baseRefName: z.string(), headRefName: z.string() })
          .partial(),
      ),
    }),
  }),
});

export default experimental_defineHostEntry({
  contract: hostContract,
  handlers: {
    state: async (ref, context) => {
      const found = await readPullRequest(ref, STATE_FIELDS, stateSchema, context.signal);
      return toState(found.viewer, found.pullRequest);
    },
    snapshot: async (ref, context) => {
      const schema = stateSchema.extend(itemsSchema.shape);
      const found = await readPullRequest(ref, STATE_FIELDS + ITEM_FIELDS, schema, context.signal);
      return { ...toState(found.viewer, found.pullRequest), items: toItems(found.pullRequest) };
    },
    openPullRequests: async ({ host, repository }, context) => {
      const query = `query($q: String!) {
        search(query: $q, type: ISSUE, first: 100) {
          nodes { ... on PullRequest { number url baseRefName headRefName } }
        }
      }`;
      const found = openPullRequestsSchema.parse(
        await graphql(host, query, ['-f', `q=repo:${repository} is:pr is:open author:@me`], context.signal),
      );
      return {
        pullRequests: found.data.search.nodes.flatMap(node =>
          node.number !== undefined && node.url !== undefined && node.baseRefName !== undefined && node.headRefName !== undefined
            ? [{ number: node.number, url: node.url, base: node.baseRefName, head: node.headRefName }]
            : [],
        ),
      };
    },
  },
});
