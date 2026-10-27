import { describe, expect, it } from "vitest";
import { GUTTER_COLORS, gutterCss, parseLineChanges } from "./line-changes.js";

const header = "diff --git a/f b/f\nindex 1..2 100644\n--- a/f\n+++ b/f\n";

const summary = (patch: string) => {
  const { lines, deletedAbove } = parseLineChanges(header + patch);
  return { lines: Object.fromEntries(lines), deletedAbove: [...deletedAbove] };
};

describe("parseLineChanges", () => {
  it.each([
    {
      name: "an added line between context lines",
      patch: "@@ -50,3 +50,4 @@ else\n a\n b\n+c\n d\n",
      result: { lines: { 52: "added" }, deletedAbove: [] },
    },
    {
      name: "a replaced last line without a newline, as modified",
      patch:
        "@@ -79,2 +79,4 @@\n a\n-old\n\\ No newline at end of file\n+new\n+more\n+last\n",
      result: { lines: { 80: "modified", 81: "modified", 82: "modified" }, deletedAbove: [] },
    },
    {
      name: "removed lines, as a deletion above the next line",
      patch: "@@ -1,4 +1,2 @@\n a\n-b\n-c\n d\n",
      result: { lines: {}, deletedAbove: [2] },
    },
    {
      name: "two hunks, each from its own start line",
      patch: "@@ -1,2 +1,3 @@\n+top\n a\n b\n@@ -40,2 +41,2 @@\n x\n-y\n+z\n",
      result: { lines: { 1: "added", 42: "modified" }, deletedAbove: [] },
    },
  ])("reads $name", ({ patch, result }) => {
    expect(summary(patch)).toEqual(result);
  });

  it("finds no changes in an empty patch", () => {
    expect(summary("")).toEqual({ lines: {}, deletedAbove: [] });
  });
});

describe("gutterCss", () => {
  it("marks a deletion past the last line at the bottom of the last line", () => {
    const changes = parseLineChanges(`${header}@@ -1,3 +1,2 @@\n a\n b\n-c\n`);
    const css = gutterCss(changes, 2, GUTTER_COLORS.dark);
    expect(css).toContain('[data-line="2"]{background-image');
    expect(css).toContain("background-position:left bottom");
  });

  it("colors each changed line by its kind", () => {
    const changes = parseLineChanges(`${header}@@ -1,1 +1,2 @@\n-a\n+b\n+c\n`);
    expect(gutterCss(changes, 2, GUTTER_COLORS.light)).toBe(
      '[data-line="1"],[data-line="2"]{box-shadow:inset 3px 0 0 0 #2090D3!important}',
    );
  });
});
