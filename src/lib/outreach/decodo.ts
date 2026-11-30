// Decodo (formerly Smartproxy) for Outreach: Google results through its Web Scraping API, so a plain-words or filter search can find LinkedIn profiles.
// The API key is saved in the admin connector library (Admin > AI Agents > Shared connector library > "Decodo"), where it is encrypted and never shown
// again, or set as DECODO_API_KEY in .env.local. The key goes only to Decodo's own address and is never logged or returned. Server only.
//   Web Data API key:        POST https://data.decodo.com/v1/scrape          Authorization: Bearer <key>
//   user:password (old plan): POST https://scraper-api.decodo.com/v2/scrape  Authorization: Basic base64(user:password)
//   body: { target: "google_search", query, parse: true, page_from: "<page>", page_count: 1, locale: "en" }
//   answer: results[0].content.results.results.organic[] { url, title, desc, pos }   (the list is also read one level up, defensively)

import { agentKey } from "@/lib/agents/keys";

export const DECODO_BEARER_URL = "https://data.decodo.com/v1/scrape";
export const DECODO_BASIC_URL = "https://scraper-api.decodo.com/v2/scrape";

export interface DecodoConfig { key: string; /** Two-letter Google country (geo), from DECODO_GEO; without it Decodo picks one. */ geo?: string }
type Item = { title: string; snippet: string; url: string };
export type DecodoSerp = { ok: true; items: Item[] } | { ok: false; error: string };

const clip = (v: unknown, n: number): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "").replace(/\s+/g, " ").trim().slice(0, n);

/** The saved connector key (or DECODO_API_KEY), or null when none is set. */
export function decodoConfig(env: NodeJS.ProcessEnv = process.env): DecodoConfig | null {
  const key = agentKey("decodo", "DECODO_API_KEY", env).key || env.DECODO_AUTH_TOKEN?.trim() || ""; // DECODO_AUTH_TOKEN is the name Decodo's own skill uses
  if (!key) return null;
  const geo = env.DECODO_GEO?.trim();
  return { key, geo: geo && /^[A-Za-z]{2}$|^[A-Za-z][A-Za-z .'-]{2,40}$/.test(geo) ? geo : undefined };
}

/** Organic results out of Decodo's parsed answer. */
export function decodoItems(json: unknown): Item[] {
  const rows = (json as { results?: unknown } | null)?.results;
  const out: Item[] = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    const inner = (row as { content?: { results?: { organic?: unknown; results?: { organic?: unknown } } } } | null)?.content?.results;
    const organic = inner?.results?.organic ?? inner?.organic;
    for (const x of Array.isArray(organic) ? organic : []) {
      const r = x as { url?: unknown; title?: unknown; desc?: unknown; description?: unknown };
      const url = clip(r.url, 500);
      if (url && (r.title || r.desc || r.description)) out.push({ title: clip(r.title, 300), snippet: clip(r.desc ?? r.description, 600), url });
    }
  }
  return out;
}

/** The Base64 Basic token when the key is one: "Basic <token>", "user:password", or a Base64 string that decodes to user:password (what Decodo's
 *  dashboard calls the Basic auth token). Empty for a Bearer key. */
export function decodoBasic(key: string): string {
  const k = key.trim().replace(/^basic\s+/i, "");
  if (k.includes(":")) return Buffer.from(k).toString("base64");
  if (/^[A-Za-z0-9+/=]{16,}$/.test(k) && k.length !== key.trim().length) return k; // had the "Basic " prefix
  try { return /^[\w.@+-]+:.+/.test(Buffer.from(k, "base64").toString("utf8")) ? k : ""; } catch { return ""; }
}

/** One Google results page (counted from 0) through Decodo. Never throws; the error never contains the key. */
export async function decodoSerp(cfg: DecodoConfig, req: { q: string; page: number }, fetchImpl: typeof fetch = fetch): Promise<DecodoSerp> {
  const basic = decodoBasic(cfg.key); // the dashboard's Basic token, or user:password
  const url = basic ? DECODO_BASIC_URL : DECODO_BEARER_URL;
  const authorization = basic ? `Basic ${basic}` : `Bearer ${cfg.key}`;
  try {
    const res = await fetchImpl(url, {
      method: "POST",
      headers: { authorization, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ target: "google_search", query: req.q, parse: true, page_from: String(req.page + 1), page_count: 1, google_results_language: "en", ...(cfg.geo ? { geo: cfg.geo } : {}) }),
      signal: AbortSignal.timeout(60_000),
      redirect: "error",
    });
    if (res.status === 401 || res.status === 403) return { ok: false, error: "Decodo refused the API key. Check it on the Decodo connector (Admin > AI Agents)." };
    if (res.status === 429) return { ok: false, error: "Decodo says too many requests. Try again in a minute." };
    if (!res.ok) return { ok: false, error: `Decodo answered ${res.status}.` };
    return { ok: true, items: decodoItems(await res.json().catch(() => null)) };
  } catch {
    return { ok: false, error: "Decodo could not be reached." };
  }
}
