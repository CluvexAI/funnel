import { describe, expect, it, vi } from "vitest";
import { migrateDoc, type FunnelDoc } from "@/components/builder/model";
import { normalizeSeo, normalizeSite } from "@/components/builder/site-seo";
import { pageHealth } from "../page-health";
import { PageSeoUnavailable, suggestPageSeo } from "../page-seo-ai";
import { jsonLd, resolveSeo, sitemapXml } from "../seo";

vi.mock("@/lib/agents/use", () => ({ openAgentCall: () => ({ stopped: false, maxTokens: 500, system: (s: string) => s, log: () => undefined }) }));

const where = { origin: "https://example.com", prefix: "" };
const doc = (extra: Record<string, unknown> = {}, seo?: Record<string, unknown>): FunnelDoc =>
  migrateDoc({ title: "Smile", pages: [{ id: "p1", name: "Home", slug: "home", tree: [], ...(seo ? { seo } : {}) }], ...extra })!;

describe("page search settings", () => {
  it("stores only what was filled in, so older documents stay as they were", () => {
    expect(normalizeSeo({})).toEqual({ title: "", description: "", image: "", noindex: false });
    expect(normalizeSite({})).not.toHaveProperty("hidden");
    expect(normalizeSeo({ lang: "<x>", schema: "nope", faqs: [{ q: "Open?", a: "" }], ogTitle: "Hi" })).toEqual({ title: "", description: "", image: "", noindex: false, ogTitle: "Hi" });
  });

  it("applies site defaults and the page's own choices when the site is served", () => {
    const d = doc({ site: { businessName: "Smile", titleSuffix: "· Pune", description: "Gentle dental care for families." } }, { title: "Dentist", schema: "service", showUpdated: true, faqs: [{ q: "Open Sunday?", a: "No." }], noSitemap: true, lang: "hi" });
    const r = resolveSeo(d, d.pages[0], "Smile", where);
    expect([r.title, r.description, r.lang]).toEqual(["Dentist · Pune", "Gentle dental care for families.", "hi"]);
    const graph = JSON.stringify(jsonLd(d, d.pages[0], "Smile", where, Date.UTC(2027, 0, 1)));
    for (const part of ['"Service"', "2027-01-01", "Open Sunday?"]) expect(graph).toContain(part);
    expect(sitemapXml(d, where, Date.now())).not.toContain("<loc>");
  });

  it("keeps a hidden site out of search", () => {
    const d = doc({ site: { businessName: "Smile", hidden: true } });
    expect(resolveSeo(d, d.pages[0], "Smile", where).noindex).toBe(true);
  });

  it("scores the page by what is filled in", () => {
    const empty = doc();
    const full = doc({ site: { businessName: "Smile" } }, { title: "Family dentist in Pune | Smile Clinic", description: "Gentle dental care for the whole family in Pune. Book a check-up online in under a minute.", image: "https://example.com/a.png", faqs: [{ q: "Open Sunday?", a: "No." }] });
    expect(pageHealth(empty, empty.pages[0]).score).toBe(13);
    expect(pageHealth(full, full.pages[0]).score).toBe(100);
  });
});

describe("Optimize with AI", () => {
  const d = migrateDoc({ title: "Smile", pages: [{ id: "p1", name: "Home", slug: "home", tree: [{ id: "n1", type: "headline", props: { text: "Family dentist in Pune" }, style: {} }] }] })!;
  it("asks for page text instead of making a business up", async () => {
    const llm = vi.fn() as never;
    const blank = doc();
    await expect(suggestPageSeo(blank, blank.pages[0], "Smile", llm)).rejects.toThrow("no text yet");
    expect(llm).not.toHaveBeenCalled();
  });
  it("returns cleaned text", async () => {
    const llm = (async () => ({ provider: "anthropic", data: { title: "<b>Smile dental clinic</b>", description: "Visit https://bad.example today for care.", faqs: [{ q: "Open?", a: "Yes." }] } })) as never;
    const out = await suggestPageSeo(d, d.pages[0], "Smile", llm);
    expect(out.title).toBe("Smile dental clinic");
    expect(out.description).not.toContain("http");
    expect(out.faqs).toEqual([{ q: "Open?", a: "Yes." }]);
  });
  it("fails instead of making something up when no model answers", async () => {
    const llm = (async () => ({ provider: "builtin", data: {} })) as never;
    await expect(suggestPageSeo(d, d.pages[0], "Smile", llm)).rejects.toBeInstanceOf(PageSeoUnavailable);
  });
});
