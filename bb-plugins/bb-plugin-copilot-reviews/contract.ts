import { defineRpcContract } from '@get-bb/plugin-sdk';
import { z } from 'zod';

export const CHANGED_CHANNEL = 'copilot-reviews-changed';

/**
 * One review loop of a thread. `waiting` means that Copilot has the request
 * and did not answer yet. `answered` means that the thread got the review of
 * `round`.
 */
export const requestSchema = z.object({
  threadId: z.string(),
  projectId: z.string(),
  hostId: z.string(),
  host: z.string(),
  repository: z.string(),
  number: z.number().int(),
  url: z.string(),
  round: z.number().int().positive(),
  rounds: z.number().int().positive(),
  phase: z.enum(['waiting', 'answered']),
  knownReviewIds: z.array(z.number()),
  automationId: z.string().nullable(),
  requestedAt: z.number(),
});
export type ReviewRequest = z.infer<typeof requestSchema>;

export const requestRowSchema = requestSchema.pick({
  threadId: true,
  number: true,
  url: true,
  round: true,
  rounds: true,
  phase: true,
});
export type RequestRow = z.infer<typeof requestRowSchema>;

export const rpcContract = defineRpcContract({
  status: {
    input: z.object({ threadId: z.string().min(1) }),
    output: z.object({ request: requestRowSchema.nullable() }),
  },
  request: {
    input: z.object({ threadId: z.string().min(1) }),
    output: z.object({ request: requestRowSchema, started: z.boolean() }),
  },
  cancel: {
    input: z.object({ threadId: z.string().min(1) }),
    output: z.object({ canceled: z.boolean() }),
  },
});

const pullRequestRefSchema = z.object({
  host: z.string().min(1),
  repository: z.string().regex(/^[^/\s]+\/[^/\s]+$/),
  number: z.number().int().positive(),
});

export const reviewSchema = z.object({
  id: z.number(),
  login: z.string(),
  url: z.string(),
});
export type Review = z.infer<typeof reviewSchema>;

/** The calls that run `gh` on the machine of the thread, where `gh` has the login. */
export const hostContract = defineRpcContract({
  requestReview: {
    input: pullRequestRefSchema,
    output: z.object({}),
  },
  listReviews: {
    input: pullRequestRefSchema,
    output: z.object({ reviews: z.array(reviewSchema) }),
    experimental_retryable: true,
  },
});
