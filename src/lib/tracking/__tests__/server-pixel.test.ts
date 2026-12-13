// The pasted pixel base code must be in the server HTML (Meta's check reads it) and must not run on a preview.
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/sync/store", () => ({
  publicPage: (key: string) =>
    key === "guided" ? { funnel: { trackingBase: "<script>fbq('init','111');</script><noscript><img src=\"x\"/></noscript>" }, builder: null }
    : key === "built" ? { funnel: { trackingBase: "<script>OLD()</script>" }, builder: { tracking: { header: "<script src=\"https://a.test/t.js\"></script><script>gtag('config','AW-1')</script>", footer: "" } } }
    : { funnel: null, builder: null },
}));
import { guardPreview, serverPixelHtml } from "../server-pixel";

describe("server pixel html", () => {
  it("returns the guided funnel's base code, guarded for preview, with the noscript tag untouched", () => {
    const h = serverPixelHtml("guided");
    expect(h).toContain("fbq('init','111');");
    expect(h).toContain("preview=true");
    expect(h).toContain("<noscript><img src=\"x\"/></noscript>");
  });
  it("uses the builder document's header code when the page is a builder page, and leaves loader scripts (src) alone", () => {
    const h = serverPixelHtml("built");
    expect(h).toContain("gtag('config','AW-1')");
    expect(h).not.toContain("OLD()");
    expect(h).toContain('<script src="https://a.test/t.js"></script>');
  });
  it("is empty for an unknown or oversized slug", () => {
    expect(serverPixelHtml("nope")).toBe("");
    expect(serverPixelHtml("x".repeat(200))).toBe("");
    expect(guardPreview("")).toBe("");
  });
});
