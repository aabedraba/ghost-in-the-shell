/** 1-based, inclusive. */
export interface LineRange {
  start: number;
  end: number;
}

/**
 * The quote that BB's own file and diff viewers add to the chat: a
 * `path:start-end` header, then the whole lines, each line behind `> `. The
 * same shape here means that the agent reads a quote from this plugin and a
 * quote from BB the same way.
 */
export function quoteLines(
  path: string,
  content: string,
  range: LineRange,
): string | null {
  const start = Math.max(1, Math.min(range.start, range.end));
  const end = Math.max(start, range.start, range.end);
  const body = content
    .split(/\r\n|\n|\r/)
    .slice(start - 1, end)
    .join("\n")
    .trimEnd();
  if (body.trim().length === 0) return null;
  const label = start === end ? String(start) : `${start}-${end}`;
  return toQuote(`${path}:${label}\n${body}`);
}

/** For rendered text, which has no source lines to point at. */
export function quoteText(path: string, text: string): string | null {
  const body = text.trim();
  if (body.length === 0) return null;
  return toQuote(`${path}\n${body}`);
}

export function appendQuote(draft: string, quote: string): string {
  return draft === "" ? `${quote}\n` : `${draft}\n${quote}\n`;
}

/** The lines that a text selection between two string offsets touches. */
export function lineRangeAt(
  content: string,
  startOffset: number,
  endOffset: number,
): LineRange {
  const from = Math.min(startOffset, endOffset);
  let to = Math.max(startOffset, endOffset);
  // A selection that stops at the start of a line, as a drag to the left edge
  // or Shift+Down does, does not take any text from that line.
  if (to > from && content.charCodeAt(to - 1) === 10) to -= 1;
  return { start: lineAt(content, from), end: lineAt(content, to) };
}

function lineAt(content: string, offset: number): number {
  let line = 1;
  for (let index = 0; index < offset && index < content.length; index += 1) {
    if (content.charCodeAt(index) === 10) line += 1;
  }
  return line;
}

function toQuote(text: string): string {
  return text
    .split("\n")
    .map((line) => (line.length > 0 ? `> ${line}` : ">"))
    .join("\n");
}
