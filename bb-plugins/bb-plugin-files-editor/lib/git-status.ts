/** A working-tree status as bb reports it, from `git status --porcelain`. */
export type WorkingTreeStatus = "?" | "??" | "A" | "C" | "D" | "M" | "R" | "U";

export type GitTone = "modified" | "added" | "deleted" | "renamed" | "untracked" | "conflict";

export interface GitMark {
  tone: GitTone;
  /** VS Code's letter for a file; a dot for a folder that holds changes. */
  badge: string;
  /** Read by a screen reader and shown on hover. */
  label: string;
}

const FILE_MARKS: Readonly<Record<WorkingTreeStatus, GitMark>> = {
  M: { tone: "modified", badge: "M", label: "Modified" },
  A: { tone: "added", badge: "A", label: "Added" },
  C: { tone: "added", badge: "C", label: "Copied" },
  D: { tone: "deleted", badge: "D", label: "Deleted" },
  R: { tone: "renamed", badge: "R", label: "Renamed" },
  U: { tone: "conflict", badge: "!", label: "Conflict" },
  "??": { tone: "untracked", badge: "U", label: "Untracked" },
  "?": { tone: "untracked", badge: "U", label: "Untracked" },
};

// A folder takes the tone of its most urgent change. VS Code does not color a
// folder for a deleted file, so "deleted" has no rank.
const FOLDER_RANK: Readonly<Partial<Record<GitTone, number>>> = {
  conflict: 5,
  modified: 4,
  added: 3,
  renamed: 2,
  untracked: 1,
};

/**
 * VS Code's default `gitDecoration.*ResourceForeground` colors, from its Dark+
 * and Light+ themes, so that the tree reads the same as the VS Code explorer.
 */
export const GIT_TONE_COLORS: Readonly<Record<"dark" | "light", Record<GitTone, string>>> = {
  dark: {
    modified: "#E2C08D",
    added: "#81B88B",
    deleted: "#C74E39",
    renamed: "#73C991",
    untracked: "#73C991",
    conflict: "#E4676B",
  },
  light: {
    modified: "#895503",
    added: "#587C0C",
    deleted: "#AD0707",
    renamed: "#007100",
    untracked: "#007100",
    conflict: "#AD0707",
  },
};

/** The mark of each changed file, and of each folder above one, by path. */
export function buildGitMarks(
  files: readonly {
    path: string;
    status: WorkingTreeStatus;
    insertions?: number | null;
    deletions?: number | null;
  }[],
): ReadonlyMap<string, GitMark> {
  const marks = new Map<string, GitMark>();
  const folderTones = new Map<string, GitTone>();
  for (const { path, status, insertions, deletions } of files) {
    const mark = FILE_MARKS[status];
    const counts =
      typeof insertions === "number" && typeof deletions === "number"
        ? `, +${insertions} −${deletions}`
        : "";
    marks.set(path, { ...mark, label: `${mark.label}${counts}` });
    const rank = FOLDER_RANK[mark.tone];
    if (rank === undefined) continue;
    for (let end = path.lastIndexOf("/"); end > 0; end = path.lastIndexOf("/", end - 1)) {
      const folder = path.slice(0, end);
      const current = folderTones.get(folder);
      if (current !== undefined && (FOLDER_RANK[current] ?? 0) >= rank) continue;
      folderTones.set(folder, mark.tone);
    }
  }
  for (const [folder, tone] of folderTones) {
    marks.set(folder, { tone, badge: "•", label: "Contains changes" });
  }
  return marks;
}
