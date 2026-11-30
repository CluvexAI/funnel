// The robots.txt builder keeps the owner's rules, the status after matches what a re-scan reads, and the trap finder names real problems.
import { describe, expect, it } from "vitest";
import { botStatus, parseGroups } from "../../crawlers";
import { buildRobots, diffLines, findTraps, statusMap, verdictFor } from "../robots";

const OWN = "User-agent: *\nDisallow: /admin/\nDisallow: /cart\n\nSitemap: https://a.com/sitemap.xml\n";

describe("building a robots.txt", () => {
  it("keeps the owner's rules and sitemap, and adds the AI policy", () => {
    const b = buildRobots(OWN, "search-only", "");
    expect(b.text).toContain("Disallow: /admin/");
    expect(b.text).toContain("Disallow: /cart");
    expect(b.text.match(/Sitemap:/g)).toHaveLength(1);
    expect(b.text).toContain("User-agent: GPTBot\nDisallow: /");
    expect(b.text).toContain("User-agent: OAI-SearchBot\nAllow: /");
  });
  it("matches what the scan reads: allowed search bots, blocked training bots, even when * blocks everything", () => {
    const closed = "User-agent: *\nDisallow: /\n";
    expect(statusMap(closed).GPTBot).toBe("blocked");
    const open = statusMap(buildRobots(closed, "open", "").text);
    expect(open.GPTBot).toBe("allowed");
    expect(open.Googlebot).toBe("allowed");
    const so = statusMap(buildRobots(OWN, "search-only", "").text);
    expect(so.PerplexityBot).toBe("allowed");
    expect(so.CCBot).toBe("blocked");
    expect(so.GPTBot).toBe("blocked");
  });
  it("is stable: building again from its own output changes nothing", () => {
    const once = buildRobots(OWN, "search-only", "https://a.com/sitemap.xml").text;
    expect(buildRobots(once, "search-only", "https://a.com/sitemap.xml").text).toBe(once);
  });
  it("replaces an old AI-only group, leaves a mixed group alone and says so, and adds a given sitemap only when none exists", () => {
    const old = "User-agent: GPTBot\nDisallow: /\n\nUser-agent: Googlebot\nUser-agent: Bingbot\nDisallow: /tmp/\n";
    const b = buildRobots(old, "open", "https://a.com/sitemap.xml");
    expect(b.replaced).toContain("gptbot");
    expect(b.text).toContain("Disallow: /tmp/");
    expect(b.notes.join(" ")).toMatch(/together with other bots/);
    expect(b.text).toContain("Sitemap: https://a.com/sitemap.xml");
    expect(buildRobots(OWN, "open", "https://other.com/s.xml").text).not.toContain("other.com");
  });
  it("handles an empty or missing file", () => {
    const b = buildRobots("", "open", "");
    expect(b.notes.join(" ")).toMatch(/No Sitemap line/);
    expect(parseGroups(b.text).groups.length).toBeGreaterThan(10);
    expect(botStatus(parseGroups(b.text).groups, "ClaudeBot")).toBe("allowed");
  });
});

describe("diff and traps", () => {
  it("marks added and removed lines", () => {
    const d = diffLines("a\nb\nc", "a\nc\nd");
    expect(d.filter((x) => x.kind === "del").map((x) => x.text)).toEqual(["b"]);
    expect(d.filter((x) => x.kind === "add").map((x) => x.text)).toEqual(["d"]);
    expect(diffLines("same", "same").every((x) => x.kind === "same")).toBe(true);
  });
  it("finds blocking everything, blocking Googlebot, blocked assets and long crawl delays, and nothing in a healthy file", () => {
    expect(findTraps("User-agent: *\nDisallow: /\n").some((t) => t.level === "high")).toBe(true);
    expect(findTraps("User-agent: Googlebot\nDisallow: /\n").map((t) => t.text).join()).toMatch(/Googlebot/);
    expect(findTraps("User-agent: *\nDisallow: /wp-content/\nCrawl-delay: 30\n")).toHaveLength(2);
    expect(findTraps(OWN)).toEqual([]);
    expect(findTraps("")).toEqual([]);
  });
});

describe("bot verdicts", () => {
  it("says blocked only when an ordinary request works and the bot's does not", () => {
    expect(verdictFor(200, 200)).toBe("reaches");
    expect(verdictFor(200, 403)).toBe("possibly-blocked");
    expect(verdictFor(500, 403)).toBe("error");
    expect(verdictFor(200, null)).toBe("error");
  });
});
