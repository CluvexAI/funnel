// Content Creation: the built-in writer uses only the owner's facts and leaves a [NEEDS] gap for anything missing; the score follows the citable-content
// standard; the output formats are safe; saved drafts are kept per workspace.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildDraft, needsOf, parseFacts, mentions } from "../build";
import { cleanDraft, cleanInput } from "../clean";
import { toHead, toHtml, toJsonLd, toMarkdown } from "../render";
import { aiVisibility, scoreContent } from "../score";
import { EMPTY_INPUT, type ContentInput } from "../types";

const FACTS = [
  "price: Root canal from 4,500 rupees for front teeth", "price: 7,500 rupees for molars", "include: X-ray and one follow-up visit", "include: A written treatment plan",
  "step: Book a consultation by phone", "step: Get a written treatment plan and price", "step: Start treatment on a day that suits you",
  "proof: Treated over 2,000 patients since 2012", "hours: Monday to Saturday, 9 am to 7 pm", "area: Pune, Pimpri and Hinjewadi",
  "definition: A root canal removes the infected inside of a tooth and seals it so the tooth can be saved",
];
const input = (over: Partial<ContentInput> = {}): ContentInput => ({ ...EMPTY_INPUT, keyword: "root canal treatment", business: "Smile Dental Clinic", city: "Pune", audience: "families", phone: "+91 20 5555 0101", email: "hello@smile.example", facts: FACTS, questions: ["Does a root canal hurt?", "How much does a root canal cost?"], ...over });

describe("facts", () => {
  it("sorts a fact by its tag, or by what it says when there is none", () => {
    const f = parseFacts(["price: from 500", "We charge Rs. 900 for a visit", "Step 1: call us", "Open Monday to Friday 9 am to 5 pm", "We have 12 years of experience", "We serve Andheri and Bandra", "We are a family run clinic"]);
    expect(f.price).toEqual(["from 500", "We charge Rs. 900 for a visit"]);
    expect(f.step).toEqual(["Step 1: call us"]);
    expect(f.hours).toHaveLength(1);
    expect(f.proof).toHaveLength(1);
    expect(f.area).toHaveLength(1);
    expect(f.about).toEqual(["We are a family run clinic"]);
  });
  it("matches words allowing plurals", () => {
    expect(mentions("Our plumbers fix leaking taps", "plumber leaking tap")).toBe(true);
    expect(mentions("We bake bread", "plumber")).toBe(false);
  });
});

describe("the built-in writer", () => {
  it("writes a complete page from complete facts: answer first, question headings, steps, an FAQ and a call to action, with no gaps", () => {
    const d = buildDraft(input());
    expect(d.h1).toBe("Root canal treatment in Pune");
    expect(d.title.length).toBeLessThanOrEqual(60);
    expect(d.intro.split(". ")[0]).toMatch(/^Smile Dental Clinic offers root canal treatment for families in Pune/);
    expect(d.sections.filter((s) => s.heading.endsWith("?")).length).toBeGreaterThanOrEqual(4);
    expect(d.sections.find((s) => /step by step/.test(s.heading))!.body).toMatch(/^1\. Book a consultation by phone\n2\. /);
    expect(d.sections.find((s) => /include/.test(s.heading))!.body).toContain("- X-ray and one follow-up visit");
    expect(d.faqs[0].q).toBe("Does a root canal hurt?");
    expect(d.faqs[0].a).toContain("[NEEDS:"); // no fact says whether it hurts, so nothing is claimed
    expect(d.faqs.find((f) => /cost/.test(f.q))!.a).toMatch(/4,500/);
    expect(d.cta).toBe("Call Smile Dental Clinic on +91 20 5555 0101 or email hello@smile.example.");
    expect(needsOf(d)).toHaveLength(1); // the one question no fact answers
    expect(needsOf(d)[0]).toContain('the answer to "Does a root canal hurt?"');
  });
  it("never fills a gap: with no facts every section says what is missing", () => {
    const d = buildDraft(input({ facts: [], questions: [], phone: "", email: "" }));
    for (const s of d.sections) expect(s.body, s.heading).toMatch(/^\[NEEDS: /);
    expect(d.cta).toMatch(/NEEDS/);
    expect(needsOf(d).length).toBe(d.sections.length + 1);
    expect(d.takeaways).toEqual([]);
    expect(d.faqs).toEqual([]);
  });
  it("uses only words and numbers the owner gave", () => {
    const d = buildDraft(input());
    const given = `${FACTS.join(" ")} Smile Dental Clinic Pune families root canal treatment +91 20 5555 0101 hello@smile.example Does a root canal hurt How much does a root canal cost`;
    const known = new Set((given.match(/\d[\d,.]*/g) ?? []).map((n) => n.replace(/[,.]$/, "")));
    const text = [d.intro, ...d.takeaways, ...d.sections.map((s) => s.body), ...d.faqs.map((f) => f.a), d.cta].join(" ");
    for (const raw of text.match(/\d[\d,.]*/g) ?? []) { const n = raw.replace(/[,.]$/, ""); if (n.length >= 2) expect(known.has(n), n).toBe(true); } // list numbers (1, 2, 3) are not facts
  });
  it("writes each kind of page with sections that fit it", () => {
    expect(buildDraft(input({ kind: "local" })).sections.map((s) => s.heading).join("|")).toMatch(/Which areas does Smile Dental Clinic serve\?.*open/);
    expect(buildDraft(input({ kind: "guide" })).sections.some((s) => /mistakes/.test(s.heading))).toBe(true);
    expect(buildDraft(input({ kind: "comparison" })).sections[0].heading).toMatch(/options/);
    expect(buildDraft(input({ kind: "faq" })).sections.length).toBeGreaterThanOrEqual(2);
  });
});

describe("answering a question", () => {
  it("answers cost, hours, area and step questions from the right facts, and anything else only from a fact that carries its words", async () => {
    const { answerFor } = await import("../build");
    const f = parseFacts(FACTS);
    expect(answerFor("How much does a root canal cost?", f)).toMatch(/4,500.*7,500/);
    expect(answerFor("When are you open?", f)).toMatch(/Monday to Saturday/);
    expect(answerFor("Which areas do you serve?", f)).toMatch(/Hinjewadi/);
    expect(answerFor("How does it work?", f)).toMatch(/^1\. Book a consultation/);
    expect(answerFor("Does a root canal hurt?", f)).toBe(""); // the definition shares "root canal" but says nothing about pain
    expect(answerFor("How long has the clinic been open?", parseFacts(["Treated over 2,000 patients since 2012"]))).toBe("");
  });
});

describe("the score", () => {
  it("scores a page with its facts well above the same page with none, and fails while any gap is open", () => {
    const filled = scoreContent(buildDraft(input({ questions: [] })), input({ questions: [] }));
    const empty = scoreContent(buildDraft(input({ facts: [], questions: [], phone: "", email: "" })), input({ facts: [], questions: [], phone: "", email: "" }));
    expect(filled.score).toBeGreaterThan(empty.score + 25);
    expect(filled.checks.find((c) => c.id === "gaps")!.status).toBe("pass");
    expect(filled.checks.find((c) => c.id === "answer-first")!.status).toBe("pass");
    expect(empty.checks.find((c) => c.id === "gaps")!.status).toBe("fail");
    expect(empty.needs.length).toBeGreaterThan(3);
  });
  it("notices the things a person would fix: the topic missing from the title, no questions, too little detail", () => {
    const base = buildDraft(input({ questions: [] }));
    const bad = { ...base, title: "Welcome to our site", h1: "Welcome", sections: base.sections.map((s) => ({ heading: "Our services", body: s.body })), faqs: [] };
    const r = scoreContent(bad, input({ questions: [] }));
    const st = (id: string) => r.checks.find((c) => c.id === id)!.status;
    expect(st("kw-title")).toBe("fail");
    expect(st("kw-h1")).toBe("fail");
    expect(st("q-headings")).toBe("fail");
    expect(st("faq")).toBe("fail");
    expect(r.checks.every((c) => (c.status === "pass") === (c.fix === ""))).toBe(true); // every problem says how to fix it
  });
});

describe("cleaning", () => {
  it("rejects what cannot make a page, and cleans what can", () => {
    expect(cleanInput({ keyword: "ab", business: "Acme" }).ok).toBe(false);
    expect(cleanInput({ keyword: "plumber", business: "" }).ok).toBe(false);
    const c = cleanInput({ kind: "nope", keyword: " <b>plumber</b> ", business: "Acme", phone: "+91 98 <x>76", email: "bad", tone: "loud", facts: ["  price: 500  ", "", "<script>x</script>"], questions: "Q1\nQ2" });
    expect(c.ok && c.input).toMatchObject({ kind: "service", keyword: "bplumber/b", phone: "+91 98 76", email: "", tone: "friendly" });
    expect(c.ok && c.input.facts).toEqual(["price: 500", "scriptx/script"]);
    expect(c.ok && c.input.questions).toEqual(["Q1", "Q2"]);
  });
  it("rebuilds a saved draft from known parts", () => {
    expect(cleanDraft(null)).toBeNull();
    expect(cleanDraft({ h1: "x", sections: [] })).toBeNull();
    const d = cleanDraft({ h1: "<i>Title</i>", sections: [{ heading: "H", body: "line one\n\n\n\nline two <b>" }, { heading: "", body: "dropped" }], faqs: [{ q: "Q?", a: "A" }, { q: "", a: "x" }], slug: "My Page!!", extra: "ignored" })!;
    expect(d.h1).toBe("iTitle/i");
    expect(d.sections).toEqual([{ heading: "H", body: "line one\n\nline two b" }]);
    expect(d.faqs).toHaveLength(1);
    expect(d.slug).toBe("my-page");
    expect(d).not.toHaveProperty("extra");
  });
});

describe("output formats", () => {
  const i = input({ questions: ["Does a root canal hurt?"] });
  const d = buildDraft(i);
  it("writes Markdown and HTML with lists, and escapes what could break a page", () => {
    expect(toMarkdown(d)).toMatch(/^# Root canal treatment in Pune\n/);
    expect(toHtml(d)).toContain("<ol><li>Book a consultation by phone</li>");
    expect(toHtml(d)).toContain("<ul><li>X-ray and one follow-up visit</li>");
    expect(toHtml({ ...d, intro: 'A <script>alert("x")</script> & more' })).not.toContain("<script>");
  });
  it("makes structured data that mirrors the visible FAQ, leaving out any answer that still has a gap, and cannot close its own tag", () => {
    const ld = toJsonLd(d, i) as { "@graph": { "@type": string; mainEntity?: { name: string }[] }[] };
    const faq = ld["@graph"].find((n) => n["@type"] === "FAQPage")!;
    expect(faq.mainEntity!.every((q) => d.faqs.some((f) => f.q === q.name))).toBe(true);
    expect(faq.mainEntity!.some((q) => q.name === "Does a root canal hurt?")).toBe(false); // its answer is still a gap
    expect(ld["@graph"][0]["@type"]).toBe("WebPage");
    expect((toJsonLd(d, { ...i, kind: "guide" }) as { "@graph": { "@type": string }[] })["@graph"][0]["@type"]).toBe("Article");
    const head = toHead({ ...d, title: "</script><script>alert(1)</script>" }, i);
    expect(head.match(/<script/g)).toHaveLength(1);
    expect(head).not.toContain("</script><script>");
  });
});

describe("the writer entry point and storage", () => {
  it("writes with the built-in writer when AI is not wanted", async () => {
    const { writeDraft } = await import("../ai");
    const r = await writeDraft(input(), false);
    expect(r.engine).toBe("built-in");
    expect(r.draft.h1).toBe("Root canal treatment in Pune");
  });
  it("saves, edits and deletes drafts, and keeps one workspace's drafts from another's", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "seo-content-"));
    process.env.SEO_GEO_CONTENT_PATH = path.join(dir, "c.json");
    process.env.SEO_GEO_CONTENT_PATH_RS_1 = path.join(dir, "c1.json");
    process.env.SEO_GEO_CONTENT_PATH_RS_2 = path.join(dir, "c2.json");
    const st = await import("../store");
    const { runInWorkspace } = await import("@/lib/workspace-context");
    const i = input();
    const a = runInWorkspace("rs_1", () => st.createContent(i, buildDraft(i), "built-in"));
    expect(runInWorkspace("rs_1", () => st.listContent()).map((x) => x.id)).toEqual([a.id]);
    expect(runInWorkspace("rs_2", () => st.getContent(a.id))).toBeUndefined();
    const edited = runInWorkspace("rs_1", () => st.updateContent(a.id, { draft: { ...a.draft, h1: "Changed" } }, a.updatedAt + 5))!;
    expect(edited.draft.h1).toBe("Changed");
    expect(edited.updatedAt).toBe(a.updatedAt + 5);
    expect(runInWorkspace("rs_2", () => st.deleteContent(a.id))).toBe(false);
    expect(runInWorkspace("rs_1", () => st.deleteContent(a.id))).toBe(true);
    expect(runInWorkspace("rs_1", () => st.listContent())).toEqual([]);
  });
});

describe("AI search readiness", () => {
  it("scores a page written from real facts well above one written from none, and never above 100", () => {
    const good = aiVisibility(buildDraft(input()), input());
    const bare = aiVisibility(buildDraft(input({ facts: [], questions: [], phone: "", email: "" })), input({ facts: [], questions: [], phone: "", email: "" }));
    expect(good.score).toBeGreaterThan(bare.score);
    expect(good.score).toBeLessThanOrEqual(100);
    expect(good.parts.map((p) => p.id)).toEqual(["quotable", "answerable", "identifiable", "provable"]);
    expect(good.parts.every((p) => p.score >= 0 && p.score <= 100)).toBe(true);
  });
  it("names the next fix from the weakest part, and offers the page's own questions to track", () => {
    const i = input({ facts: [], questions: ["Does a root canal hurt?"], phone: "", email: "" });
    const v = aiVisibility(buildDraft(i), i);
    expect(v.nextFix).not.toBeNull();
    expect(v.questions).toContain("Does a root canal hurt?");
    expect(v.questions.every((q) => q.endsWith("?") && !q.includes("[NEEDS:"))).toBe(true);
    expect(new Set(v.questions).size).toBe(v.questions.length);
  });
  it("is the weighted mean of its four parts", () => {
    const v = aiVisibility(buildDraft(input()), input());
    const w = [0.3, 0.3, 0.2, 0.2];
    expect(v.score).toBe(Math.round(v.parts.reduce((a, p, n) => a + p.score * w[n], 0)));
  });
});
