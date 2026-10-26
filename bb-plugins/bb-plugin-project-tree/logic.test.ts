import { describe, expect, it } from "vitest";
import { buildTree, type TreeNode } from "./logic";

const shape = (nodes: TreeNode[]): unknown[] =>
  nodes.map((node) => (node.kind === "file" ? node.name : { [node.name]: shape(node.children) }));

describe("buildTree", () => {
  it("puts directories first, sorts names naturally, and adds missing parents", () => {
    const tree = buildTree([
      { kind: "file", path: "README.md" },
      { kind: "file", path: "src/b10.ts" },
      { kind: "file", path: "src/B2.ts" },
      { kind: "directory", path: "src" },
      { kind: "file", path: "docs/adr/0001.md" },
      { kind: "file", path: ".gitignore" },
    ]);

    expect(shape(tree)).toEqual([
      { docs: [{ adr: ["0001.md"] }] },
      { src: ["B2.ts", "b10.ts"] },
      ".gitignore",
      "README.md",
    ]);
  });
});
