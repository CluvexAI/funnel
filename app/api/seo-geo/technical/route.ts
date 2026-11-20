// Technical workbench. Pure actions are free; actions that fetch the website are throttled and charged a small amount (lib/credits/meter.ts).
//   {action: "inspect", host}                          reads the site's robots.txt, llms.txt and llms-full.txt (public addresses only)
//   {action: "build", existing, policy, sitemap?}      builds a robots.txt that keeps the existing rules, with the diff and each bot's status before and after
//   {action: "bots", host}                             asks the home page the way the main AI bots do and compares with an ordinary request
//   {action: "llms", text, full?}                      checks an llms.txt the owner wrote
//   {action: "llms-draft", host}                       the starting llms.txt from the newest scan of the site
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { metered } from "@/lib/credits/meter";
import { normalizePublicUrl, safeFetchText } from "@/lib/net/safe-fetch";
import { validateLlmsTxt } from "@/lib/seo-geo/llmstxt";
import { normHost } from "@/lib/seo-geo/playbook/store";
import { BOT_AGENTS, buildRobots, diffLines, findTraps, statusMap, verdictFor, type Policy } from "@/lib/seo-geo/technical/robots";
import { listScans } from "@/lib/seo-geo/store";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";

const recent: number[] = [];
const MAX_PER_MINUTE = 10;
const MAX_TEXT = 60_000;

async function textOf(host: string, file: string): Promise<{ text: string | null; status: number | null }> {
  try {
    const res = await safeFetchText(`https://${host}/${file}`, { timeoutMs: 8000, maxBytes: 300_000, accept: "text/plain,*/*;q=0.5" });
    if (res.status >= 400 || /^\s*<(!doctype|html)/i.test(res.body)) return { text: null, status: res.status };
    return { text: res.body, status: res.status };
  } catch { return { text: null, status: null }; }
}

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const action = str(r.body.action);

  if (action === "build") {
    const existing = str(r.body.existing).slice(0, MAX_TEXT);
    const policy: Policy = r.body.policy === "open" ? "open" : "search-only";
    let sitemap = str(r.body.sitemap).trim();
    if (sitemap) { try { sitemap = normalizePublicUrl(sitemap).toString(); } catch { return failure({ error: "The sitemap address is not a public web address.", code: "invalid", status: 400 }); } }
    const built = buildRobots(existing, policy, sitemap);
    return done({ ...built, diff: diffLines(existing, built.text), before: statusMap(existing), after: statusMap(built.text), traps: findTraps(built.text) });
  }
  if (action === "llms") {
    const text = str(r.body.text).slice(0, MAX_TEXT);
    return done({ report: validateLlmsTxt(text, r.body.full === true) });
  }
  if (action === "llms-draft") {
    const host = normHost(str(r.body.host));
    const scan = listScans().find((s) => s.status === "ready" && normHost(s.host) === host);
    if (!scan) return failure({ error: "Scan the website first: the file is built from the pages the scan found.", code: "not_found", status: 404 });
    return done({ text: scan.llmsTxt.suggested, report: validateLlmsTxt(scan.llmsTxt.suggested, false) });
  }
  if (action !== "inspect" && action !== "bots") return failure({ error: "Unknown action.", code: "invalid", status: 400 });

  const host = normHost(str(r.body.host));
  try { normalizePublicUrl(`https://${host}`); } catch { return failure({ error: "Choose a public website.", code: "invalid", status: 400 }); }
  const now = Date.now();
  while (recent.length && now - recent[0] > 60_000) recent.shift();
  if (recent.length >= MAX_PER_MINUTE) return failure({ error: "Too many checks at once. Wait a minute and try again.", code: "throttled", status: 429 });
  recent.push(now);

  const out = await metered(currentWorkspace(), "seo-geo-techcheck", async () => {
    if (action === "inspect") {
      const [robots, llms, full] = await Promise.all([textOf(host, "robots.txt"), textOf(host, "llms.txt"), textOf(host, "llms-full.txt")]);
      const text = robots.text ?? "";
      return { robots: { text, found: robots.text !== null, status: robots.status, traps: findTraps(text), bots: statusMap(text) }, llms: { text: llms.text ?? "", found: llms.text !== null, report: validateLlmsTxt(llms.text, full.text !== null) }, fullFound: full.text !== null };
    }
    const home = `https://${host}/`;
    const get = async (ua?: string): Promise<number | null> => { try { return (await safeFetchText(home, { timeoutMs: 8000, maxBytes: 50_000, userAgent: ua })).status; } catch { return null; } };
    const baseline = await get("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36");
    const rows = await Promise.all(BOT_AGENTS.map(async (b) => { const status = await get(b.ua); return { bot: b.bot, status, verdict: verdictFor(baseline, status) }; }));
    return { baseline, rows };
  }).catch(() => null);
  if (!out) return failure({ error: "The website could not be checked.", code: "fetch", status: 422 });
  if (!out.ok) return failure({ error: out.error, code: out.code, status: out.status });
  return done(out.value);
}, ["admin", "reseller"]);
