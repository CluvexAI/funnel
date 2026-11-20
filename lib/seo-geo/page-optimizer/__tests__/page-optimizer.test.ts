// Page Optimizer: reading a page, checking it against a target search, long-tail coverage, the fix kit (only facts, gaps for the rest), input safety, and the
// link between a run and the one before it. No network: pages are HTML fixtures.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { analyzeHtml, factCandidates } from "../analyze";
import { checkPage, coverageOf, overlap, type PageInput } from "../check";
import { buildKit, questionFor } from "../kit";
import { cleanRunInput, runPageOptimizer } from "../run";

const URL_ = "https://smile.example/services/root-canal";
const weak = `<!doctype html><html><head><title>Welcome</title></head><body><nav><a href="/">Home</a></nav>
<h1>Welcome to our clinic</h1><h1>Services</h1>
<p>We are passionate about high quality care and we pride ourselves on being the best in the city for every patient.</p>
<h4>Pricing</h4><p>Please contact us for pricing and details about everything we offer to our valued patients today.</p>
<footer><p>Copyright</p></footer></body></html>`;
const strong = `<!doctype html><html lang="en"><head><title>Root canal treatment in Pune | Smile Dental Clinic</title><meta name="description" content="Root canal treatment in Pune at Smile Dental Clinic: written price up front, two visits, and a follow-up included. Book by phone today.">
<link rel="canonical" href="${URL_}"><script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Organization","name":"Smile Dental Clinic"},{"@type":"FAQPage","mainEntity":[{"@type":"Question","name":"How long does a root canal take?","acceptedAnswer":{"@type":"Answer","text":"Two visits."}}]}]}</script></head>
<body><h1>Root canal treatment in Pune</h1>
<p>Smile Dental Clinic offers root canal treatment in Pune for families. A root canal removes the infected inside of a tooth and seals it so the tooth can be saved.</p>
<h2>Key takeaways</h2><ul><li>From 4,500 rupees</li><li>Two visits</li><li>Follow-up included</li></ul>
<h2>How much does a root canal cost in Pune?</h2><p>A root canal in Pune costs between 3,500 and 9,000 rupees depending on the tooth. Smile Dental Clinic charges 4,500 rupees for front teeth and 7,500 rupees for molars, and the price includes the X-ray and one follow-up visit. Most patients finish in two visits a week apart. According to the Indian Dental Association, 85% of treatments last more than ten years. Smile Dental Clinic has treated over 2,000 patients since 2012.</p>
<h2>How long does a root canal take?</h2><p>Most root canals take two visits of about an hour each, spaced a week apart.</p>
<h2>What happens at the first visit?</h2><ol><li>We take an X-ray</li><li>We explain the plan and the price</li></ol>
<p>Written by <span class="author">Dr Meera Rao</span>. Updated <time datetime="2026-11-01">1 November 2026</time>. <a href="https://www.ncbi.nlm.nih.gov/x">Source</a> <a href="https://www.ada.org/y">Source</a></p>
<p><a href="/about">About us</a> <a href="/contact">Contact</a> <a href="/prices">Prices</a> <a href="tel:+912055550101">Call us</a></p>
</body></html>`;
const INPUT: PageInput = { keyword: "root canal treatment", intent: "informational", longtail: ["How long does a root canal take?", "Does a root canal hurt?", "How much does a root canal cost?"], business: "Smile Dental Clinic", city: "Pune" };
const st = (r: ReturnType<typeof checkPage>, id: string) => r.checks.find((c) => c.id === id)!.status;

describe("reading a page", () => {
  const f = analyzeHtml(strong, URL_);
  it("finds the title, description, headings in order, the opening paragraph, lists, FAQ, markup, author, date and links", () => {
    expect(f.title).toBe("Root canal treatment in Pune | Smile Dental Clinic");
    expect(f.description).toMatch(/^Root canal treatment in Pune at Smile/);
    expect(f.h1).toEqual(["Root canal treatment in Pune"]);
    expect(f.headings.map((h) => h.level)).toEqual([1, 2, 2, 2, 2]);
    expect(f.firstParagraph).toMatch(/^Smile Dental Clinic offers root canal treatment in Pune/);
    expect(f.lists).toBe(2);
    expect(f.orderedLists).toBe(1);
    expect(f.hasTakeaways).toBe(true);
    expect(f.faq.questions).toHaveLength(3);
    expect(f.faq.hasSchema).toBe(true);
    expect(f.schemaTypes).toEqual(expect.arrayContaining(["Organization", "FAQPage"]));
    expect(f.author).toBe(true);
    expect(f.dated).toBe(true);
    expect(f.links).toMatchObject({ internal: 3, external: 2, tel: true, sources: 2 });
    expect(f.lang).toBe("en");
    expect(f.canonical).toBe(URL_);
  });
  it("leaves out menus and footers, and picks facts a person could confirm", () => {
    const w = analyzeHtml(weak, URL_);
    expect(w.text).not.toMatch(/Copyright|Home/);
    expect(w.h1).toHaveLength(2);
    expect(factCandidates(f).some((s) => /4,500 rupees for front teeth/.test(s))).toBe(true);
    expect(factCandidates(w)).toEqual([]);
  });
});

describe("checking against the search", () => {
  it("passes a page built to the standard and fails one that is not, with a fix for every problem", () => {
    const good = checkPage(analyzeHtml(strong, URL_), INPUT);
    const bad = checkPage(analyzeHtml(weak, URL_), INPUT);
    expect(good.score!).toBeGreaterThan(bad.score! + 30);
    for (const id of ["kw-title", "kw-h1", "kw-first", "kw-desc", "answer-first", "one-h1", "q-headings", "author", "dated", "contact", "canonical"]) expect(st(good, id), id).toBe("pass");
    for (const id of ["kw-title", "kw-h1", "answer-first", "one-h1", "q-headings", "contact", "faq-visible", "schema"]) expect(st(bad, id), id).toBe("fail");
    expect(bad.checks.filter((c) => c.status === "fail" || c.status === "warn").every((c) => c.fix.length > 8)).toBe(true);
    expect(bad.checks.filter((c) => c.status === "pass" || c.status === "unknown").every((c) => c.fix === "")).toBe(true);
  });
  it("leaves out what could not be judged instead of counting it against the page", () => {
    const r = checkPage(analyzeHtml(strong, URL_), { ...INPUT, business: "", city: "", longtail: [] });
    for (const id of ["entity-top", "name-on-page", "city-on-page", "longtail"]) expect(st(r, id), id).toBe("unknown");
    expect(st(r, "table")).toBe("unknown"); // not a comparison page
    expect(r.score).not.toBeNull();
  });
  it("asks for a table on a comparison page and for LocalBusiness data on a local one", () => {
    const f = analyzeHtml(strong, URL_);
    expect(st(checkPage(f, { ...INPUT, intent: "comparison" }), "table")).toBe("warn");
    expect(st(checkPage(f, { ...INPUT, intent: "local" }), "schema")).toBe("pass"); // Organization is accepted
    expect(checkPage(analyzeHtml(weak, URL_), { ...INPUT, intent: "local" }).checks.find((c) => c.id === "schema")!.fix).toMatch(/LocalBusiness/);
  });
});

describe("long-tail questions", () => {
  it("tells covered from missing: as a heading, in the FAQ, in the text, or not at all", () => {
    const f = analyzeHtml(strong, URL_);
    const cov = Object.fromEntries(coverageOf(f, INPUT.longtail).map((x) => [x.q, x.status]));
    expect(cov["How long does a root canal take?"]).toBe("heading");
    expect(cov["How much does a root canal cost?"]).toBe("heading"); // the H2 asks it in other words, with the same content words
    expect(cov["Does a root canal hurt?"]).toBe("missing");
    expect(coverageOf(analyzeHtml(weak, URL_), ["Pricing details"])[0].status).not.toBe("heading");
    expect(overlap("How much does root canal treatment cost in Pune", "How much does a root canal cost?")).toBeGreaterThan(0.7);
    expect(overlap("Our opening hours", "How much does a root canal cost?")).toBe(0);
  });
});

describe("the fix kit", () => {
  it("keeps what works and replaces what does not, from the owner's facts only", () => {
    const f = analyzeHtml(weak, URL_);
    const r = checkPage(f, INPUT);
    const kit = buildKit(f, INPUT, r, ["price: from 4,500 rupees for front teeth", "proof: Treated over 2,000 patients since 2012", "step: Book by phone", "include: X-ray and one follow-up visit"]);
    expect(kit.title.keep).toBe(false);
    expect(kit.title.suggested).toBe("Root canal treatment in Pune | Smile Dental Clinic");
    expect(kit.h1.suggested).toBe("Root canal treatment in Pune");
    expect(kit.intro.suggested).toMatch(/^Smile Dental Clinic offers root canal treatment in Pune\./);
    expect(kit.intro.suggested).toContain("Treated over 2,000 patients since 2012");
    const given = new Set(["4,500", "2,000", "2012"]);
    const written = [kit.title.suggested, kit.description.suggested, kit.h1.suggested, kit.intro.suggested, ...kit.takeaways, ...kit.faq.map((x) => x.a)].join(" ");
    for (const raw of written.match(/\d[\d,.]*/g) ?? []) { const n = raw.replace(/[,.]$/, ""); if (n.length >= 2) expect(given.has(n), n).toBe(true); } // the writing holds only numbers the owner gave
    expect(kit.steps[0].where).toMatch(/title/i);
    expect(kit.steps.some((s) => /Sub-headings/.test(s.where))).toBe(true);
  });
  it("keeps a page that already passes, and changes nothing it does not need to", () => {
    const f = analyzeHtml(strong, URL_);
    const kit = buildKit(f, INPUT, checkPage(f, INPUT), []);
    expect(kit.title.keep).toBe(true);
    expect(kit.h1.keep).toBe(true);
    expect(kit.intro.keep).toBe(true);
    expect(kit.takeaways).toEqual([]);
  });
  it("leaves a gap, never a guess, for a missing long-tail answer, and marks up only answered questions", () => {
    const f = analyzeHtml(strong, URL_);
    const kit = buildKit(f, INPUT, checkPage(f, INPUT), ["price: from 4,500 rupees"]);
    const hurt = kit.faq.find((x) => /hurt/.test(x.q))!;
    expect(hurt.a).toMatch(/^\[NEEDS: /);
    expect(kit.faqHtml).toContain("<h2>Frequently asked questions</h2>");
    expect(kit.faqJsonLd).not.toMatch(/hurt/); // an unanswered question is not marked up
    expect(kit.needs.some((n) => /hurt/.test(n))).toBe(true);
    expect(kit.faqHtml).not.toMatch(/<script/i);
  });
  it("rewrites section headings as the questions they answer", () => {
    expect(questionFor("Pricing", INPUT)).toBe("How much does root canal treatment cost in Pune?");
    expect(questionFor("How it works", INPUT)).toBe("How does root canal treatment work?");
    expect(questionFor("Our services", INPUT)).toBe("What does Smile Dental Clinic offer?");
    expect(questionFor("Contact", INPUT)).toBe("How do I contact Smile Dental Clinic?");
    expect(questionFor("Already a question?", INPUT)).toBe("Already a question?");
  });
});

describe("running it", () => {
  it("refuses a private address, a missing search, and an empty address before anything is fetched", () => {
    expect(cleanRunInput({ url: "http://localhost/x", keyword: "root canal" }).ok).toBe(false);
    expect(cleanRunInput({ url: "http://192.168.1.4/x", keyword: "root canal" }).ok).toBe(false);
    expect(cleanRunInput({ url: "", keyword: "root canal" }).ok).toBe(false);
    expect(cleanRunInput({ url: URL_, keyword: "ab" }).ok).toBe(false);
    const ok = cleanRunInput({ url: URL_, keyword: " <b>root canal</b> ", intent: "nope", longtail: "A?\nB?", facts: ["  price: 1  ", ""] });
    expect(ok.ok && ok.input).toMatchObject({ keyword: "broot canal/b", intent: "informational", longtail: ["A?", "B?"], facts: ["price: 1"] });
  });
  it("checks a page it was given and returns the score, checks, kit and summary", async () => {
    const c = cleanRunInput({ url: URL_, keyword: "root canal treatment", intent: "informational", business: "Smile Dental Clinic", city: "Pune", longtail: ["Does a root canal hurt?"] });
    if (!c.ok) throw new Error("input");
    const r = await runPageOptimizer(c.input, { body: strong, finalUrl: URL_, status: 200 });
    expect(r.ok && r.run.result.score).toBeGreaterThan(60);
    expect(r.ok && r.run.summary).toMatchObject({ h1: "Root canal treatment in Pune" });
    expect(r.ok && r.run.kit.faq[0].a).toMatch(/NEEDS/);
  });
});

describe("history", () => {
  it("links a run to the one before it for the same page and search, and keeps workspaces apart", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "seo-pages-"));
    process.env.SEO_GEO_PAGES_PATH = path.join(dir, "p.json");
    process.env.SEO_GEO_PAGES_PATH_RS_1 = path.join(dir, "p1.json");
    process.env.SEO_GEO_PAGES_PATH_RS_2 = path.join(dir, "p2.json");
    const st2 = await import("../store");
    const { runInWorkspace } = await import("@/lib/workspace-context");
    const c = cleanRunInput({ url: URL_, keyword: "root canal treatment", business: "Smile Dental Clinic", city: "Pune" });
    if (!c.ok) throw new Error("input");
    const first = await runPageOptimizer(c.input, { body: weak, finalUrl: URL_, status: 200 });
    const second = await runPageOptimizer(c.input, { body: strong, finalUrl: URL_, status: 200 });
    if (!first.ok || !second.ok) throw new Error("run");
    const a = runInWorkspace("rs_1", () => st2.savePage(c.input, first.run, 1000));
    const b = runInWorkspace("rs_1", () => st2.savePage(c.input, second.run, 2000));
    expect(a.previous).toBeUndefined();
    expect(b.previous).toMatchObject({ id: a.id, score: a.score });
    expect(b.score!).toBeGreaterThan(a.score!);
    expect(b.previous!.passed).not.toContain("kw-title"); // the old page failed it
    expect(runInWorkspace("rs_1", () => st2.listPages()).map((x) => x.id)).toEqual([b.id, a.id]);
    expect(runInWorkspace("rs_2", () => st2.getPage(a.id))).toBeUndefined();
    expect(runInWorkspace("rs_1", () => st2.deletePage(a.id))).toBe(true);
  });
});

describe("conversion checks", () => {
  const page = (body: string) => analyzeHtml(`<!doctype html><html><head><title>T</title></head><body>${body}</body></html>`, URL_);
  const run = (body: string, intent: PageInput["intent"] = "local") => checkPage(page(body), { ...INPUT, intent });
  it("passes a page with an early call button and a short form, and counts form fields without hidden or submit inputs", () => {
    const f = page(`<p><a class="btn" href="/book">Book an appointment</a></p><form><input type="hidden" name="a"><input type="text" name="n"><input type="email" name="e"><textarea name="m"></textarea><input type="submit"></form><p>${"word ".repeat(300)}</p>`);
    expect(f.forms).toEqual({ count: 1, maxFields: 3 });
    expect(f.cta.present).toBe(true);
    expect(f.cta.first).toBeLessThan(0.2);
    const r = checkPage(f, { ...INPUT, intent: "local" });
    expect(st(r, "cta")).toBe("pass");
    expect(st(r, "cta-early")).toBe("pass");
    expect(st(r, "form-short")).toBe("pass");
  });
  it("fails a page with no next step, warns when the action is far down, a long form, and no phone link on a local page", () => {
    const none = run(`<h1>Hi</h1><p>${"word ".repeat(200)}</p>`);
    expect(st(none, "cta")).toBe("fail");
    expect(st(none, "cta-early")).toBe("unknown");
    expect(st(none, "tap-call")).toBe("warn");
    expect(st(run(`<h1>Hi</h1><p>${"word ".repeat(300)}</p><p><a href="/q">Get a quote</a></p>`), "cta-early")).toBe("warn");
    const long = run(`<form>${Array.from({ length: 10 }, (_, i) => `<input type="text" name="f${i}">`).join("")}<button>Send</button></form>`);
    expect(st(long, "form-short")).toBe("fail");
    expect(st(run("<p>x</p>", "informational"), "tap-call")).toBe("unknown");
    expect(st(run(`<a href="tel:+9112345678">Call</a>`), "tap-call")).toBe("pass");
  });
});
