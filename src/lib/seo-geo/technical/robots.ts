// Technical workbench logic, pure: build a robots.txt that keeps the owner's own rules and adds a policy for AI crawlers, show what changed, and spot
// rules that quietly hurt. Nothing here touches the network.

import { AI_CRAWLERS, botStatus, parseGroups } from "../crawlers";

export type Policy = "open" | "search-only";
export const POLICY_LABEL: Record<Policy, string> = { open: "Allow all AI crawlers", "search-only": "Allow search and answer crawlers, block training-only ones" };

/** Bots that only collect training data: not needed to appear in answers. */
export const TRAINING_ONLY = ["GPTBot", "anthropic-ai", "CCBot", "Google-Extended", "Applebot-Extended", "Bytespider", "cohere-ai", "FacebookBot"] as const;
const lc = (s: string) => s.toLowerCase();
export const MANAGED: readonly string[] = AI_CRAWLERS.map((b) => b.bot);

interface Block { agents: string[]; lines: string[] }

/** Splits the file into User-agent groups; lines before the first group (and Sitemap lines) are kept as they are. */
function split(text: string): { head: string[]; blocks: Block[] } {
  const head: string[] = [], blocks: Block[] = [];
  let cur: Block | null = null, afterAgents = false;
  for (const raw of text.replace(/\r\n/g, "\n").split("\n")) {
    const m = /^\s*user-agent\s*:\s*(.*?)\s*(#.*)?$/i.exec(raw);
    if (m) {
      if (!cur || afterAgents) { cur = { agents: [], lines: [] }; blocks.push(cur); afterAgents = false; }
      cur.agents.push(lc(m[1])); cur.lines.push(raw); continue;
    }
    if (/^\s*sitemap\s*:/i.test(raw)) { head.push(raw); continue; }
    if (!cur) { head.push(raw); continue; }
    if (raw.trim()) afterAgents = true;
    cur.lines.push(raw);
  }
  return { head, blocks };
}

export interface BuiltRobots { text: string; kept: number; replaced: string[]; notes: string[] }

/** The owner's rules stay. Groups that name only AI crawlers are replaced by the chosen policy; a group that names an AI crawler together with other bots is left alone and reported. */
export function buildRobots(existing: string, policy: Policy, sitemapUrl: string): BuiltRobots {
  const { head, blocks } = split(existing.split("\n").filter((l) => !/^\s*# AI crawlers \(/.test(l)).join("\n"));
  const managed = new Set(MANAGED.map(lc));
  const replaced: string[] = [], notes: string[] = [];
  const kept: Block[] = [];
  for (const b of blocks) {
    const ai = b.agents.filter((a) => managed.has(a));
    if (ai.length && ai.length === b.agents.length) { replaced.push(...b.agents); continue; }
    if (ai.length) notes.push(`A rule group names ${ai.join(", ")} together with other bots, so it was left as it is. Check it does what you want.`);
    kept.push(b);
  }
  const out: string[] = [];
  const body = [...head.filter((l) => !/^\s*sitemap\s*:/i.test(l)), ...kept.flatMap((b) => ["", ...b.lines])].join("\n").replace(/\n{3,}/g, "\n\n").trim();
  if (body) out.push(body, "");
  out.push("# AI crawlers (" + POLICY_LABEL[policy] + ")");
  for (const b of AI_CRAWLERS) {
    const block = policy === "search-only" && (TRAINING_ONLY as readonly string[]).includes(b.bot);
    out.push(`User-agent: ${b.bot}`, block ? "Disallow: /" : "Allow: /", "");
  }
  const sitemaps = [...head, ...kept.flatMap((b) => b.lines)].filter((l) => /^\s*sitemap\s*:/i.test(l));
  const hasSitemap = sitemaps.length > 0;
  for (const l of sitemaps) out.push(l.trim());
  if (!hasSitemap && sitemapUrl) out.push(`Sitemap: ${sitemapUrl}`);
  else if (!hasSitemap) notes.push("No Sitemap line was added because no sitemap address was given.");
  return { text: out.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n", kept: kept.length, replaced: [...new Set(replaced)], notes };
}

/** Each bot's status under a robots.txt text: the same reading the scan uses, so the result matches what a rescan will show. */
export function statusMap(text: string): Record<string, "allowed" | "partial" | "blocked"> {
  const { groups } = parseGroups(text);
  return Object.fromEntries(AI_CRAWLERS.map((b) => [b.bot, botStatus(groups, b.bot)]));
}

export interface DiffLine { kind: "same" | "add" | "del"; text: string }
/** A line diff (longest common subsequence), small enough for a robots.txt. */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = before.replace(/\r\n/g, "\n").trimEnd().split("\n"), b = after.replace(/\r\n/g, "\n").trimEnd().split("\n");
  if (a.length * b.length > 250_000) return [...a.map((t) => ({ kind: "del" as const, text: t })), ...b.map((t) => ({ kind: "add" as const, text: t }))];
  const dp = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: DiffLine[] = [];
  let i = 0, j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { out.push({ kind: "same", text: a[i] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) out.push({ kind: "del", text: a[i++] });
    else out.push({ kind: "add", text: b[j++] });
  }
  while (i < a.length) out.push({ kind: "del", text: a[i++] });
  while (j < b.length) out.push({ kind: "add", text: b[j++] });
  return out;
}

export interface Trap { level: "high" | "medium"; text: string }
/** Rules that quietly hurt: blocking everyone, blocking the files pages need, or throttling crawlers. */
export function findTraps(text: string): Trap[] {
  const { groups } = parseGroups(text);
  const traps: Trap[] = [];
  const star = groups.find((g) => g.agents.includes("*"));
  if (star?.disallow.includes("/") && !star.allow.includes("/")) traps.push({ level: "high", text: "Disallow: / under User-agent: * closes the whole site to every crawler that has no group of its own." });
  const g = groups.find((x) => x.agents.includes("googlebot"));
  if (g?.disallow.includes("/") && !g.allow.includes("/")) traps.push({ level: "high", text: "Googlebot is blocked from the whole site." });
  for (const grp of groups) for (const p of grp.disallow) {
    if (/^\/(wp-content|wp-includes|assets|static|css|js|_next|images?)\/?$/i.test(p) || /\.(css|js)\$?$/i.test(p)) traps.push({ level: "medium", text: `Disallow: ${p} blocks files pages need to display, so crawlers may not see the page as visitors do.` });
    if (/sitemap/i.test(p)) traps.push({ level: "medium", text: `Disallow: ${p} blocks the sitemap.` });
  }
  const delay = /^\s*crawl-delay\s*:\s*(\d+)/im.exec(text);
  if (delay && Number(delay[1]) >= 10) traps.push({ level: "medium", text: `Crawl-delay: ${delay[1]} makes crawlers wait long between pages; most ignore it, some obey it.` });
  return [...new Map(traps.map((t) => [t.text, t])).values()];
}

/** The bots a firewall check tries, with the user-agent strings those bots send. */
export const BOT_AGENTS: readonly { bot: string; ua: string }[] = [
  { bot: "GPTBot", ua: "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.1; +https://openai.com/gptbot" },
  { bot: "OAI-SearchBot", ua: "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot" },
  { bot: "ChatGPT-User", ua: "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot" },
  { bot: "ClaudeBot", ua: "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)" },
  { bot: "PerplexityBot", ua: "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)" },
  { bot: "Googlebot", ua: "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" },
];

export type BotVerdict = "reaches" | "possibly-blocked" | "error";
/** Compare what a bot-like request got with what an ordinary browser-like one got. A difference points to a firewall or CDN rule. */
export function verdictFor(baseline: number | null, got: number | null): BotVerdict {
  if (got === null) return "error";
  if (got >= 200 && got < 400) return "reaches";
  if (baseline !== null && baseline >= 200 && baseline < 400) return "possibly-blocked";
  return "error";
}
