export type LineChange = "added" | "modified";

/** Line numbers are 1-based, in the file as it is on disk. */
export interface LineChanges {
  lines: ReadonlyMap<number, LineChange>;
  /** Lines with deleted lines just above them. */
  deletedAbove: ReadonlySet<number>;
}

export const NO_LINE_CHANGES: LineChanges = { lines: new Map(), deletedAbove: new Set() };

/**
 * VS Code's quick diff rules: a run of changed lines with no removed line is
 * added, a run with both is modified as a whole, and a run with only removed
 * lines is a deletion between two lines.
 */
export function parseLineChanges(patch: string): LineChanges {
  const lines = new Map<number, LineChange>();
  const deletedAbove = new Set<number>();
  let newLine = 0;
  let removed = 0;
  let added: number[] = [];

  const flush = () => {
    if (added.length === 0 && removed > 0) deletedAbove.add(newLine);
    const kind: LineChange = removed > 0 ? "modified" : "added";
    for (const line of added) lines.set(line, kind);
    removed = 0;
    added = [];
  };

  let inHunk = false;
  for (const text of patch.split("\n")) {
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text);
    if (hunk !== null) {
      flush();
      newLine = Number(hunk[1]);
      inHunk = true;
      continue;
    }
    if (!inHunk) continue;
    if (text.startsWith("+")) {
      added.push(newLine);
      newLine += 1;
    } else if (text.startsWith("-")) {
      removed += 1;
    } else if (text.startsWith(" ")) {
      flush();
      newLine += 1;
    }
    // "\ No newline at end of file" and the blank line at the end change nothing.
  }
  flush();
  return { lines, deletedAbove };
}

export interface GutterColors {
  added: string;
  modified: string;
  deleted: string;
}

/**
 * VS Code's default `editorGutter.*Background` colors, from its Dark+ and
 * Light+ themes.
 */
export const GUTTER_COLORS: Readonly<Record<"dark" | "light", GutterColors>> = {
  dark: { added: "#487E02", modified: "#1B81A8", deleted: "#F14C4C" },
  light: { added: "#48985D", modified: "#2090D3", deleted: "#E51400" },
};

/**
 * Rules for the code cells of BB's source viewer. Each line is a
 * `[data-line="N"]` element with `2ch` of start padding next to the line
 * numbers, and an inset shadow draws the bar inside that padding without a
 * change to the layout. `!important`, so that the viewer's hover and
 * selection rules do not hide the bar.
 */
export function gutterCss(changes: LineChanges, lineCount: number, colors: GutterColors): string {
  const cell = (line: number) => `[data-line="${line}"]`;
  const rules: string[] = [];
  for (const kind of ["added", "modified"] as const) {
    const selectors = [...changes.lines]
      .filter(([, change]) => change === kind)
      .map(([line]) => cell(line));
    if (selectors.length === 0) continue;
    rules.push(`${selectors.join(",")}{box-shadow:inset 3px 0 0 0 ${colors[kind]}!important}`);
  }

  // A deletion shows as a red tick on the edge between two lines. A deletion
  // at the end of the file has no line below it, so it marks the bottom of
  // the last line.
  const above: string[] = [];
  const below: string[] = [];
  for (const line of changes.deletedAbove) {
    if (line <= lineCount) above.push(cell(Math.max(1, line)));
    else below.push(cell(lineCount));
  }
  const tick = (edge: "top" | "bottom") =>
    `background-image:linear-gradient(${colors.deleted},${colors.deleted})!important;` +
    `background-size:1ch 2px!important;background-position:left ${edge}!important;` +
    "background-repeat:no-repeat!important";
  if (above.length > 0) rules.push(`${above.join(",")}{${tick("top")}}`);
  if (below.length > 0) rules.push(`${below.join(",")}{${tick("bottom")}}`);
  return rules.join("\n");
}
