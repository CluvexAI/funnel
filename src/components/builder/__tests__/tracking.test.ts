// @vitest-environment jsdom
// Tracking code (plan §5.11) — Facebook/Google snippets and live injection.
import { describe, expect, it } from "vitest";
import { injectTrackingCode, normalizeTracking, TRACKING_SNIPPETS } from "../tracking";
import { createFunnelDoc, migrateDoc } from "../model";

describe("tracking code (plan §5.11)", () => {
  it("ships Facebook and Google Ads templates", () => {
    expect(TRACKING_SNIPPETS.map((s) => s.name)).toEqual(["Facebook Pixel", "Google Ads (gtag)"]);

    const facebook = TRACKING_SNIPPETS.find((s) => s.key === "facebook")!;
    expect(facebook.target).toBe("header");
    expect(facebook.code).toContain("fbq('init', 'YOUR_PIXEL_ID')");
    expect(facebook.code).toContain("fbq('track', 'PageView')");

    const google = TRACKING_SNIPPETS.find((s) => s.key === "google-ads")!;
    expect(google.target).toBe("header");
    expect(google.code).toContain("googletagmanager.com/gtag/js?id=AW-XXXXXXXXXX");
    expect(google.code).toContain("gtag('config', 'AW-XXXXXXXXXX')");
  });

  it("normalizes missing tracking payloads", () => {
    expect(normalizeTracking(undefined)).toEqual({ header: "", footer: "" });
    expect(normalizeTracking({ header: "a", footer: 5 })).toEqual({ header: "a", footer: "" });
    expect(normalizeTracking({ header: "<script>x</script>", footer: "y" })).toEqual({ header: "<script>x</script>", footer: "y" });
  });

  it("injects header and footer scripts and cleans them up", () => {
    const cleanup = injectTrackingCode({
      header: "<script>window.__trackingHeader = true;</script>",
      footer: "<script>window.__trackingFooter = true;</script><img src=\"/pixel.gif\" />",
    });

    // Real <script> nodes land in <head>/<body> — the browser executes them,
    // exactly like the Facebook/Google snippets.
    const headScript = document.head.querySelector("script");
    expect(headScript?.textContent).toContain("__trackingHeader");
    expect(document.body.querySelector("script")?.textContent).toContain("__trackingFooter");
    expect(document.body.querySelector('img[src="/pixel.gif"]')).toBeTruthy();

    cleanup();
    expect(document.head.querySelector("script")).toBeNull();
    expect(document.body.querySelector("script")).toBeNull();
    expect(document.body.querySelector('img[src="/pixel.gif"]')).toBeNull();
  });

  it("keeps tracking on the funnel document", () => {
    const doc = createFunnelDoc("lm1", "T", "plum-pink");
    expect(doc.tracking).toEqual({ header: "", footer: "" });

    const migrated = migrateDoc({
      pages: [{ id: "p", name: "P", slug: "p", pageType: "optin", tree: [] }],
      tracking: { header: "<script>x</script>" },
    });
    expect(migrated!.tracking.header).toBe("<script>x</script>");
    expect(migrated!.tracking.footer).toBe("");
  });
});
