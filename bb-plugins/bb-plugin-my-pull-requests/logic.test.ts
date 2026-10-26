import { describe, expect, it } from "vitest";
import { linkThreads, mentionsPullRequest, repositoryFromRemote, type PullRequest, type ThreadSummary } from "./logic";

const pullRequest: PullRequest = {
  number: 85,
  title: "Move the layer commands",
  url: "https://github.com/tatreez-io/app/pull/85",
  repository: "tatreez-io/app",
  isDraft: false,
  updatedAt: "2026-10-23T23:03:12Z",
  headRefName: "bb/layer-commands-step-5-thr_pi8jrs33k3",
  baseRefName: "main",
  reviewDecision: null,
  checks: null,
};

function thread(overrides: Partial<ThreadSummary> & Pick<ThreadSummary, "id">): ThreadSummary {
  return { projectId: "proj_app", title: overrides.id, branchName: null, archived: false, updatedAt: 0, ...overrides };
}

describe("repositoryFromRemote", () => {
  it.each([
    ["https://github.com/unikraft-cloud/console.git", "unikraft-cloud/console"],
    ["git@github.com:Tatreez-io/App.git", "tatreez-io/app"],
    ["ssh://git@github.com/owner/repo/", "owner/repo"],
    ["https://gitlab.com/owner/repo.git", null],
    [null, null],
  ])("%s gives %s", (remote, expected) => {
    expect(repositoryFromRemote(remote)).toBe(expected);
  });
});

describe("mentionsPullRequest", () => {
  it.each([
    ["see https://github.com/tatreez-io/app/pull/85", true],
    ["a reviewer for #85 and #86", true],
    ["see https://github.com/tatreez-io/app/pull/850", false],
    ["#850 only", false],
    ["85 alone", false],
  ])("%s gives %s", (text, expected) => {
    expect(mentionsPullRequest(text, 85)).toBe(expected);
  });
});

describe("linkThreads", () => {
  it("links branch threads before mentions, and archived threads last in each group", () => {
    const linked = linkThreads({
      pullRequest,
      projectIds: ["proj_app"],
      mentionedThreadIds: new Set(["thr_review", "thr_old_review", "thr_pi8jrs33k3"]),
      threads: [
        thread({ id: "thr_old_review", updatedAt: 5 }),
        thread({ id: "thr_review", updatedAt: 1 }),
        thread({ id: "thr_archived_on_branch", branchName: pullRequest.headRefName, archived: true, updatedAt: 9 }),
        // The branch name carries this thread's id, so it made the pull request even if its worktree moved on.
        thread({ id: "thr_pi8jrs33k3", branchName: "main", updatedAt: 2 }),
        thread({ id: "thr_other_repo", projectId: "proj_other", branchName: pullRequest.headRefName }),
        thread({ id: "thr_unrelated" }),
      ],
    });
    expect(linked.map(({ id, link }) => [id, link])).toEqual([
      ["thr_pi8jrs33k3", "branch"],
      ["thr_archived_on_branch", "branch"],
      ["thr_old_review", "mention"],
      ["thr_review", "mention"],
    ]);
  });
});
