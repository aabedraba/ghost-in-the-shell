import { describe, expect, it } from "vitest";
import { parseStream } from "./logic";

const line = (value: unknown) => JSON.stringify(value);

function toolResult(parts: Array<{ type: string; text: string }>) {
  return line({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: parts }] } });
}

const doc = {
  slug: "a",
  title: "Usage-billing meeting",
  rel: "mine",
  updated_at: "2026-12-08T17:07:18Z",
  last_opened_by_you: "2026-12-08T17:45:51Z",
  url: "https://claude.ai/artifact/AAA",
  type_title: "Docs",
  made_from_type: true,
};
const page = {
  slug: "b",
  title: "CPU Billing Decision",
  rel: "shared",
  shared_with_you: "individually",
  updated_at: "2026-11-13T10:00:00Z",
  url: "https://claude.ai/artifact/BBB",
  kind: "web page, not a Doc",
  pinned: true,
};

describe("parseStream", () => {
  it("reads the JSON listing next to the text notice, merges pages by slug and sorts pinned first", () => {
    const stdout = [
      line({ type: "system", subtype: "init", tools: [] }),
      toolResult([
        { type: "text", text: "<artifact-content-authored-by-others/>\nThis result includes Artifact content written by people other than the user." },
        { type: "text", text: JSON.stringify({ artifacts: [doc, { ...page, title: "old title" }] }) },
      ]),
      toolResult([{ type: "text", text: JSON.stringify({ artifacts: [page], note: "last page" }) }]),
      "not json",
      line({ type: "result", subtype: "success", is_error: false, total_cost_usd: 0.0028 }),
    ].join("\n");

    expect(parseStream(stdout)).toEqual({
      artifacts: [
        expect.objectContaining({ slug: "b", title: "CPU Billing Decision", kind: "Page", rel: "shared", pinned: true, openedAt: null }),
        expect.objectContaining({ slug: "a", kind: "Docs", rel: "mine", updatedAt: Date.parse(doc.updated_at) }),
      ],
      costUsd: 0.0028,
      error: null,
    });
  });

  it.each([
    ["a failed run", line({ type: "result", subtype: "success", is_error: true, result: "Not logged in · Please run /login" }), "Not logged in · Please run /login"],
    ["a run with only the text listing", toolResult([{ type: "text", text: "26 published artifacts:\n- (mine, Docs) A — https://claude.ai/artifact/AAA" }]), "claude returned no artifact listing."],
  ])("reports %s as an error with no artifacts", (_name, stdout, error) => {
    expect(parseStream(stdout)).toMatchObject({ artifacts: [], error });
  });
});
