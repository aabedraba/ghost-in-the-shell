import { describe, expect, it } from "vitest";
import { previewRequest } from "./logic";

describe("previewRequest", () => {
  it.each([
    ["https://api.excalidraw.com/api/v1/scenes/abc/preview", true],
    ["/scenes/abc/preview", true],
    ["https://storage.googleapis.com/bucket/abc.png", false],
    ["https://api.excalidraw.com.evil.example/abc.png", false],
  ])("sends the key to %s: %s", (url, sendsKey) => {
    expect("Authorization" in previewRequest(url, "sk-test").headers).toBe(sendsKey);
  });

  it("refuses a URL that is not HTTPS", () => {
    expect(() => previewRequest("http://api.excalidraw.com/a.png", "sk-test")).toThrow(/HTTPS/);
  });
});
