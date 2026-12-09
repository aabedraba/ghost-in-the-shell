import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";

export const artifactSchema = z.object({
  slug: z.string().min(1),
  title: z.string(),
  url: z.string().url(),
  kind: z.string(),
  rel: z.enum(["mine", "shared"]),
  updatedAt: z.number().nullable(),
  openedAt: z.number().nullable(),
  pinned: z.boolean(),
  audience: z.string().nullable(),
});
export type Artifact = z.infer<typeof artifactSchema>;

export const listResultSchema = z.object({
  artifacts: z.array(artifactSchema),
  costUsd: z.number().nullable(),
  durationMs: z.number(),
});
export type ListResult = z.infer<typeof listResultSchema>;

export const hostContract = defineRpcContract({
  listArtifacts: {
    input: z.object({}).strict(),
    output: listResultSchema,
    experimental_retryable: true,
  },
});
