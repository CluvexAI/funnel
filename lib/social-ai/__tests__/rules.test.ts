// Social Media AI Employee: the rules (ICP limits, voice and tone score, trend freshness, opportunity score, hard fails, hooks, critic loop, overperformance). No model, no network.
import { describe, expect, it } from "vitest";
import * as r from "../rules";

const NOW = Date.UTC(2026, 10, 22);
const DAY = 86_400_000;

describe("company and product", () => {
  it("needs the product name, the company name and a description, within the limits of the form", () => {
    const ok = r.cleanCompany({ productName: "Digital marketing", companyName: "Cluvex", companyDescription: "We help small businesses get customers.", websiteUrl: "https://cluvex.in", language: "en" });
    expect(ok).toMatchObject({ ok: true, value: { productName: "Digital marketing", websiteUrl: "https://cluvex.in/", language: "en" } });
    expect(r.cleanCompany({ companyName: "x", companyDescription: "y" })).toMatchObject({ ok: false, error: expect.stringMatching(/product or service name/) });
    expect(r.cleanCompany({ productName: "x", companyDescription: "y" })).toMatchObject({ ok: false, error: expect.stringMatching(/company name/) });
    expect(r.cleanCompany({ productName: "x", companyName: "y" })).toMatchObject({ ok: false, error: expect.stringMatching(/Describe the company/) });
    expect(r.cleanCompany({ productName: "x", companyName: "y", companyDescription: "z", websiteUrl: "javascript:alert(1)" })).toMatchObject({ ok: false });
    const long = r.cleanCompany({ productName: "p".repeat(300), companyName: "c".repeat(300), companyDescription: "d".repeat(9000) });
    expect(long.ok && [long.value.productName.length, long.value.companyName.length, long.value.companyDescription.length]).toEqual([100, 100, 5000]);
    expect(r.cleanProduct({ description: "A monthly social media service", features: "f", benefits: "b" })).toMatchObject({ ok: true });
    expect(r.cleanProduct({ features: "f" })).toMatchObject({ ok: false });
  });
});

describe("ideal customer profiles", () => {
  const b2b = { type: "b2b", name: "Agency owners", industry: "Marketing", location: "India", jobTitle: "Founder", companySize: "1-10", painPoints: "No steady leads" };
  it("asks B2B profiles for a job title and a company size, and a consumer profile for neither", () => {
    expect(r.cleanIcp(b2b)).toMatchObject({ ok: true });
    expect(r.cleanIcp({ ...b2b, jobTitle: "" })).toMatchObject({ ok: false, error: expect.stringMatching(/job title/) });
    expect(r.cleanIcp({ ...b2b, companySize: "" })).toMatchObject({ ok: false, error: expect.stringMatching(/company size/) });
    const b2c = r.cleanIcp({ type: "b2c", name: "Young parents", industry: "Baby care", location: "Pune", ageRange: "25-35", interests: ["parenting", "health"], painPoints: ["No time to shop"] });
    expect(b2c).toMatchObject({ ok: true, value: { type: "b2c", jobTitle: "", ageRange: "25-35", interests: "parenting\nhealth" } });
  });
  it("always needs a name, an industry, a location and a pain point, and keeps the limits of the form", () => {
    for (const k of ["name", "industry", "location", "painPoints"]) expect(r.cleanIcp({ ...b2b, [k]: "" }), k).toMatchObject({ ok: false });
    const long = r.cleanIcp({ ...b2b, name: "n".repeat(300), industry: "i".repeat(300), location: "l".repeat(300), painPoints: "p".repeat(900) });
    expect(long.ok && [long.value.name.length, long.value.industry.length, long.value.location.length, long.value.painPoints.length]).toEqual([100, 200, 200, 500]);
  });
  it("keeps only real platforms, and recognises the same audience twice", () => {
    const v = r.cleanIcp({ ...b2b, platforms: ["instagram", "myspace", "bluesky"], source: "x" }, "ai");
    expect(v.ok && v.value.platforms).toEqual(["instagram", "bluesky"]);
    expect(v.ok && v.value.source).toBe("ai");
    expect(r.sameIcp({ name: "Agency Owners", industry: "a", location: "b", painPoints: "c" }, { name: "agency  owners", industry: "x", location: "y", painPoints: "z" })).toBe(true);
    expect(r.sameIcp({ name: "A", industry: "Retail", location: "Pune", painPoints: "No leads\nmore" }, { name: "B", industry: "retail", location: "pune", painPoints: "no leads" })).toBe(true);
    expect(r.sameIcp({ name: "A", industry: "Retail", location: "Pune", painPoints: "x" }, { name: "B", industry: "Retail", location: "Pune", painPoints: "y" })).toBe(false);
  });
});

describe("the voice card and the tone-match score", () => {
  const voice = { avgSentenceLen: 5, emojiRate: 8, hashtagAvg: 2, always: ["fresh"], never: ["cheap", "guaranteed"], phrases: ["baked with love"] };
  const onVoice = "Fresh bread, baked with love every morning. Come say hi! 🥖 #bakery #fresh";
  const offVoice = "Our company provides guaranteed cheap bread solutions leveraging synergistic multi-stage fermentation methodologies for enterprise clients across multiple verticals worldwide today.";

  it("measures words, sentence length, emoji rate and hashtags", () => {
    expect(r.voiceFeatures("One two three. Four five six! 🎉 #tag")).toMatchObject({ words: 8, hashtags: 1, exclaim: 1 });
    expect(r.voiceFeatures("").words).toBe(0);
    expect(r.voiceFeatures("see https://example.com/a b c").words).toBe(3); // links are not words
  });
  it("ranks an on-voice post above an off-voice one, and caps a post that uses a never-say word", () => {
    const a = r.toneScore(onVoice, voice), b = r.toneScore(offVoice, voice);
    expect(a.score).toBeGreaterThan(b.score);
    expect(a.score).toBeGreaterThanOrEqual(80);
    expect(a.violations).toEqual([]);
    expect(b.violations).toEqual(["cheap", "guaranteed"]);
    expect(b.score).toBeLessThanOrEqual(60);
    expect(r.toneScore("Fresh and cheap bread, baked with love. 🥖 #a #b", voice).score).toBeLessThanOrEqual(60);
  });
  it("learns the measurable part of a voice from real posts and picks anchor examples", () => {
    const posts = ["Fresh bread every morning. Come say hi! 🥖 #bakery", "New sourdough today, baked slowly overnight. Order early. 🥖 #sourdough #bakery", "too short", "Our Sunday special is back: cinnamon rolls, warm and soft. 🥖 #sunday"];
    const l = r.learnVoiceFromPosts(posts);
    expect(l.anchors).toHaveLength(3); // the 'too short' one is left out
    expect(l.hashtagAvg).toBeGreaterThan(0.9);
    expect(l.emojiRate).toBeGreaterThan(0);
  });
  it("cleans a voice card within bounds", () => {
    const v = r.cleanVoice({ toneWords: ["warm", "direct"], formality: 9, humour: -2, pov: "you", never: ["cheap"], anchors: ["a".repeat(2000)] });
    expect(v).toMatchObject({ ok: true, value: { formality: 5, humour: 0, pov: "you", never: ["cheap"] } });
    expect(v.ok && v.value.anchors[0].length).toBe(1500);
  });
  it("warns of drift only after enough drafts, when the rolling tone score is low", () => {
    expect(r.driftOf([40, 40, 40])).toEqual({ score: 40, drifting: false }); // too few drafts to say
    expect(r.driftOf([50, 55, 60, 52, 58, 50]).drifting).toBe(true);
    expect(r.driftOf([90, 85, 88, 92, 87]).drifting).toBe(false);
  });
});

describe("trends: freshness and live data", () => {
  it("labels a topic this week, this month or evergreen, and a topic without a date evergreen", () => {
    expect(r.freshnessOf(NOW - 2 * DAY, NOW)).toBe("week");
    expect(r.freshnessOf(NOW - 7 * DAY, NOW)).toBe("week");
    expect(r.freshnessOf(NOW - 20 * DAY, NOW)).toBe("month");
    expect(r.freshnessOf(NOW - 90 * DAY, NOW)).toBe("evergreen");
    expect(r.freshnessOf(null, NOW)).toBe("evergreen");
  });
  it("has live trend data only when the research key is set", () => {
    expect(r.liveTrendData({} as NodeJS.ProcessEnv)).toBe(false);
    expect(r.liveTrendData({ PERPLEXITY_API_KEY: "  " } as unknown as NodeJS.ProcessEnv)).toBe(false);
    expect(r.liveTrendData({ PERPLEXITY_API_KEY: "pplx-x" } as unknown as NodeJS.ProcessEnv)).toBe(true);
  });
});

describe("predicted engagement potential", () => {
  const s = { painFit: 90, momentum: 80, hook: 70, share: 60, brandFit: 100, saturation: 20 };
  it("is a weighted mean minus the saturation penalty, the same every time", () => {
    const a = r.scoreOpportunity(s, r.DEFAULT_WEIGHTS, true, 2);
    expect(a).toEqual(r.scoreOpportunity(s, r.DEFAULT_WEIGHTS, true, 2));
    // (30*90 + 20*80 + 15*70 + 15*60 + 10*100) / 90 = 80.56; minus 10% of 20 = 78.56
    expect(a.potential).toBe(79);
    expect(a.confidence).toBe("high");
  });
  it("counts momentum as zero without live data, and says the confidence is low", () => {
    const live = r.scoreOpportunity(s, r.DEFAULT_WEIGHTS, true, 1);
    const off = r.scoreOpportunity(s, r.DEFAULT_WEIGHTS, false, 5);
    expect(off.breakdown.momentum).toBe(0);
    expect(off.potential).toBeLessThan(live.potential);
    expect(off.confidence).toBe("low");
    expect(live.confidence).toBe("medium");
  });
  it("stays between 0 and 100 and takes the brand's own weights", () => {
    expect(r.scoreOpportunity({ painFit: 500, momentum: 500, hook: 500, share: 500, brandFit: 500, saturation: 0 }).potential).toBe(100);
    expect(r.scoreOpportunity({ painFit: 0, momentum: 0, hook: 0, share: 0, brandFit: 0, saturation: 100 }).potential).toBe(0);
    const painOnly = { ...r.DEFAULT_WEIGHTS, painFit: 100, momentum: 0, hook: 0, share: 0, brandFit: 0, saturation: 0 };
    expect(r.scoreOpportunity(s, painOnly).potential).toBe(90);
  });
});

describe("hard fails", () => {
  const facts = "Cluvex helps local businesses with social media. Plans start at ₹4,999 a month. We have worked with restaurants and clinics since 2022.";
  const fails = (t: string, extra: Partial<Parameters<typeof r.hardFails>[1]> = {}) => r.hardFails(t, { facts, banned: ["guaranteed results"], ...extra }).map((f) => f.code);

  it("passes a plain, grounded post, with list numbers and the company's own figures", () => {
    expect(fails("3 ways a restaurant can get found on Instagram. Plans start at ₹4,999 a month.")).toEqual([]);
    expect(fails("We have helped clinics since 2022.")).toEqual([]);
  });
  it("blocks an invented statistic, price or year", () => {
    expect(fails("Our clients grow 300% in 30 days.")).toContain("invented_number");
    expect(fails("Plans start at ₹999 a month.")).toContain("invented_number");
    expect(fails("Trusted since 2015.")).toContain("invented_number");
  });
  it("blocks banned claims, engagement bait and sensitive trend-jacking", () => {
    expect(fails("We offer guaranteed results for your page.")).toContain("banned");
    expect(fails("Tag 3 friends to win a free audit!")).toContain("engagement_bait");
    expect(fails("Like and share to win a free month.")).toContain("engagement_bait");
    expect(fails("What the earthquake teaches us about marketing.")).toContain("sensitive_trend");
    expect(fails("Our election results marketing tips")).toContain("sensitive_trend");
  });
  it("blocks proof the company has not provided, and wording that is too close to a competitor", () => {
    expect(fails("Our customers love us. Award-winning service.")).toContain("fake_proof");
    const copy = "Five proven ways restaurants fill empty tables on weekdays using simple local social media posts";
    expect(fails(copy, { competitors: [copy + " today"] })).toContain("copied");
    expect(fails("A different idea about weekday tables", { competitors: [copy] })).not.toContain("copied");
  });
  it("finds invented numbers on their own", () => {
    expect(r.inventedNumbers("Save 40% now. Only 5 spots. 4,999 is the price.", facts)).toEqual(["40%"]);
  });
});

describe("hooks", () => {
  it("guesses the hook type from the first line", () => {
    const t = r.hookTypeOf;
    expect(t("Stop posting every day.\nHere is why")).toBe("stop_doing");
    expect(t("Myth: you need a big budget")).toBe("myth");
    expect(t("5 mistakes restaurants make on Instagram")).toBe("list");
    expect(t("Why do your posts get no reach?")).toBe("question");
    expect(t("We almost closed last winter. Then we changed one thing.")).toBe("story");
    expect(t("Unpopular opinion: hashtags are overrated")).toBe("contrarian");
    expect(t("Get 20% more calls in 30 days")).toBe("result");
    expect(t("Something nobody mentions about reels")).toBe("curiosity");
  });
  it("names nine hook types", () => expect(r.HOOK_TYPES).toHaveLength(9));
});

describe("the critic and rewrite loop", () => {
  const rubric = (n: number): r.Rubric => ({ hook: n, specificity: n, pull: n, share: n, tone: n, platform: n });
  const none = () => [] as r.HardFail[];

  it("totals the rubric by its weights", () => {
    expect(r.rubricTotal(rubric(100))).toBe(100);
    expect(r.rubricTotal(rubric(0))).toBe(0);
    expect(r.rubricTotal({ hook: 100 })).toBe(25);
    expect(r.rubricTotal({ hook: 80, tone: 50 })).toBe(30);
  });
  it("stops at once when the first draft is good enough", async () => {
    let rewrites = 0;
    const out = await r.criticLoop("draft", { critique: async () => ({ rubric: rubric(85), notes: "good" }), rewrite: async (t) => { rewrites++; return t; }, hardFails: none });
    expect(out).toMatchObject({ text: "draft", loops: 0, total: 85, blocked: [] });
    expect(rewrites).toBe(0);
  });
  it("rewrites with the critic's notes until the score clears the threshold", async () => {
    const scores: Record<string, number> = { v0: 40, "v0+": 60, "v0++": 78 };
    const out = await r.criticLoop("v0", { critique: async (t) => ({ rubric: rubric(scores[t]), notes: `fix ${t}` }), rewrite: async (t, notes) => { expect(notes).toBe(`fix ${t}`); return `${t}+`; }, hardFails: none });
    expect(out).toMatchObject({ text: "v0++", loops: 2, total: 78 });
    expect(out.history.map((h) => h.total)).toEqual([40, 60, 78]);
  });
  it("never loops more than three times, and keeps the best version seen, not the last", async () => {
    const scores: Record<string, number> = { a: 30, b: 62, c: 40, d: 35 };
    const next: Record<string, string> = { a: "b", b: "c", c: "d", d: "e" };
    let rewrites = 0;
    const out = await r.criticLoop("a", { critique: async (t) => ({ rubric: rubric(scores[t] ?? 10), notes: "n" }), rewrite: async (t) => { rewrites++; return next[t]; }, hardFails: none });
    expect(rewrites).toBe(3);
    expect(out.loops).toBe(3);
    expect(out.text).toBe("b");
    expect(out.total).toBe(62);
  });
  it("blocks a version with a hard fail whatever its score, and prefers a clean version over a better-scoring one that breaks a rule", async () => {
    const dirty = (t: string): r.HardFail[] => (t.includes("100%") ? [{ code: "invented_number", detail: "x" }] : []);
    const out = await r.criticLoop("Grow 100% faster", { critique: async (t) => ({ rubric: rubric(t.includes("100%") ? 95 : 72), notes: "n" }), rewrite: async () => "Grow steadily", hardFails: dirty });
    expect(out.text).toBe("Grow steadily");
    expect(out.blocked).toEqual([]);
    const stuck = await r.criticLoop("Grow 100% faster", { critique: async () => ({ rubric: rubric(95), notes: "n" }), rewrite: async () => "Now 100% better", hardFails: dirty });
    expect(stuck.blocked).toHaveLength(1);
    expect(stuck.loops).toBe(3);
  });
});

describe("measuring against the account's own baseline", () => {
  it("is the result divided by the median of the account's posts", () => {
    expect(r.medianOf([10, 20, 30])).toBe(20);
    expect(r.medianOf([10, 20, 30, 40])).toBe(25);
    expect(r.overperformance(50, [10, 20, 30])).toBe(2.5);
    expect(r.overperformance(10, [20])).toBe(0.5);
    expect(r.overperformance(10, [])).toBeNull();
    expect(r.overperformance(10, [0, 0])).toBeNull();
  });
  it("groups by hook, format or ICP and calls a group better or worse only with enough posts", () => {
    const rows = [
      { key: "list", ratio: 2 }, { key: "list", ratio: 1.6 }, { key: "list", ratio: 1.4 },
      { key: "story", ratio: 0.5 }, { key: "story", ratio: 0.6 }, { key: "story", ratio: 0.7 },
      { key: "question", ratio: 3 }, { key: "question", ratio: 3 },
      { key: "result", ratio: 1 }, { key: "result", ratio: 1.1 }, { key: "result", ratio: 0.95 },
    ];
    const l = Object.fromEntries(r.learnings(rows).map((x) => [x.key, x]));
    expect(l.list).toMatchObject({ n: 3, mean: 1.67, verdict: "better" });
    expect(l.story.verdict).toBe("worse");
    expect(l.result.verdict).toBe("typical");
    expect(l.question).toMatchObject({ n: 2, verdict: "not enough data" });
    expect(r.learnings(rows)[0].key).toBe("question");
  });
  it("picks a winning hook only with enough pairs and a clear gap", () => {
    expect(r.experimentWinner({ hook: "list", ratios: [2, 1.8, 2.2] }, { hook: "story", ratios: [1, 1.1, 0.9] })).toBe("list");
    expect(r.experimentWinner({ hook: "list", ratios: [1.1, 1.0, 1.05] }, { hook: "story", ratios: [1, 1.1, 0.95] })).toBeNull(); // too close
    expect(r.experimentWinner({ hook: "list", ratios: [2, 2] }, { hook: "story", ratios: [1, 1] })).toBeNull(); // not enough posts
  });
  it("reports calibration only from 30 posts, as a rank correlation", () => {
    const up = Array.from({ length: 30 }, (_, i) => ({ predicted: i, actual: i * 2 }));
    const down = Array.from({ length: 30 }, (_, i) => ({ predicted: i, actual: -i }));
    expect(r.calibration(up.slice(0, 29))).toBeNull();
    expect(r.calibration(up)).toBe(1);
    expect(r.calibration(down)).toBe(-1);
  });
});
