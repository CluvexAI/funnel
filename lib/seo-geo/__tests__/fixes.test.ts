// The fix engine and the draft scan: proposals from a site's own facts, pure and idempotent apply, stale changes skipped, AI text cleaned, and
// a draft scan that scores a site without any network.
import { describe, expect, it } from "vitest";
import { migrateDoc, type AnyNode, type FunnelDoc } from "@/components/builder/model";
import { cleanAiText, onlyKnown } from "../ai";
import { scanDraft } from "../draft";
import { applyChange, applyChanges, faqFromFacts, proposeFixes } from "../fixes";
import { FIXABLE_ACTIONS } from "../recipes";

const el = (type: string, props: Record<string, unknown>, id: string): AnyNode => ({ id, name: type, type, props, styles: {} } as unknown as AnyNode);
const wrap = (children: AnyNode[], id: string): AnyNode => ({ id: `s${id}`, name: "S", type: "section", styles: {}, children: [{ id: `r${id}`, name: "R", type: "row", styles: {}, children: [{ id: `c${id}`, name: "C", type: "column", styles: {}, children }] }] } as unknown as AnyNode);

const LONG = "Hearth Bakery bakes sourdough, rye and seeded loaves from four in the morning in Pune using stone-ground flour from local mills, and every loaf is shaped by hand before it goes into the oven.";
const home = { id: "p1", name: "Home", slug: "home", pageType: "content", popups: [], tree: [
  wrap([el("headline", { text: "Fresh bread every morning" }, "h1"), el("subheadline", { text: "Sourdough loaves" }, "h2"), el("subheadline", { text: "Seeded rye" }, "h3"), el("subheadline", { text: "Cakes and cookies" }, "h4"), el("paragraph", { text: LONG }, "pa"), el("image", { url: "https://example.com/loaf.jpg", alt: "" }, "im1"), el("image", { url: "https://example.com/shop.jpg", alt: "Our shop front" }, "im2")], "1"),
  wrap([el("paragraph", { text: "© Hearth Bakery" }, "ft")], "2"),
] };
const about = { id: "p2", name: "About us", slug: "about", pageType: "content", popups: [], tree: [wrap([el("headline", { text: "Our story" }, "ah"), el("paragraph", { text: "We started small." }, "ap")], "3")] };

const mk = (extra: Record<string, unknown> = {}): FunnelDoc => migrateDoc({ id: "d", title: "Hearth Bakery", startPageId: "p1", pages: [home, about], ...extra })!;
const W = { origin: "https://cluvex.in", prefix: "/site/hearth" };
const PROFILE = { businessName: "Hearth Bakery", kind: "local", phone: "+91 20 5555 0101", email: "hello@hearth.example", hours: "Mon to Sat, 7 am to 7 pm", address: { street: "12 MG Road", city: "Pune", country: "India" } };

const propose = async (doc: FunnelDoc, ids: string[] = []) => {
  const scan = { ...scanDraft(doc, "Hearth Bakery", W), url: "https://cluvex.in/site/hearth" };
  return { scan, set: await proposeFixes({ doc, scan, name: "Hearth Bakery", useAi: false }, ids, 3) };
};

describe("draft scan", () => {
  it("scores a site's working copy with no network, and marks what needs a live request as not measured", () => {
    const r = scanDraft(mk({ site: PROFILE }), "Hearth Bakery", W);
    expect(r.scores.geo).not.toBeNull();
    expect(r.checks.find((c) => c.id === "speed")?.status).toBe("unknown");
    expect(r.notMeasured.join(" ")).toMatch(/Preview of the working copy/);
    expect(r.checks.find((c) => c.id === "sitemap")?.status).toBe("pass");
    expect(r.checks.find((c) => c.id === "ai-crawlers")?.status).toBe("pass");
  });
  it("rewards what the owner fills in: a profile and a FAQ lift the score", async () => {
    const bare = scanDraft(mk(), "Hearth Bakery", W);
    const rich = scanDraft(mk({ site: PROFILE }), "Hearth Bakery", W);
    expect(rich.scores.geo!).toBeGreaterThan(bare.scores.geo!);
    expect(rich.checks.find((c) => c.id === "schema-org")?.status).toBe("pass");
  });
});

describe("proposals", () => {
  it("make nothing up: a FAQ is built only from facts the owner gave, and needs at least two", async () => {
    expect(faqFromFacts(mk(), "Hearth Bakery")).toHaveLength(1); // only "what does it offer", from the page's headings
    const items = faqFromFacts(mk({ site: PROFILE }), "Hearth Bakery");
    expect(items.length).toBeGreaterThanOrEqual(4);
    expect(items.join(" ")).toContain("12 MG Road");
    expect(items.join(" ")).toContain("+91 20 5555 0101");
    expect(items.join(" ")).not.toMatch(/\bfree\b|\bbest\b|\baward/i);
    const { set } = await propose(mk());
    expect(set.changes.some((c) => c.recipe === "faq-block")).toBe(false);
    expect(set.note).toMatch(/business details/i);
  });
  it("write alt text from the heading above the image, marked for review, only for images without any", async () => {
    const { set } = await propose(mk({ site: PROFILE }));
    const alts = set.changes.filter((c) => c.recipe === "alt-text");
    expect(alts).toHaveLength(1);
    expect(alts[0].nodeId).toBe("im1");
    expect(alts[0].review).toBe(true);
    expect(alts[0].after).toContain("Hearth Bakery");
  });
  it("propose titles and descriptions in range, from the page's own text, and a share image from the page", async () => {
    const { set } = await propose(mk({ site: PROFILE }));
    const t = set.changes.filter((c) => c.recipe === "page-title");
    const d = set.changes.filter((c) => c.recipe === "page-description");
    for (const c of [...t, ...d]) expect(c.engine).toBe("built-in");
    for (const c of d) { expect(c.after.length).toBeLessThanOrEqual(155); expect(c.after.length).toBeGreaterThanOrEqual(50); }
    expect(d[0].after).toMatch(/^Hearth Bakery bakes sourdough/);
    expect(set.changes.some((c) => c.recipe === "og-image" && c.after === "https://example.com/loaf.jpg")).toBe(true);
  });
  it("only look at the items asked for, and give guided steps for what the app cannot do", async () => {
    const { set } = await propose(mk({ site: PROFILE }), ["act-alt"]);
    expect(new Set(set.changes.map((c) => c.recipe))).toEqual(new Set(["alt-text"]));
    expect(set.guided).toHaveLength(0);
    const all = (await propose(mk({ site: PROFILE }))).set;
    expect(all.guided.some((g) => g.actionId === "act-reviews")).toBe(true);
    expect(all.guided.every((g) => g.steps.length > 0)).toBe(true);
    expect(all.guided.some((g) => g.actionId === "act-domain")).toBe(true); // a platform-address site is told to connect a domain
  });
  it("lists the fixable plan items for the browser without any server code", () => {
    for (const id of ["act-titles", "act-descriptions", "act-alt", "act-schema-faq", "act-schema-org", "act-ai-crawlers", "act-citability"]) expect(FIXABLE_ACTIONS.has(id), id).toBe(true);
    expect(FIXABLE_ACTIONS.has("act-reviews")).toBe(false);
  });
});

describe("applying changes", () => {
  it("writes into the draft only, is pure, and gives the same document when applied twice", async () => {
    const doc = mk({ site: PROFILE });
    const before = JSON.stringify(doc);
    const { set } = await propose(doc);
    const once = applyChanges(doc, set.changes);
    expect(JSON.stringify(doc)).toBe(before); // the input is never changed
    expect(once.applied.length).toBeGreaterThan(3);
    const twice = applyChanges(once.doc, set.changes);
    expect(JSON.stringify(twice.doc)).toBe(JSON.stringify(once.doc));
    expect(twice.applied).toHaveLength(0);
    const homePage = once.doc.pages[0];
    expect(homePage.seo?.title ?? "").toBe(""); // the derived title was already fine, so none was written
    expect(homePage.seo?.description.length).toBeGreaterThan(50);
  });
  it("adds the FAQ before the footer section, once, and the page then has FAQ data", async () => {
    const doc = mk({ site: PROFILE });
    const { set } = await propose(doc, ["act-schema-faq"]);
    const faq = set.changes.find((c) => c.recipe === "faq-block")!;
    const out = applyChange(doc, faq);
    expect(out.applied).toBe(true);
    const tree = out.doc.pages[0].tree;
    expect(tree).toHaveLength(3);
    expect(tree[1].name).toBe("FAQ");
    expect(applyChange(out.doc, faq).applied).toBe(false); // already there
  });
  it("skips a change when the owner has edited that text since, instead of overwriting it", () => {
    const doc = mk({ site: PROFILE });
    const rewrite = { id: "c1", recipe: "answer-block" as const, actionId: "act-citability", label: "x", pageId: "p1", nodeId: "pa", before: LONG, after: "A clearer version of the passage that says the same thing in the same facts.", engine: "claude" as const, status: "proposed" as const };
    const edited = applyChange({ ...doc, pages: doc.pages.map((p) => (p.id === "p1" ? { ...p, tree: [wrap([el("paragraph", { text: "The owner wrote something new." }, "pa")], "1")] } : p)) }, rewrite);
    expect(edited.applied).toBe(false);
    expect(applyChange(doc, rewrite).applied).toBe(true);
    const alt = { id: "c2", recipe: "alt-text" as const, actionId: "act-alt", label: "x", pageId: "p1", nodeId: "im2", before: "", after: "Other", engine: "built-in" as const, status: "proposed" as const };
    expect(applyChange(doc, alt).applied).toBe(false); // that image already has alt text
  });
  it("merges the business profile and keeps what is already there", () => {
    const doc = mk({ site: { ...PROFILE, ai: { policy: "search-only" }, sameAs: ["https://facebook.com/hearth"] } });
    const c = { id: "c3", recipe: "site-profile" as const, actionId: "act-ai-crawlers", label: "x", before: "", after: "", value: { ai: { policy: "allow-all" } }, engine: "built-in" as const, status: "proposed" as const };
    const out = applyChange(doc, c).doc;
    expect(out.site?.ai.policy).toBe("allow-all");
    expect(out.site?.sameAs).toEqual(["https://facebook.com/hearth"]);
    expect(out.site?.phone).toBe("+91 20 5555 0101");
  });
  it("cleans what it writes: no markup, and invalid addresses are dropped", () => {
    const doc = mk();
    const t = { id: "c4", recipe: "page-title" as const, actionId: "act-titles", label: "x", pageId: "p1", field: "title", before: "", after: "<b>Hearth</b> Bakery | Pune", engine: "claude" as const, status: "proposed" as const };
    expect(applyChange(doc, t).doc.pages[0].seo?.title).toBe("bHearth/b Bakery | Pune");
    const img = { ...t, id: "c5", recipe: "og-image" as const, field: "image", after: "javascript:alert(1)" };
    expect(applyChange(doc, img).applied).toBe(false);
  });
});

describe("AI text is never trusted for facts", () => {
  it("strips markup, links, emails and phone numbers that are not the owner's", () => {
    const own = { phone: "+91 20 5555 0101", email: "hello@hearth.example" };
    const out = cleanAiText("**Call** +91 99999 11111 or +91 20 5555 0101, mail evil@x.com or hello@hearth.example. <b>See</b> https://spam.example now.", 300, own);
    expect(out).not.toMatch(/evil@x\.com|99999|spam\.example|<|\*\*/);
    expect(out).toContain("+91 20 5555 0101");
    expect(out).toContain("hello@hearth.example");
  });
  it("drops text that states a number the source never had", () => {
    const src = "We bake 40 loaves a day since 2012 in Pune.";
    expect(onlyKnown("Baking 40 loaves a day since 2012.", src)).not.toBe("");
    expect(onlyKnown("Over 5,000 happy customers since 2012.", src)).toBe("");
    expect(onlyKnown("Open seven days a week.", src)).not.toBe("");
  });
});

describe("alt text from the picture", () => {
  it("only sends pictures a model can fetch: public https image files, never uploads, private hosts or other schemes", async () => {
    const { visionUrl, describeImages } = await import("../ai");
    expect(visionUrl("https://example.com/a/loaf.jpg")).toBe("https://example.com/a/loaf.jpg");
    expect(visionUrl("https://example.com/a/loaf.PNG?x=1")).toBe("https://example.com/a/loaf.PNG?x=1");
    for (const bad of ["http://example.com/a.jpg", "/api/uploads/a/b.jpg", "https://localhost/a.jpg", "https://192.168.1.5/a.jpg", "https://example.com:8443/a.jpg", "https://user:pw@example.com/a.jpg", "https://example.com/a.svg", "javascript:alert(1)", "https://intranet/a.jpg"]) expect(visionUrl(bad), bad).toBe("");
    // nothing to look at: no model is called and nothing is described
    expect((await describeImages([{ id: "a", url: "/api/uploads/x.jpg", context: "Shop" }], "Hearth Bakery")).size).toBe(0);
  });
  it("falls back to the heading wording, marked for review, when no model looked at the picture", async () => {
    const { set } = await propose(mk({ site: PROFILE }), ["act-alt"]);
    const alt = set.changes.find((c) => c.recipe === "alt-text")!;
    expect(alt.engine).toBe("built-in");
    expect(alt.review).toBe(true);
  });
});
