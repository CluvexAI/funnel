// Putting a Page Optimizer kit onto a Website Builder page's draft, and the AI wording check. The draft only: nothing is published, the owner's own text stays,
// edited text is left alone, a gap is never written, and applying twice changes nothing more.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { migrateDoc, type AnyNode, type FunnelDoc } from "@/components/builder/model";
import { applyChange, applyChanges, headingSlots } from "../../fixes";
import { improveKit, rewritePassages, supported, weakPassages } from "../ai";
import { analyzeHtml } from "../analyze";
import { changesFromKit, pageForUrl } from "../apply";
import { checkPage, type PageInput } from "../check";
import { buildKit } from "../kit";

const el = (type: string, props: Record<string, unknown>, id: string): AnyNode => ({ id, name: type, type, props, styles: {} } as unknown as AnyNode);
const wrap = (children: AnyNode[], id: string): AnyNode => ({ id: `s${id}`, name: "S", type: "section", styles: {}, children: [{ id: `r${id}`, name: "R", type: "row", styles: {}, children: [{ id: `c${id}`, name: "C", type: "column", styles: {}, children }] }] } as unknown as AnyNode);

const OWN = "We are a friendly clinic that takes care of every patient with patience and a gentle touch every single day.";
const home = { id: "p1", name: "Home", slug: "home", pageType: "content", popups: [], tree: [wrap([
  el("headline", { text: "Welcome to our clinic" }, "h1"), el("paragraph", { text: OWN }, "pa"), el("subheadline", { text: "Pricing" }, "h2"), el("paragraph", { text: "Ask us for a price list that fits you and your family." }, "pb"),
], "1")] };
const about = { id: "p2", name: "Root canal", slug: "root-canal", pageType: "content", popups: [], tree: [wrap([el("headline", { text: "Root canals" }, "ah")], "2")] };
const mk = (): FunnelDoc => migrateDoc({ id: "d", title: "Smile Dental Clinic", startPageId: "p1", pages: [home, about] })!;

const INPUT: PageInput = { keyword: "root canal treatment", intent: "informational", longtail: ["How long does a root canal take?"], business: "Smile Dental Clinic", city: "Pune" };
const FACTS = ["price: from 4,500 rupees for front teeth", "proof: Treated over 2,000 patients since 2012", "step: Book by phone", "include: X-ray and one follow-up visit", "How long does a root canal take? Most root canals take two visits a week apart"];
const PAGE_HTML = `<html><head><title>Welcome</title></head><body><h1>Welcome to our clinic</h1><p>${OWN}</p><h2>Pricing</h2><p>Ask us for a price list that fits you and your family.</p></body></html>`;
const kitFor = (facts: string[] = FACTS) => { const f = analyzeHtml(PAGE_HTML, "https://smile.example/"); return buildKit(f, INPUT, checkPage(f, INPUT), facts); };
const textOf = (doc: FunnelDoc, id: string): string => { let t = ""; const walk = (ns: AnyNode[]) => { for (const n of ns) { if ("children" in n) walk(n.children); else if (n.id === id) t = String(n.props.text ?? ""); } }; walk(doc.pages[0].tree); return t; };
const order = (doc: FunnelDoc): string[] => { const out: string[] = []; const walk = (ns: AnyNode[]) => { for (const n of ns) { if ("children" in n) walk(n.children); else out.push(`${n.type}:${String(n.props.text ?? (Array.isArray(n.props.items) ? "list" : "")).slice(0, 70)}`); } }; walk(doc.pages[0].tree); return out; };

describe("from a kit to changes", () => {
  it("proposes each part with its before and after, and a stable id", () => {
    const { changes } = changesFromKit(mk().pages[0], kitFor());
    expect(changes.map((c) => c.recipe).sort()).toEqual(["heading-question", "intro-answer", "key-takeaways", "page-description", "page-h1", "page-title"].sort());
    const h1 = changes.find((c) => c.recipe === "page-h1")!;
    expect(h1).toMatchObject({ before: "Welcome to our clinic", after: "Root canal treatment in Pune" });
    expect(changes.find((c) => c.recipe === "heading-question")).toMatchObject({ before: "Pricing", review: true });
    expect(changesFromKit(mk().pages[0], kitFor()).changes.map((c) => c.id)).toEqual(changes.map((c) => c.id)); // the same ids when computed again
    expect(new Set(changes.map((c) => c.id)).size).toBe(changes.length);
  });
  it("never writes a gap: with no facts only what the business, place and search already say is proposed, and the rest is explained", () => {
    const { changes, notes } = changesFromKit(mk().pages[0], kitFor([]));
    expect(changes.some((c) => c.after.includes("[NEEDS:"))).toBe(false);
    expect(changes.find((c) => c.recipe === "intro-answer")!.after).toBe("Smile Dental Clinic offers root canal treatment in Pune."); // a plain statement from the inputs, no invented detail
    expect(changes.some((c) => c.recipe === "key-takeaways" || c.recipe === "faq-block")).toBe(false);
    expect(notes.join(" ")).toMatch(/needs facts first|need facts first/);
  });
  it("finds the page of a site that an address points at", () => {
    const d = mk();
    expect(pageForUrl(d, "https://smile.example/root-canal")!.id).toBe("p2");
    expect(pageForUrl(d, "https://cluvex.in/site/smile/root-canal")!.id).toBe("p2");
    expect(pageForUrl(d, "https://smile.example/")!.id).toBe("p1");
    expect(pageForUrl(d, "https://smile.example/unknown")!.id).toBe("p1"); // the start page when nothing matches
  });
});

describe("applying to the draft", () => {
  it("puts the answer directly under the heading above the owner's own text, then the takeaways, and keeps everything else", () => {
    const doc = mk();
    const { changes } = changesFromKit(doc.pages[0], kitFor());
    const r = applyChanges(doc, changes);
    expect(r.applied.length).toBe(changes.length);
    expect(textOf(r.doc, "h1")).toBe("Root canal treatment in Pune");
    expect(textOf(r.doc, "h2")).toMatch(/\?$/);
    expect(textOf(r.doc, "pa")).toBe(OWN); // the owner's text is untouched
    const o = order(r.doc);
    expect(o[0]).toMatch(/^headline:Root canal/);
    expect(o[1]).toMatch(/^paragraph:Smile Dental Clinic offers root canal treatment in Pune/);
    expect(o[2]).toBe("subheadline:Key takeaways");
    expect(o[3]).toBe("bulletList:list");
    expect(o[4]).toMatch(/^paragraph:We are a friendly clinic/);
    expect(r.doc.pages[0].seo?.title).toBe("Root canal treatment in Pune | Smile Dental Clinic");
    expect(doc.pages[0].seo).toBeUndefined(); // the input document is never changed
    expect(r.doc.pages[1]).toEqual(doc.pages[1]);
  });
  it("is idempotent: applying the same changes again changes nothing", () => {
    const doc = mk();
    const { changes } = changesFromKit(doc.pages[0], kitFor());
    const once = applyChanges(doc, changes);
    const twice = applyChanges(once.doc, changes);
    expect(JSON.stringify(twice.doc)).toBe(JSON.stringify(once.doc));
    expect(twice.applied).toEqual([]);
  });
  it("leaves text the owner has edited since, and refuses to write a gap or markup", () => {
    const doc = mk();
    const { changes } = changesFromKit(doc.pages[0], kitFor());
    const h1c = changes.find((c) => c.recipe === "page-h1")!;
    const edited = { ...doc, pages: doc.pages.map((p) => (p.id === "p1" ? { ...p, tree: [wrap([el("headline", { text: "The owner rewrote this" }, "h1"), el("paragraph", { text: OWN }, "pa")], "1")] } : p)) };
    expect(applyChange(edited, h1c).applied).toBe(false);
    const gap = { ...changes.find((c) => c.recipe === "intro-answer")!, after: "[NEEDS: a definition]" };
    expect(applyChange(doc, gap).applied).toBe(false);
    const markup = applyChange(doc, { ...changes.find((c) => c.recipe === "intro-answer")!, after: "Safe <script>alert(1)</script> text for the page" });
    expect(JSON.stringify(markup.doc)).not.toContain("<script>");
  });
  it("adds the FAQ as a section before the footer, only when at least two answers are ready", () => {
    const f = analyzeHtml(PAGE_HTML, "https://smile.example/");
    const input = { ...INPUT, longtail: ["How long does a root canal take?", "How much does a root canal cost?"] };
    const kit = buildKit(f, input, checkPage(f, input), FACTS);
    const { changes } = changesFromKit(mk().pages[0], kit);
    const faq = changes.find((c) => c.recipe === "faq-block");
    expect(faq).toBeDefined();
    const r = applyChange(mk(), faq!);
    expect(r.applied).toBe(true);
    expect(r.doc.pages[0].tree.length).toBe(2);
  });
});

describe("the draft only, with a revision check", () => {
  it("saves to the draft, leaves the published copy alone, and refuses a stale revision", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "seo-apply-"));
    process.env.WEBSITES_STORE_PATH = path.join(dir, "sites.json");
    process.env.SLUG_REGISTRY_PATH = path.join(dir, "slugs.json");
    const st = await import("@/lib/websites/store");
    const s = st.createSite({ name: "Smile", doc: mk(), source: "blank" });
    st.publishSite(s.id);
    const live = JSON.stringify(st.getSite(s.id)!.published!.doc);
    const rec = st.getSite(s.id)!;
    const doc = migrateDoc(rec.doc)!;
    const { changes } = changesFromKit(doc.pages[0], kitFor());
    const result = applyChanges(doc, changes);
    const ok = st.saveDoc(s.id, result.doc, rec.rev);
    expect(ok.ok).toBe(true);
    const after = st.getSite(s.id)!;
    expect(textOf(migrateDoc(after.doc)!, "h1")).toBe("Root canal treatment in Pune");
    expect(JSON.stringify(after.published!.doc)).toBe(live); // visitors still see the old page
    expect(st.saveDoc(s.id, result.doc, rec.rev).ok).toBe(false); // the preview is now stale
  });
});

describe("AI wording stays inside the facts", () => {
  const source = "Smile Dental Clinic bakes nothing. A root canal takes two visits a week apart and costs from 4,500 rupees for front teeth in Pune.";
  it("accepts a sentence the page and facts carry, and refuses one that adds claims or numbers", () => {
    expect(supported("A root canal takes two visits a week apart in Pune.", source)).toBe(true);
    expect(supported("A root canal takes two visits and costs 1,200 rupees.", source)).toBe(false); // a new number
    expect(supported("Our award winning surgeons use laser technology for painless treatment.", source)).toBe(false); // new claims
    expect(supported("", source)).toBe(false);
  });
  it("keeps the built-in kit when no model can be used", async () => {
    const f = analyzeHtml(PAGE_HTML, "https://smile.example/");
    const kit = buildKit(f, INPUT, checkPage(f, INPUT), FACTS);
    const prev = process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    const r = await improveKit(f, INPUT, FACTS, kit);
    if (prev) process.env.ANTHROPIC_API_KEY = prev;
    expect(r.over).toBeNull();
    expect(r.why).toMatch(/AI key/);
  });
});

describe("headings on other elements", () => {
  const change = (nodeId: string, before: string, after: string) => ({ id: "x", pageId: "p1", actionId: "q", recipe: "heading-question", label: "Heading as a question", nodeId, before, after, review: true } as never);
  const docWith = (nodes: AnyNode[]): FunnelDoc => migrateDoc({ id: "d", title: "T", startPageId: "p1", pages: [{ id: "p1", name: "Home", slug: "home", pageType: "content", popups: [], tree: [wrap(nodes, "1")] }] })!;
  const prop = (d: FunnelDoc, id: string, k: string): string => { let v = ""; const walk = (ns: AnyNode[]) => { for (const n of ns) { if ("children" in n) walk(n.children); else if (n.id === id) v = String(n.props[k] ?? ""); } }; walk(d.pages[0].tree); return v; };
  it("lists the headings an element carries, and leaves form and cart widgets out", () => {
    expect(headingSlots(el("services", { title: "Our services" }, "a"))).toEqual(["Our services"]);
    expect(headingSlots(el("richText", { html: "<h2>Pricing</h2><p>x</p><h3>Why <b>us</b></h3>" }, "b"))).toEqual(["Pricing", "Why us"]);
    expect(headingSlots(el("form", { title: "Contact us" }, "c"))).toEqual([]);
    expect(headingSlots(el("paragraph", { text: "x" }, "d"))).toEqual([]);
  });
  it("rewrites a section title and a heading inside rich text, only while the text is unchanged", () => {
    const d = docWith([el("services", { title: "Pricing" }, "sv"), el("richText", { html: "<h2>Pricing</h2><p>Body</p>" }, "rt")]);
    const a = applyChange(d, change("sv", "Pricing", "How much does it cost?"));
    expect(a.applied).toBe(true);
    expect(prop(a.doc, "sv", "title")).toBe("How much does it cost?");
    const b = applyChange(d, change("rt", "Pricing", "How much does it cost?"));
    expect(prop(b.doc, "rt", "html")).toBe("<h2>How much does it cost?</h2><p>Body</p>");
    expect(applyChange(a.doc, change("sv", "Pricing", "How much does it cost?")).applied).toBe(false); // already changed, or edited since
    expect(applyChange(d, change("sv", "Old title", "Q?")).applied).toBe(false);
  });
});

describe("rewriting weak passages", () => {
  const weakText = "We do many things for many people and we think it is good and we hope you will like what we do for you and for all of the people that come to see us here.";
  const html = `<html><head><title>T</title></head><body><h1>Root canal</h1><h2>About</h2><p>${weakText}</p></body></html>`;
  it("names the weakest passages in the kit, and has no rewrites without the model", () => {
    const f = analyzeHtml(html, "https://smile.example/");
    expect(weakPassages(f).map((w) => w.text)).toContain(weakText);
    const kit = buildKit(f, INPUT, checkPage(f, INPUT), FACTS);
    expect(kit.weak?.length).toBeGreaterThan(0);
    expect(kit.rewrites).toEqual([]);
    expect(kit.markdown).toMatch(/Turn on the AI option/);
  });
  it("keeps the built-in text when no model can be used", async () => {
    const f = analyzeHtml(html, "https://smile.example/");
    const prev = process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    const r = await rewritePassages(f, INPUT, FACTS, weakPassages(f));
    if (prev) process.env.ANTHROPIC_API_KEY = prev;
    expect(r.rewrites).toEqual([]);
    expect(r.why).toMatch(/AI key/);
  });
  it("turns an accepted rewrite into a change that replaces only the unedited paragraph", () => {
    const f = analyzeHtml(PAGE_HTML, "https://smile.example/");
    const kit = { ...buildKit(f, INPUT, checkPage(f, INPUT), FACTS), rewrites: [{ heading: "Pricing", from: "Ask us for a price list that fits you and your family.", to: "Smile Dental Clinic gives every family a price list that fits their budget." }] };
    const doc = mk();
    const { changes } = changesFromKit(doc.pages[0], kit);
    const c = changes.find((x) => x.recipe === "answer-block")!;
    expect(c).toMatchObject({ review: true, before: "Ask us for a price list that fits you and your family." });
    expect(textOf(applyChange(doc, c).doc, "pb")).toBe("Smile Dental Clinic gives every family a price list that fits their budget.");
    const edited = { ...doc, pages: doc.pages.map((p) => (p.id === "p1" ? { ...p, tree: [wrap([el("headline", { text: "Welcome to our clinic" }, "h1"), el("paragraph", { text: "Changed by the owner" }, "pb")], "1")] } : p)) };
    expect(applyChange(edited, c).applied).toBe(false);
  });
});
