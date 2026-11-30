import { describe, expect, it } from "vitest";
import { buildPlan, compareTable, visitorTrend } from "../plan";
import { parseVisitorHistory } from "../signals";
import type { Check, DeepAudit, Section, SectionKey } from "../deep";
import type { Competitor, Metrics } from "../local";

const M = (n: number): Metrics => ({ search: n, wordOfMouth: n, reviewsBuzz: n, referral: n });
const rival = (o: Partial<Competitor> = {}): Competitor => ({ name: "Rival", category: "Restaurant", rating: 4.5, reviews: 400, website: "https://r.example", thumbnail: "", mapsUrl: "", fame: 70, metrics: M(70), insight: "", ...o });
const ck = (id: string, status: Check["status"], fix = `Fix ${id}`): Check => ({ id, label: id, status, detail: `${id} detail`, fix });
const deepOf = (by: Partial<Record<SectionKey, Check[]>>): DeepAudit => {
  const sec = (k: SectionKey): Section => ({ score: null, checks: by[k] ?? [] });
  return { trade: "food", tradeLabel: "Restaurant", measuredAt: 0, site: { pagesRead: 1, moreThanRead: false, sitemapUrls: null, speed: null }, sections: { technical: sec("technical"), structure: sec("structure"), seo: sec("seo"), aeo: sec("aeo"), gmb: sec("gmb"), social: sec("social") }, keywords: [], content: [], pages: [], notes: { technical: "", structure: "", seo: "", aeo: "", gmb: "", social: "" } };
};

describe("compareTable", () => {
  const you = { name: "Anushree's", rating: 4.7, reviews: 133, website: "", fame: 40, metrics: M(40) };
  it("judges each row against the best rival", () => {
    const t = compareTable(you, [rival(), rival({ name: "R2", rating: 4.9, reviews: 90, website: "" })]);
    const row = (l: string) => t.rows.find((r) => r.label === l)!;
    expect(t.names).toEqual(["Anushree's", "Rival", "R2"]);
    expect(row("Google rating").verdict).toBe("behind");
    expect(row("Google reviews")).toMatchObject({ you: "133", others: ["400", "90"], verdict: "behind" });
    expect(row("Has a website")).toMatchObject({ you: "No", verdict: "behind" });
    expect(row("Local fame score").verdict).toBe("behind");
  });
  it("says ahead, even, and unknown correctly, and caps rivals at three", () => {
    const t = compareTable({ ...you, rating: 4.9, reviews: null, website: "https://x.example", fame: 90 }, [rival(), rival(), rival(), rival()]);
    expect(t.names).toHaveLength(4);
    expect(t.rows.find((r) => r.label === "Google rating")!.verdict).toBe("ahead");
    expect(t.rows.find((r) => r.label === "Google reviews")!.verdict).toBe("unknown");
    expect(t.rows.find((r) => r.label === "Has a website")!.verdict).toBe("even");
  });
  it("compares Maps positions where lower is better, and treats missing as not in results", () => {
    const t = compareTable({ ...you, mapsPosition: null }, [rival({ ranks: [{ keyword: "k", position: 2 }] })]);
    const r = t.rows.find((x) => x.label.startsWith("Google Maps"))!;
    expect(r.you).toBe("Not in top results");
    expect(r.others).toEqual(["#2"]);
    expect(r.verdict).toBe("unknown");
    const t2 = compareTable({ ...you, mapsPosition: 1 }, [rival({ ranks: [{ keyword: "k", position: 5 }] })]);
    expect(t2.rows.find((x) => x.label.startsWith("Google Maps"))!.verdict).toBe("ahead");
  });
  it("leaves out the metric rows when the business has none", () => {
    expect(compareTable({ ...you, metrics: null }, [rival()]).rows.some((r) => r.label === "Word of mouth")).toBe(false);
  });
});

describe("buildPlan", () => {
  it("puts quick fixes first, build work next, and orders failures before warnings, capped per window", () => {
    const checks = [ck("hours", "warn"), ck("phone", "fail"), ck("photos", "warn"), ck("description", "fail"), ck("categories", "warn"), ck("price", "warn"), ck("rating", "warn")];
    const p = buildPlan(deepOf({ gmb: checks, aeo: [ck("schema", "fail", "Add markup")], seo: [ck("thin", "warn", "Write more")] }), undefined, [], null, null);
    expect(p.d30).toHaveLength(5);
    expect(p.d30[0].section).toBe("gmb");
    expect(p.d30.slice(0, 2).map((i) => i.why)).toEqual(expect.arrayContaining([expect.stringMatching(/phone|description/)]));
    expect(p.d60.map((i) => i.title)).toContain("Add markup");
    expect(p.d90.map((i) => i.title)).toContain("Write more");
  });
  it("skips checks that were not measured, passed, or have no fix", () => {
    const p = buildPlan(deepOf({ gmb: [ck("hours", "unknown"), ck("phone", "pass"), ck("photos", "fail", "")] }), undefined, [], null, null);
    expect(p.d30).toEqual([]);
  });
  it("asks for reviews when well below rivals, and never leaves the last window empty", () => {
    const p = buildPlan(undefined, undefined, [rival({ reviews: 400 }), rival({ reviews: 200 })], 4.0, 133);
    expect(p.d30.map((i) => i.title)).toEqual(expect.arrayContaining(["Ask every happy customer for a Google review", expect.stringMatching(/Reply to every review/)]));
    expect(p.d90.length).toBeGreaterThan(0);
    expect(buildPlan(undefined, undefined, [rival({ reviews: 100 })], 4.8, 140).d30).toEqual([]);
  });
  it("does not duplicate an item", () => {
    const p = buildPlan(deepOf({ gmb: [ck("hours", "fail", "Same fix")], technical: [ck("robots", "fail", "Same fix")] }), undefined, [], null, null);
    expect([...p.d30, ...p.d60, ...p.d90].filter((i) => i.title === "Same fix")).toHaveLength(1);
  });
});

describe("visitor history", () => {
  it("reads month lines in several shapes and drops junk", () => {
    expect(parseVisitorHistory("Jan 2026: 1200\n2026-02 1,500\nMar 1.2K\nnonsense\nApr 2026 = -5\nMay 2026 - 900")).toEqual([
      { month: "Jan 2026", visitors: 1200 }, { month: "2026-02", visitors: 1500 }, { month: "Mar", visitors: 1200 }, { month: "May 2026", visitors: 900 },
    ]);
  });
  it("keeps 12 months at most and computes the trend", () => {
    expect(parseVisitorHistory(Array.from({ length: 20 }, (_, i) => `Jan ${2000 + i}: ${i + 1}`).join("\n"))).toHaveLength(12);
    expect(visitorTrend([{ month: "a", visitors: 1000 }, { month: "b", visitors: 1500 }])).toBe(50);
    expect(visitorTrend([{ month: "a", visitors: 1000 }])).toBeNull();
    expect(visitorTrend([{ month: "a", visitors: 0 }, { month: "b", visitors: 5 }])).toBeNull();
  });
});

import { gmbOnly } from "../deep";
import { DEFAULT_PRICES } from "@/lib/credits/store";

describe("quick audit", () => {
  it("keeps only the Google profile section and clears the website data", () => {
    const d = deepOf({ gmb: [ck("hours", "fail")], technical: [ck("robots", "fail")], seo: [ck("titles", "warn")] });
    d.keywords = [{ term: "x", score: 1, inTitle: true, inH1: false, position: null }];
    d.notes.technical = "note";
    const q = gmbOnly(d);
    expect(q.sections.gmb.checks).toHaveLength(1);
    expect(q.sections.technical).toEqual({ score: null, checks: [] });
    expect(q.sections.seo.checks).toEqual([]);
    expect(q.keywords).toEqual([]);
    expect(q.notes.technical).toBe("");
    expect(q.site.pagesRead).toBe(0);
  });
  it("prices the deep audit above the quick one", () => {
    expect(DEFAULT_PRICES["ai-audit-deep"]).toBeGreaterThan(DEFAULT_PRICES["ai-audit"]);
  });
});

import { parseSocialPage, socialChecks, socialProfile, socialProfilesFrom, type SocialProfile } from "../social";

describe("social profiles", () => {
  it("accepts a business page and rejects share buttons, posts and logins", () => {
    expect(socialProfile("https://www.instagram.com/anushree.finedine/?hl=en")).toEqual({ network: "instagram", url: "https://www.instagram.com/anushree.finedine" });
    expect(socialProfile("https://m.facebook.com/AnushreeFineDine/?ref=bookmarks")).toEqual({ network: "facebook", url: "https://www.facebook.com/AnushreeFineDine" });
    expect(socialProfile("https://www.facebook.com/profile.php?id=100012345&sk=photos")).toEqual({ network: "facebook", url: "https://www.facebook.com/profile.php?id=100012345" });
    expect(socialProfile("https://www.facebook.com/pages/Fine-Dine/12345")?.url).toBe("https://www.facebook.com/pages/Fine-Dine/12345");
    expect(socialProfile("https://www.facebook.com/sharer/sharer.php?u=x")).toBeNull();
    expect(socialProfile("https://www.facebook.com/sharer.php?u=x")).toBeNull();
    expect(socialProfile("https://www.instagram.com/p/Cabc123/")).toBeNull();
    expect(socialProfile("https://www.instagram.com/explore/tags/food/")).toBeNull();
    expect(socialProfile("https://twitter.com/intent/tweet?text=x")).toBeNull();
    expect(socialProfile("https://notfacebook.com/page")).toBeNull();
    expect(socialProfile("javascript:alert(1)")).toBeNull();
    expect(socialProfile("//www.instagram.com/shop_name")?.url).toBe("https://www.instagram.com/shop_name");
  });
  it("keeps the first profile per network", () => {
    expect(socialProfilesFrom(["https://instagram.com/a", "https://instagram.com/b", "https://facebook.com/sharer/sharer.php", "https://facebook.com/c"]).map((p) => p.url)).toEqual(["https://www.instagram.com/a", "https://www.facebook.com/c"]);
  });
  it("reads an Instagram and a Facebook page, and spots a login wall", () => {
    const ig = parseSocialPage("instagram", `<meta property="og:title" content="Fine Dine (@finedine) • Instagram photos"><meta property="og:image" content="x"><meta property="og:description" content="1,234 Followers, 56 Following, 78 Posts - Fine Dine (@finedine) on Instagram: &quot;Family restaurant in Badlapur. Call 98310 12129&quot;">`);
    expect(ig).toMatchObject({ followers: 1234, following: 56, posts: 78, hasImage: true, walled: false, name: "Fine Dine" });
    expect(ig.bio).toBe("Family restaurant in Badlapur. Call 98310 12129");
    const fb = parseSocialPage("facebook", `<meta property="og:title" content="Fine Dine | Badlapur"><meta property="og:description" content="Fine Dine, Badlapur. 2.5K likes · 40 talking about this · 12 were here. Best North Indian food.">`);
    expect(fb).toMatchObject({ followers: 2500, talkingAbout: 40, wereHere: 12 });
    expect(fb.bio).toBe("Best North Indian food.");
    expect(parseSocialPage("instagram", "<html><head><title>Instagram</title></head></html>").walled).toBe(true);
  });
  const p = (o: Partial<SocialProfile>): SocialProfile => ({ network: "instagram", url: "https://www.instagram.com/x", foundOn: ["google"], followers: null, posts: null, readable: true, ...o });
  const status = (cs: ReturnType<typeof socialChecks>, id: string) => cs.find((c) => c.id === id)?.status;
  it("fails a business with no pages, but not one whose pages simply could not be read", () => {
    expect(socialChecks({ profiles: [], websiteLinks: false })[0]).toMatchObject({ id: "social-found", status: "fail" });
    const walled = socialChecks({ profiles: [p({ readable: false }), p({ network: "facebook", readable: false })], websiteLinks: true, websiteUrl: "https://x.example" });
    expect(status(walled, "social-found")).toBe("pass");
    expect(status(walled, "social-readable")).toBe("unknown");
    expect(walled.some((c) => c.status === "fail")).toBe(false);
  });
  it("uses the owner's follower figures when the page cannot be read", () => {
    const c = socialChecks({ profiles: [p({ readable: false })], websiteLinks: false, manual: { instagramFollowers: 120 } });
    expect(status(c, "ig-followers")).toBe("fail");
  });
  it("judges audience, content, bio and the website link", () => {
    const c = socialChecks({ city: "Badlapur", phone: "098310 12129", websiteUrl: "https://x.example", websiteLinks: false, profiles: [p({ followers: 800, posts: 5, bio: "Tasty food" }), p({ network: "facebook", url: "https://www.facebook.com/f", followers: 2500, bio: "Family restaurant in Badlapur. Call 98310 12129", wereHere: 10 })] });
    expect(status(c, "social-found")).toBe("pass");
    expect(status(c, "social-site-links")).toBe("warn");
    expect(status(c, "ig-followers")).toBe("warn");
    expect(status(c, "fb-followers")).toBe("pass");
    expect(status(c, "ig-posts")).toBe("fail");
    expect(status(c, "instagram-bio")).toBe("warn");
    expect(status(c, "facebook-bio")).toBe("pass");
    expect(status(c, "fb-checkins")).toBe("warn");
  });
  it("warns when only one network exists", () => {
    expect(status(socialChecks({ profiles: [p({})], websiteLinks: true }), "social-found")).toBe("warn");
  });
});
