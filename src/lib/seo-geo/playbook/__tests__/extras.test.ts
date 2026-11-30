// The guide's working data: cleaning what the browser sends, the keyword gaps, AI visibility and source map, the link gap, and the brand and people output.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type * as X from "../extras";

const dir = mkdtempSync(path.join(os.tmpdir(), "seo-pbx-"));
process.env.SEO_GEO_PLAYBOOK_PATH = path.join(dir, "pb.json");
process.env.SEO_GEO_PLAYBOOK_PATH_RS_1 = path.join(dir, "pb1.json");
process.env.SEO_GEO_PLAYBOOK_PATH_RS_2 = path.join(dir, "pb2.json");

const x = await import("../extras");
const { derive } = await import("../derive");
const store = await import("../store");
const { runInWorkspace } = await import("@/lib/workspace-context");

const kw = (term: string, page = "") => ({ term, intent: "buying", volume: null, page, note: "" });

describe("cleaning", () => {
  it("rebuilds each list from known fields, drops junk and strips tags", () => {
    const k = x.CLEAN.keywords([{ term: "<b>root canal</b>", intent: "weird", volume: -5, evil: "x" }, { term: "a" }, "nope", { term: "dentist pune", volume: 1200.7 }]) as X.Keyword[];
    expect(k.map((r) => r.term)).toEqual(["broot canal/b", "dentist pune"]);
    expect(k[0].intent).toBe("buying");
    expect(k[0].volume).toBeNull();
    expect(k[1].volume).toBe(1201);
    expect(k[0]).not.toHaveProperty("evil");
    expect(x.CLEAN.keywords("not a list")).toEqual([]);
  });
  it("keeps only valid domains, dates, links and enum values", () => {
    const r = x.CLEAN.runs([{ date: "yesterday", engine: "bing", promptId: "pr_x", outcome: "maybe", sources: ["https://www.Justdial.com/a/b", "localhost", "bad domain"], named: ["Rival  Co"] }, { promptId: "" }]) as X.Run[];
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ engine: "other", outcome: "absent", sources: ["justdial.com"], named: ["Rival Co"] });
    expect(r[0].date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const p = x.CLEAN.people([{ name: "Dr A", photo: "javascript:alert(1)", sameAs: ["https://linkedin.com/in/a", "ftp://x", "nonsense"] }]) as X.Person[];
    expect(p[0].photo).toBe("");
    expect(p[0].sameAs).toEqual(["https://linkedin.com/in/a"]);
    expect(x.domainOf("http://www.A.com:8080/x?y")).toBe("a.com");
  });
  it("limits sizes", () => {
    expect((x.CLEAN.keywords(Array.from({ length: 200 }, (_, i) => kw(`term ${i}`))) as unknown[]).length).toBe(80);
    expect((x.CLEAN.links({ theirs: [{ name: "a" }, { name: "b" }, { name: "c" }, { name: "d" }] }) as X.LinkData).theirs).toHaveLength(3);
  });
});

describe("keywords", () => {
  it("finds searches with no page and pages that two searches share", () => {
    const g = x.keywordGaps([kw("a one"), kw("b two", "/x"), kw("c three", "/x/"), kw("d four", "/y")] as X.Keyword[]);
    expect(g.noPage.map((k) => k.term)).toEqual(["a one"]);
    expect(g.shared).toEqual([{ page: "/x", terms: ["b two", "c three"] }]);
  });
  it("reads a paste from a keyword tool, with or without volumes", () => {
    const k = x.parseKeywordPaste("root canal cost, 1,200\nbest dentist near me\t880\nwhat is a crown\n\n");
    expect(k.map((r) => [r.term, r.volume])).toEqual([["root canal cost", 1200], ["best dentist near me", 880], ["what is a crown", null]]);
    expect(k[0].intent).toBe("buying");
    expect(k[2].intent).toBe("learning");
  });
});

describe("AI visibility", () => {
  const prompts = [{ id: "pr_1", q: "best dentist in pune", tag: "local" }, { id: "pr_2", q: "root canal cost", tag: "price" }] as X.Prompt[];
  const run = (o: Partial<X.Run>): X.Run => ({ id: "rn_" + Math.random(), date: "2026-10-05", engine: "chatgpt", promptId: "pr_1", outcome: "absent", sources: [], named: [], ...o });
  it("counts mentions and links by engine, tag and month, and says when the sample is small", () => {
    const runs = [run({ outcome: "linked" }), run({ outcome: "mentioned", engine: "perplexity" }), run({ outcome: "absent", promptId: "pr_2" }), run({ date: "2026-11-02", outcome: "absent" })];
    const v = x.visibility(runs, prompts);
    expect(v.all).toMatchObject({ runs: 4, linked: 1, mentioned: 1, absent: 2, rate: 50, linkRate: 25 });
    expect(v.byEngine.map((e) => e.engine)).toEqual(["chatgpt", "perplexity"]);
    expect(v.byTag.find((t) => t.tag === "price")!.v.rate).toBe(0);
    expect(v.byMonth.map((m) => m.month)).toEqual(["2026-10", "2026-11"]);
    expect(v.small).toBe(true);
    expect(x.visibility([], []).all.rate).toBe(0);
  });
  it("groups the sources the engines named, and marks competitors", () => {
    const runs = [run({ sources: ["justdial.com", "reddit.com", "rival.com"] }), run({ sources: ["justdial.com", "en.wikipedia.org"] })];
    const m = x.sourceMap(runs, ["https://www.rival.com"]);
    expect(m[0]).toMatchObject({ kind: "directory", domains: [{ domain: "justdial.com", n: 2 }] });
    expect(m.map((g) => g.kind)).toEqual(expect.arrayContaining(["forum", "competitor", "reference"]));
  });
});

describe("links", () => {
  it("lists the sites that link to competitors but not to you, most shared first", () => {
    const gap = x.linkGap(["mine.com", "both.com"], [{ name: "A", domains: ["both.com", "dir.com", "news.com"] }, { name: "B", domains: ["dir.com", "blog.com"] }]);
    expect(gap).toEqual([{ domain: "dir.com", links: ["A", "B"] }, { domain: "blog.com", links: ["B"] }, { domain: "news.com", links: ["A"] }]);
    expect(x.linkGap([], [])).toEqual([]);
  });
  it("reads a pasted list of domains or a CSV with the domain first", () => {
    expect(x.parseDomains("https://www.a.com/x\nb.com, 12, 3\nnot a domain\nA.com")).toEqual(["a.com", "b.com"]);
  });
});

describe("brand and people", () => {
  const brief: X.Brief = { name: "Smile Clinic", category: "dental clinic", whom: "families", where: "Pune", differentiators: [{ text: "Same-day crowns", proof: "Since 2015" }, { text: "Open Sundays", proof: "Hours page" }, { text: "Fixed prices", proof: "Price list" }], not: "", short: "Smile Clinic is a dental clinic.", long: "" };
  it("writes the one-line definition from what was filled in, and names what is missing", () => {
    expect(x.definitionLine(brief)).toBe("Smile Clinic is a dental clinic for families in Pune.");
    expect(x.definitionLine({ ...brief, category: "orthodontist" })).toContain("is an orthodontist");
    expect(x.definitionLine({ ...brief, name: "" })).toBe("");
    expect(x.briefGaps(brief)).toEqual([]);
    expect(x.briefGaps({ ...brief, whom: "", differentiators: [{ text: "x", proof: "" }] })).toEqual(["who it serves", "2 more differentiators", "proof for 1 differentiator"]);
  });
  it("builds person markup and an author box from the filled fields only, escaped", () => {
    const p: X.Person = { id: "pe_1", name: "Dr <A> Rao", role: "Dentist", bio: "", credentials: "BDS; MDS", photo: "", sameAs: ["https://linkedin.com/in/a"], reviewer: true };
    const j = x.personJsonLd(p, "Smile Clinic");
    expect(j).toMatchObject({ "@type": "Person", jobTitle: "Dentist", worksFor: { name: "Smile Clinic" } });
    expect(j).not.toHaveProperty("description");
    expect((j.hasCredential as unknown[]).length).toBe(2);
    expect(x.authorBoxHtml(p)).toContain("Reviewed by Dr &lt;A&gt; Rao");
  });
});

describe("steps completed by data, and storing", () => {
  it("marks steps done from the entered data, and not when it falls short", () => {
    const ten = Array.from({ length: 10 }, (_, i) => ({ id: `kw_${i}abcdef`, term: `t ${i}`, intent: "buying", volume: null, page: `/p${i}`, note: "" })) as X.Keyword[];
    const s = x.signals({ ...x.withExtras({}), keywords: ten });
    expect(s["money-keywords"]).toBe(true);
    expect(s["map-keywords"]).toBe(true);
    expect(x.signals({ ...x.withExtras({}), keywords: ten.slice(0, 4) })["money-keywords"]).toBe(false);
    const d = derive([], {}, s);
    expect(d.steps.find((v) => v.id === "money-keywords")).toMatchObject({ state: "done", how: "data" });
    expect(derive([], { "money-keywords": { status: "skipped", skippedWhy: "x" } }, s).steps.find((v) => v.id === "money-keywords")!.state).toBe("skipped");
  });
  it("stores cleaned data per website and workspace, and refuses unknown kinds", () => {
    expect(store.setData("a.com", "nonsense", [])).toBeNull();
    store.setData("a.com", "keywords", [{ term: "dentist pune", intent: "buying" }]);
    expect(store.getPlaybook("www.a.com").data.keywords.map((k) => k.term)).toEqual(["dentist pune"]);
    expect(store.getPlaybook("b.com").data.keywords).toEqual([]); // a blank record is never shared
    runInWorkspace("rs_1", () => store.setData("c.com", "brief", { name: "X", category: "shop" }));
    expect(runInWorkspace("rs_1", () => store.getPlaybook("c.com")).data.brief.name).toBe("X");
    expect(runInWorkspace("rs_2", () => store.getPlaybook("c.com")).data.brief.name).toBe("");
  });
});

describe("the Learn hub", () => {
  it("only points at guide steps that exist, and every article is dated and has a body", async () => {
    const { ARTICLES } = await import("../learn");
    const { stepById } = await import("../steps");
    expect(new Set(ARTICLES.map((a) => a.id)).size).toBe(ARTICLES.length);
    for (const a of ARTICLES) {
      expect(a.reviewedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(a.body.length).toBeGreaterThan(0);
      for (const s of a.steps) expect(stepById(s), `${a.id} -> ${s}`).toBeDefined();
    }
  });
  it("guide steps link to a toolkit tab that exists", async () => {
    const { STEPS } = await import("../steps");
    const tabs = ["money", "keywords", "visibility", "links", "brand"];
    for (const s of STEPS.filter((x) => x.tool?.href.startsWith("/seo-geo/toolkit"))) expect(tabs).toContain(new URL(s.tool!.href, "http://x").searchParams.get("tab"));
  });
});
