import { defineRpcContract } from '@get-bb/plugin-sdk';
import { z } from 'zod';

export const HOST_CALL_TIMEOUT_MS = 30_000;
// bb sends a retryable host call again at half of its timeout, so the one `gh` run of a call must end before that time.
export const GH_TIMEOUT_MS = HOST_CALL_TIMEOUT_MS / 2 - 3_000;

export const watchSchema = z.object({
  threadId: z.string(),
  projectId: z.string(),
  hostId: z.string(),
  host: z.string(),
  repository: z.string(),
  number: z.number().int(),
  url: z.string(),
  origin: z.enum(['stack', 'branch', 'manual']),
  title: z.string(),
  draft: z.boolean(),
  base: z.string(),
  conflict: z.boolean(),
  conflictSince: z.string().nullable().default(null),
  approved: z.boolean(),
  personReviewed: z.boolean(),
  since: z.string(),
  batchFrom: z.string(),
  backlogPending: z.boolean(),
  seenUpdatedAt: z.string().nullable(),
  openFromAgents: z.number().int(),
  openFromPersons: z.number().int(),
});
export type Watch = z.infer<typeof watchSchema>;

const pullRequestRefSchema = z.object({
  host: z.string().min(1),
  repository: z.string().regex(/^[^/\s]+\/[^/\s]+$/),
  number: z.number().int().positive(),
});

const itemBase = {
  author: z.string(),
  bot: z.boolean(),
  at: z.string(),
  text: z.string(),
  url: z.string(),
};

export const itemSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('thread'), nodeId: z.string(), resolved: z.boolean(), lastAuthor: z.string(), ...itemBase }),
  z.object({ kind: z.literal('review'), state: z.string(), ...itemBase }),
  z.object({ kind: z.literal('comment'), ...itemBase }),
]);
export type Item = z.infer<typeof itemSchema>;
export type ThreadItem = Extract<Item, { kind: 'thread' }>;

export const pullRequestStateSchema = z.object({
  viewer: z.string(),
  author: z.string(),
  title: z.string(),
  state: z.enum(['OPEN', 'CLOSED', 'MERGED']),
  draft: z.boolean(),
  base: z.string(),
  mergeable: z.enum(['MERGEABLE', 'CONFLICTING', 'UNKNOWN']),
  approved: z.boolean(),
  updatedAt: z.string(),
});
export type PullRequestState = z.infer<typeof pullRequestStateSchema>;

export const snapshotSchema = pullRequestStateSchema.extend({ items: z.array(itemSchema) });
export type Snapshot = z.infer<typeof snapshotSchema>;

export const stackEntrySchema = z.object({
  number: z.number().int(),
  url: z.string(),
  base: z.string(),
  head: z.string(),
});
export type StackEntry = z.infer<typeof stackEntrySchema>;

export const hostContract = defineRpcContract({
  state: {
    input: pullRequestRefSchema,
    output: pullRequestStateSchema,
    experimental_retryable: true,
  },
  snapshot: {
    input: pullRequestRefSchema,
    output: snapshotSchema,
    experimental_retryable: true,
  },
  openPullRequests: {
    input: pullRequestRefSchema.omit({ number: true }),
    output: z.object({ pullRequests: z.array(stackEntrySchema) }),
    experimental_retryable: true,
  },
});
