import { describe, expect, it } from "vitest";
import { isActivityFor, parseActivity, type ThreadActivity } from "./activity.js";

const activity: ThreadActivity = {
  threadId: "thr_1",
  environmentId: "env_worktree",
  projectId: "proj_1",
  idle: false,
};

describe("isActivityFor", () => {
  it.each([
    { name: "the same worktree", workspace: { environmentId: "env_worktree", projectId: "proj_1" }, matches: true },
    { name: "another worktree of the project", workspace: { environmentId: "env_other", projectId: "proj_1" }, matches: false },
    { name: "the project checkout", workspace: { environmentId: null, projectId: "proj_1" }, matches: true },
    { name: "another project's checkout", workspace: { environmentId: null, projectId: "proj_2" }, matches: false },
    { name: "a workspace that is not resolved yet", workspace: null, matches: false },
  ])("matches $name: $matches", ({ workspace, matches }) => {
    expect(isActivityFor(workspace, activity)).toBe(matches);
  });
});

describe("parseActivity", () => {
  it("reads a payload from the server", () => {
    expect(parseActivity({ ...activity, environmentId: null })).toEqual({
      ...activity,
      environmentId: null,
    });
  });

  it.each([null, "idle", { ...activity, idle: "yes" }, { ...activity, projectId: undefined }])(
    "rejects %j",
    (payload) => {
      expect(parseActivity(payload)).toBeNull();
    },
  );
});
