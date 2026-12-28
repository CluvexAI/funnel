import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { fakeAudit, offerInput } from "./fixture";

async function load() {
  vi.resetModules();
  const dir = mkdtempSync(join(tmpdir(), "vsl-"));
  process.env.VSL_OFFERS_STORE_PATH = join(dir, "offers.json");
  process.env.VSL_PROJECTS_STORE_PATH = join(dir, "projects.json");
  const offers = await import("../offers");
  const issues = await import("../issues");
  const script = await import("../script");
  const icp = await import("../icp");
  const anchors = await import("../anchors");
  return { offers, issues, script, icp, anchors };
}
const saved = (m: Awaited<ReturnType<typeof load>>, over: Record<string, unknown> = {}) => {
  const r = m.offers.saveOffer(offerInput(over));
  if (!r.ok) throw new Error(r.error);
  return r.offer;
};

describe("anchors", () => {
  it("only accepts ids the audit page makes", async () => {
    const { anchors } = await load();
    expect(anchors.isAnchor(anchors.anchorLocal(2))).toBe(true);
    expect(anchors.isAnchor(anchors.anchorDeepCheck("gmb", 3))).toBe(true);
    expect(anchors.isAnchor("sec-compare")).toBe(true);
    expect(anchors.isAnchor("x'];alert(1)//")).toBe(false);
    expect(anchors.isAnchor("body")).toBe(false);
  });
});

describe("the problems of an audit", () => {
  it("lists real problems worst first, with the id of the element that shows each", async () => {
    const { issues } = await load();
    const list = issues.auditIssues(fakeAudit());
    const ids = list.map((i) => i.id);
    expect(ids).toContain("local-0");
    expect(ids).toContain("gap-0");
    // the unknown check is not in the public report, so the photos check is at place 1 there (phone is 0)
    const photos = list.find((i) => i.title === "Photos");
    expect(photos).toMatchObject({ id: "deep-gmb-1", anchor: "finding-deep-gmb-1", severity: "critical" });
    expect(list.find((i) => i.title === "Phone number")).toBeUndefined(); // a passed check is not a problem
    expect(list.find((i) => i.title === "Opening hours")).toBeUndefined(); // an unknown check is not a problem
    const rank = { critical: 3, warning: 2, note: 1 } as const;
    for (let i = 1; i < list.length; i++) expect(rank[list[i - 1].severity]).toBeGreaterThanOrEqual(rank[list[i].severity]);
  });

  it("does not list a rival that is not ahead", async () => {
    const { issues } = await load();
    expect(issues.auditIssues(fakeAudit({ fame: 90 })).some((i) => i.kind === "gap")).toBe(false);
  });

  it("knows every number the audit shows", async () => {
    const { issues } = await load();
    const n = issues.auditNumbers(fakeAudit());
    for (const x of ["41", "36", "38", "210", "42000", "6", "72"]) expect(n.has(x), x).toBe(true);
    expect(n.has("999")).toBe(false);
  });
});

describe("the services catalogue", () => {
  it("cleans what is saved and refuses what cannot be used", async () => {
    const { offers } = await load();
    expect(offers.cleanOffer({ ...offerInput(), name: " " })).toMatchObject({ ok: false });
    expect(offers.cleanOffer({ ...offerInput(), solves: ["nonsense"] })).toMatchObject({ ok: false });
    expect(offers.cleanOffer({ ...offerInput(), benefits: [] })).toMatchObject({ ok: false });
    expect(offers.cleanOffer({ ...offerInput(), bookingUrl: "http://plain.example" })).toMatchObject({ ok: false });
    expect(offers.cleanOffer({ ...offerInput(), bookingUrl: "javascript:alert(1)" })).toMatchObject({ ok: false });
    const ok = offers.cleanOffer(offerInput({ solves: ["gmb", "gmb", "bad"] }));
    expect(ok.ok && ok.value.solves).toEqual(["gmb"]);
    expect(ok.ok && ok.value.benefits.every((b) => /^ben_/.test(b.id))).toBe(true);
  });

  it("saves, edits and deletes, and picks the offer that shares the most problem kinds", async () => {
    const m = await load();
    const growth = saved(m);
    const seo = saved(m, { name: "SEO Plan", solves: ["seo", "website"], howItWorks: "We fix your site speed and titles so you rank." });
    expect(m.offers.listOffers()).toHaveLength(2);
    expect(m.offers.offerFor({ tags: ["reviews", "gmb"] }, m.offers.listOffers())?.id).toBe(growth.id);
    expect(m.offers.offerFor({ tags: ["website"] }, m.offers.listOffers())?.id).toBe(seo.id);
    expect(m.offers.offerFor({ tags: ["social"] }, m.offers.listOffers())).toBeNull();
    const edited = m.offers.saveOffer({ ...offerInput(), id: growth.id, name: "Renamed" });
    expect(edited.ok && edited.offer.name).toBe("Renamed");
    expect(m.offers.saveOffer({ ...offerInput(), id: "off_missing" })).toMatchObject({ ok: false, status: 404 });
    expect(m.offers.deleteOffer(seo.id)).toBe(true);
    expect(m.offers.deleteOffer(seo.id)).toBe(false);
  });
});

describe("the ideal customer profile", () => {
  it("is built from the audit and every pain point cites a real problem", async () => {
    const m = await load();
    const a = fakeAudit();
    const list = m.issues.auditIssues(a);
    const icp = m.icp.deriveIcp(a, list);
    expect(icp.description).toBe("Dentist in Pune");
    expect(icp.painPoints.length).toBeGreaterThan(0);
    for (const p of icp.painPoints) expect(list.some((i) => i.id === p.issueId && i.title === p.text)).toBe(true);
    expect(icp.moneyAtStake?.text).toContain("42,000");
  });
});

describe("what the script may say", () => {
  it("refuses promised results and numbers the audit does not show", async () => {
    const { script } = await load();
    const allowed = new Set(["38", "210"]);
    expect(script.checkText("You have 38 reviews and your rival has 210.", allowed).ok).toBe(true);
    expect(script.checkText("You will get 500 new customers.", allowed).ok).toBe(false);
    expect(script.checkText("We guarantee page one.", allowed).ok).toBe(false);
    expect(script.checkText("Be #1 on Google.", allowed).ok).toBe(false);
    expect(script.checkText("There are three problems, and the first of 5 is big.", allowed).ok).toBe(true); // small counts are fine
  });
});

describe("the script", () => {
  const none = async () => null;

  it("is built from the audit and the service's own words when no model is used", async () => {
    const m = await load();
    const growth = saved(m);
    const s = await m.script.buildScript({ audit: fakeAudit(), offers: m.offers.listOffers(), writer: none });
    expect(s.planner).toBe("builtin");
    expect(s.segments.length).toBeGreaterThanOrEqual(3);
    const reviews = s.segments.find((g) => g.issueId === "local-0")!;
    expect(reviews.offerId).toBe(growth.id);
    expect(reviews.problem).toContain("Only 38 Google reviews");
    expect(reviews.solution).toContain(growth.howItWorks);
    expect(reviews.benefits).toContain("A complete Google profile with fresh photos");
    expect(s.offerId).toBe(growth.id);
    expect(s.cta).toEqual({ text: "Get started", url: "https://growth.example/book" });
    expect(s.closing).toContain("from ₹4,999 a month");
    expect(s.overview).toContain("41 out of 100");
    expect(s.intro).toContain("AI assistant");
    expect(s.totalSeconds).toBeGreaterThan(0);
    expect(s.totalSeconds).toBeLessThanOrEqual(m.script.MAX_TOTAL_SECONDS);
    expect(s.segments.every((g) => g.anchor.startsWith("finding-") || g.anchor.startsWith("rival-"))).toBe(true);
  });

  it("says honestly that a problem is not covered, and never claims a service fixes it", async () => {
    const m = await load();
    saved(m, { solves: ["seo"] }); // covers nothing in this audit's problems
    const s = await m.script.buildScript({ audit: fakeAudit(), offers: m.offers.listOffers(), writer: none });
    const reviews = s.segments.find((g) => g.issueId === "local-0")!;
    expect(reviews.offerId).toBeNull();
    expect(reviews.benefits).toBe("");
    expect(reviews.solution).not.toContain("Here is how we fix it");
    expect(s.note).toMatch(/not covered/);
  });

  it("explains the problems with no services listed, and tells the reseller", async () => {
    const m = await load();
    const s = await m.script.buildScript({ audit: fakeAudit(), offers: [], writer: none });
    expect(s.segments.length).toBeGreaterThan(0);
    expect(s.cta.url).toBe("");
    expect(s.note).toMatch(/No services are listed/);
  });

  it("uses the model's wording when it passes the checks, and the built-in wording when it does not", async () => {
    const m = await load();
    const growth = saved(m);
    const real = growth.benefits[1].id;
    const writer = async () => JSON.stringify({ segments: [
      { issueId: "local-0", problem: "You have 38 reviews and Bright Smiles has 210.", impact: "People choose the clinic they can trust at a glance.", solution: "We ask your happy patients for reviews by WhatsApp every week.", benefitIds: [real, "ben_madeup"] },
      { issueId: "deep-gmb-1", problem: "Only 2 photos on your Google profile.", impact: "You will get 500 more calls.", solution: "We add fresh photos.", benefitIds: [] },
      { issueId: "local-1", problem: "Your site takes 6 seconds to load.", impact: "Visitors leave.", solution: "We guarantee a faster site.", benefitIds: [] },
    ] });
    const s = await m.script.buildScript({ audit: fakeAudit(), offers: m.offers.listOffers(), writer });
    expect(s.planner).toBe("claude");
    const a = s.segments.find((g) => g.issueId === "local-0")!;
    expect(a.problem).toBe("You have 38 reviews and Bright Smiles has 210.");
    expect(a.benefitIds).toEqual([real]); // a made-up id is dropped
    expect(a.benefits).toContain(growth.benefits[1].text);
    const photos = s.segments.find((g) => g.issueId === "deep-gmb-1")!;
    expect(photos.impact).not.toContain("500"); // an invented number is refused, the built-in wording is used
    const slow = s.segments.find((g) => g.issueId === "local-1")!;
    expect(slow.solution).not.toContain("guarantee");
    expect(s.note).toMatch(/Wording by the AI was replaced for 3/); // the two refused lines and the problem the model skipped (a rival and a description each need their own wording)
    expect(s.note).toContain("500");
  });

  it("never says more than the offer's own text: a model's solution for a problem with no service is dropped", async () => {
    const m = await load();
    const writer = async () => JSON.stringify({ segments: [{ issueId: "local-0", problem: "You have 38 reviews.", impact: "People trust rivals first.", solution: "We will fix this with our secret method.", benefitIds: [] }] });
    const s = await m.script.buildScript({ audit: fakeAudit(), offers: [], writer });
    expect(s.segments.find((g) => g.issueId === "local-0")!.solution).not.toContain("secret method");
  });

  it("keeps the video within its length limit", async () => {
    const m = await load();
    const many = fakeAudit({ localFindings: Array.from({ length: 40 }, (_, i) => ({ severity: "warning" as const, title: `Problem number ${i}`, detail: "word ".repeat(120) })) });
    const s = await m.script.buildScript({ audit: many, offers: [], writer: none });
    expect(s.segments.length).toBeLessThanOrEqual(m.script.MAX_SEGMENTS);
    expect(s.totalSeconds).toBeLessThanOrEqual(m.script.MAX_TOTAL_SECONDS);
  });
});
