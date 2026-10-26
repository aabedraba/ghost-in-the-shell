export interface PathEntry {
  kind: "directory" | "file";
  path: string;
}

export interface TreeNode {
  kind: "directory" | "file";
  name: string;
  path: string;
  children: TreeNode[];
}

/**
 * A truncated listing can hold a file without its parent directory, so the
 * tree adds each missing directory.
 */
export function buildTree(entries: readonly PathEntry[]): TreeNode[] {
  const root: TreeNode[] = [];
  const directories = new Map<string, TreeNode>();

  const directory = (path: string): TreeNode[] => {
    if (path === "") return root;
    const known = directories.get(path);
    if (known !== undefined) return known.children;
    const slash = path.lastIndexOf("/");
    const node: TreeNode = { kind: "directory", name: path.slice(slash + 1), path, children: [] };
    directories.set(path, node);
    directory(slash === -1 ? "" : path.slice(0, slash)).push(node);
    return node.children;
  };

  for (const entry of entries) {
    if (entry.kind === "directory") {
      directory(entry.path);
      continue;
    }
    const slash = entry.path.lastIndexOf("/");
    directory(slash === -1 ? "" : entry.path.slice(0, slash)).push({
      kind: "file",
      name: entry.path.slice(slash + 1),
      path: entry.path,
      children: [],
    });
  }

  sortTree(root);
  return root;
}

function sortTree(nodes: TreeNode[]): void {
  nodes.sort((a, b) =>
    a.kind === b.kind
      ? a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" })
      : a.kind === "directory"
        ? -1
        : 1,
  );
  for (const node of nodes) sortTree(node.children);
}
