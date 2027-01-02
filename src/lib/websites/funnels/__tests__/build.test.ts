import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "funnel-build-"));
  vi.stubEnv("WEBSITE_FUNNELS_STORE_PATH", path.join(dir, "funnels.json"));
  vi.stubEnv("WEBSITES_STORE_PATH", path.join(dir, "websites.json"));
  vi.stubEnv("SLUG_REGISTRY_STORE_PATH", path.join(dir, "slugs.json"));
  vi.resetModules();
});
afterEach(() => { vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }); });

describe("building a funnel from a description", () => {
  it("rejects a description with no name and drops unknown steps and markup", async () => {
    const { cleanFunnelSpec } = await import("../build");
    expect(cleanFunnelSpec({ kind: "sales" })).toBeNull();
    const spec = cleanFunnelSpec({ name: "Smile <b>Dental</b>", kind: "nope", steps: [{ type: "bogus" }, { type: "optin", headline: "<img> Free check-up" }] })!;
    expect(spec.kind).toBe("custom");
    expect(spec.name).not.toContain("<");
    expect(spec.steps.map((s) => s.type)).toEqual(["optin"]);
    expect(spec.steps[0].headline).toBe("img Free check-up");
  });

  it("uses the usual steps for the kind and makes joined, unpublished pages", async () => {
    const { buildFunnel, cleanFunnelSpec } = await import("../build");
    const { getFunnel } = await import("../store");
    const { getSite } = await import("@/lib/websites/store");
    const out = buildFunnel(cleanFunnelSpec({ name: "Dental offer", kind: "sales" })!);
    if (!out.ok) throw new Error(out.error);
    const site = getSite(out.siteId)!;
    expect(site.published).toBeNull();
    expect(site.doc.pages.map((p) => p.slug)).toEqual(["sales", "upsell", "downsell", "thankyou"]);
    const { graph } = getFunnel(out.id)!;
    expect(graph.nodes.filter((n) => n.kind === "page")).toHaveLength(4);
    expect(graph.edges).toHaveLength(4);
  });

  it("writes the given words into the page and keeps placeholders for the rest", async () => {
    const { buildFunnel, cleanFunnelSpec } = await import("../build");
    const { getSite } = await import("@/lib/websites/store");
    const out = buildFunnel(cleanFunnelSpec({ name: "Yoga", kind: "custom", steps: [{ type: "optin", headline: "First class free", button: "Book it", bullets: ["Small groups"] }] })!);
    if (!out.ok) throw new Error(out.error);
    const json = JSON.stringify(getSite(out.siteId)!.doc.pages[0].tree);
    expect(json).toContain("First class free");
    expect(json).toContain("Book it");
    expect(json).toContain("Small groups");
    expect(json).toContain("Say what visitors get when they leave their details.");
  });
});
