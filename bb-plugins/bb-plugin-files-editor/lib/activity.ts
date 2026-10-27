import type { ResolvedScope } from "../server.js";

/** What the server publishes on `files-editor/activity` for a thread. */
export interface ThreadActivity {
  threadId: string;
  environmentId: string | null;
  projectId: string;
  /** True when the agent stopped, false while it works. */
  idle: boolean;
}

export function parseActivity(payload: unknown): ThreadActivity | null {
  if (typeof payload !== "object" || payload === null) return null;
  const value = payload as Record<string, unknown>;
  if (
    typeof value.threadId !== "string" ||
    typeof value.projectId !== "string" ||
    typeof value.idle !== "boolean" ||
    (value.environmentId !== null && typeof value.environmentId !== "string")
  ) {
    return null;
  }
  return {
    threadId: value.threadId,
    environmentId: value.environmentId,
    projectId: value.projectId,
    idle: value.idle,
  };
}

/** Whether the agent of that thread can change files in this workspace. */
export function isActivityFor(
  workspace: Pick<ResolvedScope, "environmentId" | "projectId"> | null,
  activity: ThreadActivity,
): boolean {
  if (workspace === null) return false;
  if (workspace.environmentId !== null) {
    return workspace.environmentId === activity.environmentId;
  }
  // A project checkout has no environment id here, but the threads that edit
  // it do. Any thread of the project can be one of them, and an extra check
  // costs only a hash comparison.
  return workspace.projectId === activity.projectId;
}
