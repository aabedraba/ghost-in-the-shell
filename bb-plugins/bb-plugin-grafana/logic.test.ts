import { describe, expect, it } from "vitest";
import { nameFromSlug, parseDashboardUrl, renderUrl, sameStack, summaryChips } from "./logic";

const LINK =
  "https://unikraft.grafana.net/d/http-apis-overview/http-apis-overview?from=now-6h&to=now&timezone=utc&var-datasource=grafanacloud-prom&var-env=production&var-service=consoled&var-exclude_routes=%2Fhealthz%7C%2Freadyz%7C%2Flivez%7C%2Fmetrics&refresh=1m";

describe("parseDashboardUrl", () => {
  it("reads the origin, the uid, and the slug", () => {
    const parsed = parseDashboardUrl(LINK);
    expect(parsed.origin).toBe("https://unikraft.grafana.net");
    expect(parsed.uid).toBe("http-apis-overview");
    expect(parsed.slug).toBe("http-apis-overview");
    expect(parsed.params.get("var-env")).toBe("production");
  });

  it("accepts a link without a slug", () => {
    expect(parseDashboardUrl("https://g.example/d/abc123").slug).toBe("");
  });

  it.each([
    ["not a url", /not a URL/],
    ["ftp://g.example/d/abc", /https/],
    ["https://g.example/dashboards/f/abc/folder", /not a dashboard link/],
    ["https://g.example/explore", /not a dashboard link/],
  ])("refuses %s", (raw, message) => {
    expect(() => parseDashboardUrl(raw)).toThrow(message);
  });
});

describe("renderUrl", () => {
  it("keeps the time range and the variables, drops refresh, and adds the render options", () => {
    const url = new URL(renderUrl(parseDashboardUrl(LINK), { theme: "dark" }));
    expect(url.pathname).toBe("/render/d/http-apis-overview/http-apis-overview");
    expect(url.searchParams.get("refresh")).toBeNull();
    expect(url.searchParams.get("from")).toBe("now-6h");
    expect(url.searchParams.get("var-exclude_routes")).toBe("/healthz|/readyz|/livez|/metrics");
    expect(url.searchParams.get("width")).toBe("1200");
    expect(url.searchParams.get("height")).toBe("675");
    expect(url.searchParams.get("theme")).toBe("dark");
    expect(url.searchParams.has("kiosk")).toBe(true);
  });
});

describe("summaryChips", () => {
  it("turns the time range and each variable into a chip", () => {
    expect(summaryChips(parseDashboardUrl(LINK).params)).toEqual([
      { label: "time", value: "last 6h" },
      { label: "datasource", value: "grafanacloud-prom" },
      { label: "env", value: "production" },
      { label: "service", value: "consoled" },
      { label: "exclude_routes", value: "/healthz|/readyz|/livez…" },
    ]);
  });

  it("shows an absolute range as it is", () => {
    const chips = summaryChips(new URLSearchParams("from=1700000000000&to=1700003600000"));
    expect(chips).toEqual([{ label: "time", value: "1700000000000 to 1700003600000" }]);
  });
});

describe("nameFromSlug", () => {
  it.each([
    ["http-apis-overview", "Http apis overview"],
    ["", "Dashboard"],
    ["k8s_cluster", "K8s cluster"],
  ])("names %s as %s", (slug, name) => {
    expect(nameFromSlug(slug)).toBe(name);
  });
});

describe("sameStack", () => {
  it.each([
    ["https://unikraft.grafana.net", "https://unikraft.grafana.net", true],
    ["https://unikraft.grafana.net/", "https://unikraft.grafana.net", true],
    ["https://unikraft.grafana.net", "https://unikraft.grafana.net.evil.example", false],
    ["not a url", "https://unikraft.grafana.net", false],
  ])("%s and %s: %s", (stack, origin, same) => {
    expect(sameStack(stack, origin)).toBe(same);
  });
});
