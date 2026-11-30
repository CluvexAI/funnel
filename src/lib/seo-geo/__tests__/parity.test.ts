// Parity with the GEO-SEO skill. `__fixtures__/parity/reference.json` was produced by running the skill's own scripts (CluvexAI/geo-seo-claude, commit
// d553534: citability_scorer.py, fetch_page.py, llmstxt_generator.py) on the HTML, robots.txt and llms.txt files next to it, by
// `scripts/geo-parity/make-reference.py`. These tests run our TypeScript on the same files and require the same answers: every passage score and each of
// its five parts exactly, the same SSR verdict, the same crawler status per bot, and the same llms.txt format findings. Re-run the Python script when the
// pinned commit changes; a difference here means our port has drifted.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { botStatus, crawlerReport, parseGroups } from "../crawlers";
import { extractBlocks, scorePage, scorePassage } from "../citability";
import { validateLlmsTxt } from "../llmstxt";
import { detectSsr } from "../ssr";

const dir = path.join(process.cwd(), "src/lib/seo-geo/__fixtures__/parity");
const ref = JSON.parse(readFileSync(path.join(dir, "reference.json"), "utf8")) as {
  html: Record<string, { blocks: { heading: string; word_count: number; total: number; breakdown: Record<string, number> }[]; average: number; has_ssr_content: boolean; word_count: number }>;
  robots: Record<string, { status: Record<string, string>; sitemaps: string[] }>;
  llms: Record<string, Record<string, unknown>>;
};
const read = (...p: string[]): string => readFileSync(path.join(dir, ...p), "utf8");

describe("citability matches the skill's citability_scorer.py", () => {
  for (const name of Object.keys(ref.html)) {
    it(`${name}: same passages, same five parts, same total for each`, () => {
      const expected = ref.html[name].blocks;
      const got = extractBlocks(read("html", `${name}.html`));
      expect(got.length, "number of passages").toBe(expected.length);
      got.forEach((b, i) => {
        const s = scorePassage(b.scoreText, b.heading);
        const e = expected[i];
        expect(b.heading, `heading ${i}`).toBe(e.heading);
        expect(b.scoreText.split(/\s+/).filter(Boolean).length, `words ${i}`).toBe(e.word_count);
        expect(s.answer, `answer block ${i}`).toBe(e.breakdown.answer_block_quality);
        expect(s.selfContained, `self-containment ${i}`).toBe(e.breakdown.self_containment);
        expect(s.structure, `structure ${i}`).toBe(e.breakdown.structural_readability);
        expect(s.statistics, `statistics ${i}`).toBe(e.breakdown.statistical_density);
        expect(s.unique, `uniqueness ${i}`).toBe(e.breakdown.uniqueness_signals);
        expect(s.total, `total ${i}`).toBe(e.total);
      });
    });
    it(`${name}: the page average equals the skill's average_citability_score`, () => {
      const p = scorePage(read("html", `${name}.html`), "/");
      expect(p.average ?? 0).toBe(ref.html[name].average);
    });
  }
  it("shows readable text even though it scores on the skill's joined text", () => {
    const b = extractBlocks(read("html", "inline-markup.html"))[0];
    expect(b.text).toContain("a family dental practice on MG Road"); // spaces kept for people
    expect(b.scoreText).toContain("is afamily dental practiceonMG Roadin Pune"); // BeautifulSoup get_text(strip=True) joins the pieces around tags with nothing
  });
});

describe("server-side rendering matches fetch_page.py", () => {
  for (const name of Object.keys(ref.html)) {
    it(`${name}: same verdict and the same word count`, () => {
      const r = detectSsr(read("html", `${name}.html`));
      expect(!r.clientOnly, "has SSR content").toBe(ref.html[name].has_ssr_content);
      expect(r.words, "words on the page").toBe(ref.html[name].word_count);
    });
  }
});

describe("AI crawler status matches fetch_robots_txt", () => {
  const SKILL_BOTS = ["GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "anthropic-ai", "PerplexityBot", "CCBot", "Bytespider", "cohere-ai", "Google-Extended", "GoogleOther", "Applebot-Extended", "FacebookBot", "Amazonbot"];
  const map = (s: string): string => (s === "BLOCKED" || s === "BLOCKED_BY_WILDCARD" ? "blocked" : s === "PARTIALLY_BLOCKED" ? "partial" : "allowed");
  for (const name of Object.keys(ref.robots)) {
    it(`${name}: the same status for all 14 bots, and the same sitemaps`, () => {
      const text = name === "none" ? "" : read("robots", `${name}.txt`);
      const { groups, sitemaps } = parseGroups(text);
      for (const bot of SKILL_BOTS) expect(botStatus(groups, bot), bot).toBe(map(ref.robots[name].status[bot]));
      expect(sitemaps).toEqual(ref.robots[name].sitemaps);
      expect(crawlerReport(text).rows.map((r) => r.bot)).toEqual(expect.arrayContaining(SKILL_BOTS));
    });
  }
});

describe("llms.txt checks match validate_llmstxt, and the score follows the skill's tiers", () => {
  const SCORE: Record<string, number> = { absent: 0, malformed: 30, "title-only": 30, minimal: 50, good: 70, comprehensive: 100 };
  for (const name of readdirSync(path.join(dir, "llms")).filter((f) => f.endsWith(".txt")).map((f) => f.slice(0, -4))) {
    it(`${name}: same format findings and tier`, () => {
      const e = ref.llms[name];
      const r = validateLlmsTxt(read("llms", `${name}.txt`), e.full === true);
      expect(r.present).toBe(e.exists);
      expect(r.formatValid).toBe(e.format_valid);
      expect(r.hasTitle).toBe(e.has_title);
      expect(r.hasDescription).toBe(e.has_description);
      expect(r.hasSections).toBe(e.has_sections);
      expect(r.hasLinks).toBe(e.has_links);
      expect(r.sectionCount).toBe(e.section_count);
      expect(r.linkCount).toBe(e.link_count);
      for (const issue of e.issues as string[]) expect(r.issues, issue).toContain(issue);
      expect(r.score).toBe(SCORE[name]);
    });
  }
  it("absent: none", () => {
    expect(validateLlmsTxt(null).score).toBe(0);
    expect(ref.llms.absent.exists).toBe(false);
  });
});
