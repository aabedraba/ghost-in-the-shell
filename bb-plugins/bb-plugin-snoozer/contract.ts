import { defineRpcContract } from '@get-bb/plugin-sdk';
import { z } from 'zod';

export const snoozeRowSchema = z.object({ threadId: z.string(), until: z.number() });

export const rpcContract = defineRpcContract({
  list: {
    input: z.object({}),
    output: z.object({ snoozes: z.array(snoozeRowSchema) }),
  },
  snooze: {
    input: z.object({ threadId: z.string().min(1), until: z.number().int().positive() }),
    output: snoozeRowSchema,
  },
  wake: {
    input: z.object({ threadId: z.string().min(1) }),
    output: z.object({ woke: z.boolean() }),
  },
});
