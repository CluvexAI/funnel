// AI crawler access: which AI bots robots.txt lets in. The bot list is the skill's (scripts/fetch_page.py `fetch_robots_txt`, plus Googlebot, which the
// skill's AI-visibility agent counts as critical). Scoring is the agent's: start at 100, minus 15 for each critical crawler blocked (GPTBot, ClaudeBot,
// PerplexityBot, OAI-SearchBot, Googlebot), minus 5 for each secondary one, minus 10 when robots.txt names no sitemap, never below 0.
// Source: CluvexAI/geo-seo-claude, commit d553534 (see NOTICE.md).

import type { CrawlerRow } from "./types";

export interface Bot { bot: string; purpose: string; critical: boolean }
export const AI_CRAWLERS: readonly Bot[] = [
  { bot: "GPTBot", purpose: "OpenAI: training and ChatGPT knowledge", critical: true },
  { bot: "OAI-SearchBot", purpose: "OpenAI: ChatGPT search results", critical: true },
  { bot: "ChatGPT-User", purpose: "OpenAI: pages opened for a ChatGPT user", critical: false },
  { bot: "ClaudeBot", purpose: "Anthropic: Claude", critical: true },
  { bot: "anthropic-ai", purpose: "Anthropic: training", critical: false },
  { bot: "PerplexityBot", purpose: "Perplexity: answers with sources", critical: true },
  { bot: "Googlebot", purpose: "Google Search, which feeds AI Overviews", critical: true },
  { bot: "Google-Extended", purpose: "Google: Gemini and AI features", critical: false },
  { bot: "GoogleOther", purpose: "Google: research and other products", critical: false },
  { bot: "Applebot-Extended", purpose: "Apple: AI features", critical: false },
  { bot: "CCBot", purpose: "Common Crawl: open datasets used to train models", critical: false },
  { bot: "Bytespider", purpose: "ByteDance: TikTok AI", critical: false },
  { bot: "cohere-ai", purpose: "Cohere: training", critical: false },
  { bot: "FacebookBot", purpose: "Meta: AI training and features", critical: false },
  { bot: "Amazonbot", purpose: "Amazon: Alexa answers", critical: false },
];

interface Group { agents: string[]; disallow: string[]; allow: string[] }

export function parseGroups(text: string): { groups: Group[]; sitemaps: string[]; contentSignal: string } {
  const groups: Group[] = [], sitemaps: string[] = [];
  let cur: Group | null = null, lastAgent = false, contentSignal = "";
  for (const raw of text.split(/\r?\n/)) {
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(raw.replace(/#.*$/, "").trim());
    if (!m) continue;
    const key = m[1].toLowerCase(), val = m[2].trim();
    if (key === "sitemap") { if (/^https?:\/\//i.test(val)) sitemaps.push(val); continue; }
    if (key === "content-signal") { contentSignal = val; continue; }
    if (key === "user-agent") { if (!cur || !lastAgent) { cur = { agents: [], disallow: [], allow: [] }; groups.push(cur); } cur.agents.push(val.toLowerCase()); lastAgent = true; continue; }
    lastAgent = false;
    if (!cur) continue;
    if (key === "disallow" && val) cur.disallow.push(val);
    if (key === "allow" && val) cur.allow.push(val);
  }
  return { groups, sitemaps, contentSignal };
}

/**
 * The status of one bot, as the skill decides it: its own group first (else the * group). "Disallow: /" blocks it, other Disallow paths make it partly blocked,
 * anything else allows it. One deliberate difference: an "Allow: /" in the same group wins over "Disallow: /" (RFC 9309), where the skill's script ignores Allow.
 */
export function botStatus(groups: Group[], bot: string): "allowed" | "partial" | "blocked" {
  const own = groups.find((x) => x.agents.includes(bot.toLowerCase()));
  const g = own ?? groups.find((x) => x.agents.includes("*"));
  if (!g) return "allowed";
  if (g.disallow.includes("/") && !g.allow.includes("/")) return "blocked";
  // Like the skill, "partly blocked" is only said of a bot that has a group of its own; a few closed folders under * are ordinary.
  return own && g.disallow.some((p) => p !== "/") ? "partial" : "allowed";
}

export interface CrawlerReport { rows: CrawlerRow[]; score: number | null; sitemapListed: boolean; blockedCritical: number }

/** `robots` is the file's text, "" when there is no robots.txt, or null when it could not be read (nothing is then guessed). */
export function crawlerReport(robots: string | null): CrawlerReport {
  if (robots === null) return { rows: AI_CRAWLERS.map((b) => ({ ...b, status: "unknown" as const, recommend: "" })), score: null, sitemapListed: false, blockedCritical: 0 };
  const { groups, sitemaps } = parseGroups(robots);
  const rows: CrawlerRow[] = AI_CRAWLERS.map((b) => {
    const status = botStatus(groups, b.bot);
    return { ...b, status, recommend: status === "blocked" ? (b.critical ? "Allow it: this bot is how your site gets into AI answers." : "Optional: blocking training-only bots is a reasonable choice.") : status === "partial" ? "Some paths are closed to it. Check they are the ones you mean to hide." : "" };
  });
  const blockedCritical = rows.filter((r) => r.critical && r.status === "blocked").length;
  const blockedOther = rows.filter((r) => !r.critical && r.status === "blocked").length;
  const sitemapListed = sitemaps.length > 0;
  return { rows, score: Math.max(0, 100 - blockedCritical * 15 - blockedOther * 5 - (sitemapListed ? 0 : 10)), sitemapListed, blockedCritical };
}
