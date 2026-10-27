import { describe, expect, it } from "vitest";
import { buildGitMarks, type WorkingTreeStatus } from "./git-status.js";

const badges = (files: { path: string; status: WorkingTreeStatus }[]) =>
  Object.fromEntries([...buildGitMarks(files)].map(([path, mark]) => [path, `${mark.badge} ${mark.tone}`]));

describe("buildGitMarks", () => {
  it.each([
    { status: "M", mark: "M modified" },
    { status: "??", mark: "U untracked" },
    { status: "U", mark: "! conflict" },
    { status: "C", mark: "C added" },
  ] as const)("marks a file with status $status as $mark", ({ status, mark }) => {
    expect(badges([{ path: "a.ts", status }])).toEqual({ "a.ts": mark });
  });

  it("gives every folder above a change the tone of its most urgent change", () => {
    expect(
      badges([
        { path: "src/new.ts", status: "??" },
        { path: "src/lib/edit.ts", status: "M" },
        { path: "src/lib/merge.ts", status: "U" },
        { path: "docs/old.md", status: "D" },
      ]),
    ).toEqual({
      "src/new.ts": "U untracked",
      "src/lib/edit.ts": "M modified",
      "src/lib/merge.ts": "! conflict",
      "docs/old.md": "D deleted",
      src: "• conflict",
      "src/lib": "• conflict",
    });
  });
});
