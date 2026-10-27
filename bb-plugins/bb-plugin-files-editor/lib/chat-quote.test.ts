import { describe, expect, it } from "vitest";
import { appendQuote, lineRangeAt, quoteLines, quoteText } from "./chat-quote.js";

const file = "import a from 'a';\n\nexport function f() {\n  return a;\n}\n";

describe("quoteLines", () => {
  it.each([
    {
      name: "a range of whole lines, blank ones as a bare >",
      range: { start: 1, end: 3 },
      quote: "> src/f.ts:1-3\n> import a from 'a';\n>\n> export function f() {",
    },
    {
      name: "one line, with its indent",
      range: { start: 4, end: 4 },
      quote: "> src/f.ts:4\n>   return a;",
    },
    {
      name: "a range given end first",
      range: { start: 5, end: 4 },
      quote: "> src/f.ts:4-5\n>   return a;\n> }",
    },
  ])("quotes $name", ({ range, quote }) => {
    expect(quoteLines("src/f.ts", file, range)).toBe(quote);
  });

  it("reads CRLF files line by line", () => {
    expect(quoteLines("a.txt", "one\r\ntwo\r\n", { start: 2, end: 2 })).toBe(
      "> a.txt:2\n> two",
    );
  });

  it("quotes nothing when the lines hold only whitespace", () => {
    expect(quoteLines("src/f.ts", file, { start: 2, end: 2 })).toBeNull();
  });
});

describe("quoteText", () => {
  it("puts the path above rendered text", () => {
    expect(quoteText("README.md", "  Install it.\n\nRun it.  ")).toBe(
      "> README.md\n> Install it.\n>\n> Run it.",
    );
  });
});

describe("appendQuote", () => {
  it.each([
    { draft: "", next: "> q\n" },
    { draft: "Look at this:", next: "Look at this:\n> q\n" },
  ])("adds the quote on its own lines after $draft", ({ draft, next }) => {
    expect(appendQuote(draft, "> q")).toBe(next);
  });
});

describe("lineRangeAt", () => {
  it.each([
    { name: "inside one line", from: 21, to: 27, range: { start: 3, end: 3 } },
    { name: "across lines, backwards", from: 45, to: 3, range: { start: 1, end: 4 } },
    {
      name: "up to the start of the next line, without that line",
      from: 20,
      to: 42,
      range: { start: 3, end: 3 },
    },
  ])("maps a selection $name", ({ from, to, range }) => {
    expect(lineRangeAt(file, from, to)).toEqual(range);
  });
});
