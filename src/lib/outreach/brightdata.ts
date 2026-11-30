// Bright Data for Outreach: Google results (the SERP API) and public LinkedIn profile data (the LinkedIn profiles dataset). The API key is
// saved in the admin connector library (Admin > AI Agents > Shared connector library > "Bright Data") where it is encrypted and never shown
// again, or set as BRIGHTDATA_API_KEY in .env.local. The key goes only to api.brightdata.com and is never logged. Server only.
//   SERP:     POST https://api.brightdata.com/request  { zone: "serp_api1", url: <google results url>&brd_json=1, format: "raw" }  -> parsed JSON with an `organic`
//             list (link, title, description), through your SERP API zone (the zone name is on the connector; "serp_api1" when none is saved). If that is not JSON,
//             data_format "parsed_light" is asked for. If the zone route fails, the Google Search scraper is the fallback:
//             POST /datasets/v3/scrape?dataset_id=gd_mfz5x93lmsjjjylob  { input: [{ url: "https://www.google.com/search?q=<words>&num=10", keyword: "" }] }  (needs only the API key).
//   LinkedIn: POST https://api.brightdata.com/datasets/v3/scrape?dataset_id=...&format=json  [{ url }]  -> profile objects.
//             Dataset gd_l1viktl72bvl7bjuj0 is Bright Data's "LinkedIn people profiles"; BRIGHTDATA_LINKEDIN_DATASET overrides it.
// Field names of the LinkedIn dataset are read defensively (a missing one is left empty), because they are Bright Data's to change.

import { agentKey } from "@/lib/agents/keys";

export const BD_API = "https://api.brightdata.com";
export const BD_LINKEDIN_DATASET = "gd_l1viktl72bvl7bjuj0";

export const BD_SERP_DATASET = "gd_mfz5x93lmsjjjylob";
export const DEFAULT_ZONE = "serp_api1";

export interface BrightConfig { key: string; zone: string; dataset: string; serpDataset: string; /** Two-letter Google country (gl), from BRIGHTDATA_SERP_COUNTRY; without it the zone picks a country for each search. */ country?: string }

/** The saved connector key (or BRIGHTDATA_API_KEY) and the SERP zone, or null when no key is set. */
export function brightConfig(env: NodeJS.ProcessEnv = process.env): BrightConfig | null {
  const c = agentKey("brightdata", "BRIGHTDATA_API_KEY", env);
  if (!c.key) return null;
  return { key: c.key, zone: c.model || env.BRIGHTDATA_SERP_ZONE?.trim() || DEFAULT_ZONE, dataset: env.BRIGHTDATA_LINKEDIN_DATASET?.trim() || BD_LINKEDIN_DATASET, serpDataset: env.BRIGHTDATA_SERP_DATASET?.trim() || BD_SERP_DATASET, country: /^[a-z]{2}$/i.test(env.BRIGHTDATA_SERP_COUNTRY?.trim() ?? "") ? env.BRIGHTDATA_SERP_COUNTRY!.trim().toLowerCase() : undefined };
}

const clip = (v: unknown, n: number): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "").replace(/\s+/g, " ").trim().slice(0, n);

export interface BrightSerp { ok: true; items: { title: string; snippet: string; url: string }[] }
export type BrightFail = { ok: false; error: string };
export interface SerpRequest { q: string; page: number; url: string }

const sleepMs = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
type Item = { title: string; snippet: string; url: string };
const auth = (cfg: BrightConfig) => ({ authorization: `Bearer ${cfg.key}`, "content-type": "application/json" });
const refused = "Bright Data refused the API key. Check it on the Bright Data connector (Admin > AI Agents).";

/** Organic results out of what Bright Data returns: rows that each hold an `organic` list, or rows that are themselves one result. */
export function itemsFrom(rows: unknown): Item[] {
  const out: Item[] = [];
  const one = (x: unknown) => {
    if (!x || typeof x !== "object") return;
    const r = x as Record<string, unknown>;
    // Bright Data can leave its own session tail on a link: https://www.linkedin.com/in/name&gsessionid=... (no "?" before it). Cut it off.
    let url = clip(r.link ?? r.url, 500).replace(/^([^?#]*?)&gsessionid=.*$/i, "$1");
    // Google sometimes hides a profile link behind its own redirect (google.com/goto?url=<opaque>). Its shown address, "https://in.linkedin.com › name-123",
    // still names the profile, so the link is rebuilt from that. When it only shows "...", the link cannot be known and the row stays as it is.
    if (/^https?:\/\/(www\.)?google\.[a-z.]+\/goto\?/i.test(url)) {
      const shown = /^https?:\/\/([a-z.]*linkedin\.com)\s*[›>]\s*([A-Za-z0-9%_-]{3,})\s*$/i.exec(clip(r.display_link, 200));
      if (shown) url = `https://${shown[1]}/in/${shown[2]}`;
    }
    if (url && (r.title || r.description || r.snippet)) out.push({ title: clip(r.title, 300), snippet: clip(r.description ?? r.snippet, 600), url });
  };
  const walk = (r: unknown) => {
    if (!r || typeof r !== "object") return;
    const o = r as Record<string, unknown>;
    const lists = [o.organic, o.organic_results, o.results].filter(Array.isArray) as unknown[][];
    if (lists.length) for (const l of lists) l.forEach(one); else one(o);
  };
  (Array.isArray(rows) ? rows : [rows]).forEach(walk);
  return out;
}

/** Resolves any Google redirect links (e.g. google.com/goto?url=...) in parallel by fetching the location header or target HTML. */
export async function unwrapGoogleRedirectUrls(items: Item[], fetchImpl: typeof fetch = fetch): Promise<void> {
  const gotoItems = items.filter((x) => /^https?:\/\/(www\.)?google\.[a-z.]+\/goto\?/i.test(x.url));
  if (!gotoItems.length) return;
  await Promise.all(
    gotoItems.map(async (item) => {
      const cleanUrl = item.url.replace(/&gsessionid=.*$/i, "");
      try {
        const res = await fetchImpl(cleanUrl, {
          method: "GET",
          redirect: "manual",
          signal: AbortSignal.timeout(8000),
        });
        const loc = res.headers.get("location");
        if (loc) {
          item.url = loc;
          return;
        }
        const text = await res.text().catch(() => "");
        const hrefMatch = /href=["'](https?:\/\/[^"']*linkedin\.com\/[^"']+)["']/i.exec(text);
        if (hrefMatch?.[1]) {
          item.url = hrefMatch[1];
        }
      } catch {
        // Leave url as is on network error
      }
    })
  );
}

/** One Google results page through Bright Data's Google Search scraper. A long collection (about 4 minutes) is polled for up to about 3 minutes after the first 90 seconds. */
async function viaDataset(cfg: BrightConfig, req: SerpRequest, fetchImpl: typeof fetch, sleep: (ms: number) => Promise<void>, env: NodeJS.ProcessEnv): Promise<BrightSerp | BrightFail> {
  // The search address itself, https://www.google.com/search?q=<words>&num=10 (with &start= for later pages), is the input: no keyword, and never just https://www.google.com/.
  const input = [{ url: cfg.country ? `${req.url}&gl=${cfg.country}&hl=en` : req.url, keyword: "", language: "", uule: "", brd_mobile: "", tbs: "", tbm: "", nfpr: "", index: "" }];
  const res = await fetchImpl(`${BD_API}/datasets/v3/scrape?dataset_id=${encodeURIComponent(cfg.serpDataset)}&notify=false&include_errors=true`, {
    method: "POST", headers: auth(cfg), body: JSON.stringify({ input, limit_per_input: null }), signal: AbortSignal.timeout(90_000),
  });
  if (res.status === 401 || res.status === 403) return { ok: false, error: refused };
  if (res.status === 202) {
    const snap = ((await res.json().catch(() => ({}))) as { snapshot_id?: string }).snapshot_id;
    if (!snap) return { ok: false, error: "Bright Data is still collecting this search. Try again in a minute." };
    for (let i = 0; i < 60; i++) { // a collection takes about 4 minutes in all, so wait up to about 3 more minutes after the first 90 seconds
      await sleep(3000);
      const p = await fetchImpl(`${BD_API}/datasets/v3/progress/${encodeURIComponent(snap)}`, { headers: auth(cfg), signal: AbortSignal.timeout(20_000) });
      const status = ((await p.json().catch(() => ({}))) as { status?: string }).status;
      if (status === "failed") return { ok: false, error: "Bright Data could not collect this search." };
      if (status === "ready") {
        const d = await fetchImpl(`${BD_API}/datasets/v3/snapshot/${encodeURIComponent(snap)}?format=json`, { headers: auth(cfg), signal: AbortSignal.timeout(30_000) });
        if (!d.ok) return { ok: false, error: `Bright Data answered ${d.status}.` };
        const items = itemsFrom(await d.json().catch(() => []));
        await unwrapGoogleRedirectUrls(items, fetchImpl);
        return { ok: true, items };
      }
    }
    return { ok: false, error: "Bright Data is still collecting this search. Try again in a minute." };
  }
  if (!res.ok) return { ok: false, error: `Bright Data answered ${res.status}.` };
  const items = itemsFrom(await res.json().catch(() => []));
  await unwrapGoogleRedirectUrls(items, fetchImpl);
  return { ok: true, items };
}

/** One Google results page through a SERP API zone, as Bright Data's parsed JSON. Asked two ways: brd_json=1 in the address, then data_format "parsed_light".
 *  (The HTML page is no use: Google's result links in it are opaque redirects, not the profile addresses.) */
/** Bright Data refuses an immediate repeat of a search that just failed: "...cannot be attempted at this time. Please try again later, after a minimum of 15 seconds." Returns the seconds to wait, or 0. */
export function retryAfterSeconds(text: string): number {
  if (!/recently failed|cannot be attempted at this time/i.test(text)) return 0;
  const n = Number(/minimum of (\d+)\s*seconds/i.exec(text)?.[1]);
  return Math.min(30, Math.max(5, Number.isFinite(n) && n > 0 ? n + 1 : 16));
}

async function viaZone(cfg: BrightConfig, req: SerpRequest, fetchImpl: typeof fetch, sleep: (ms: number) => Promise<void> = sleepMs): Promise<BrightSerp | BrightFail> {
  const url = cfg.country ? `${req.url}&gl=${cfg.country}&hl=en` : req.url; // the country Google answers for (the zone otherwise picks one)
  const modes: Record<string, string>[] = [
    { zone: cfg.zone, url: `${url}${url.includes("?") ? "&" : "?"}brd_json=1`, format: "raw" },
    { zone: cfg.zone, url, format: "raw", data_format: "parsed_light" },
  ];
  let seenJson = false, last = "";
  for (const body of modes) {
    const send = async () => { const r = await fetchImpl(`${BD_API}/request`, { method: "POST", headers: auth(cfg), body: JSON.stringify(body), signal: AbortSignal.timeout(60_000) }); return { res: r, text: await r.text() }; };
    let { res, text } = await send();
    const wait = retryAfterSeconds(text);
    if (wait) { await sleep(wait * 1000); ({ res, text } = await send()); } // asked to wait: wait once, then ask again, instead of giving up
    if (res.status === 401 || res.status === 403) return { ok: false, error: "Bright Data refused the API key or the zone. Check the key and the SERP zone name on its connector." };
    if (!res.ok) return { ok: false, error: `Bright Data answered ${res.status}${clip(text, 160) ? `: ${clip(text, 160)}` : ""}.` };
    let json: unknown;
    try { json = JSON.parse(text); } catch { last = clip(text, 160); continue; }
    seenJson = true;
    const items = itemsFrom(json);
    if (items.length) {
      await unwrapGoogleRedirectUrls(items, fetchImpl);
      return { ok: true, items };
    }
  }
  return seenJson ? { ok: true, items: [] } : { ok: false, error: `Bright Data's answer could not be read${last ? `: ${last}` : ""}. Check that the zone is a SERP API zone.` };
}

/** One Google results page. Your SERP API zone first (the /request command); if that fails, Bright Data's Google Search scraper, which needs only the key. Never throws. */
export async function brightSerp(cfg: BrightConfig, req: SerpRequest, fetchImpl: typeof fetch = fetch, sleep: (ms: number) => Promise<void> = sleepMs, env: NodeJS.ProcessEnv = process.env): Promise<BrightSerp | BrightFail> {
  let zoneError = "";
  if (cfg.zone) {
    try {
      const z = await viaZone(cfg, req, fetchImpl, sleep);
      if (z.ok && z.items.length) return z;
      zoneError = z.ok ? "" : z.error; // an answer with no results is not a failure
    } catch { zoneError = "The SERP zone could not be reached."; }
  }
  let second: BrightSerp | BrightFail;
  try { second = await viaDataset(cfg, req, fetchImpl, sleep, env); } catch { second = { ok: false, error: "Bright Data could not be reached." }; }
  if (second.ok) return second.items.length || !zoneError ? second : { ok: false, error: zoneError }; // nothing from the scraper either: say why the zone failed
  if (!zoneError) return second;
  if (second.error === refused) return { ok: false, error: zoneError.includes("refused") ? zoneError : refused };
  return { ok: false, error: `${zoneError} ${second.error}` };
}

export interface ProfileFacts { url: string; name: string; headline: string; title: string; company: string; location: string; skills: string[] }

/** One object of Bright Data's LinkedIn profile dataset as the facts Outreach keeps. */
export function parseProfile(row: unknown): ProfileFacts | null {
  if (!row || typeof row !== "object") return null;
  const r = row as Record<string, unknown>;
  const url = clip(r.url ?? r.input_url ?? r.profile_url, 300);
  if (!url || r.error) return null;
  const company = clip(r.current_company_name ?? (r.current_company as Record<string, unknown> | undefined)?.name, 100);
  const title = clip(r.position ?? r.title ?? r.headline, 100);
  const place = clip(r.location, 100) || [clip(r.city, 60), clip(r.country_code, 20)].filter(Boolean).join(", ");
  const skills = (Array.isArray(r.skills) ? r.skills : []).map((s) => clip(typeof s === "string" ? s : (s as { name?: unknown } | null)?.name, 40)).filter(Boolean).slice(0, 12);
  return { url, name: clip(r.name ?? [r.first_name, r.last_name].filter(Boolean).join(" "), 100), headline: clip(r.headline ?? r.position, 160), title, company, location: place, skills };
}

/** Public data for up to 5 profile links, collected by Bright Data. If it has not finished in time it says so; nothing is charged by this code. */
export async function brightProfiles(cfg: BrightConfig, urls: string[], fetchImpl: typeof fetch = fetch): Promise<{ ok: true; profiles: ProfileFacts[] } | BrightFail> {
  const list = urls.filter((u) => /^https:\/\/www\.linkedin\.com\/in\/[^/?#]+/.test(u)).slice(0, 5);
  if (!list.length) return { ok: false, error: "No LinkedIn profile links to look up." };
  try {
    const res = await fetchImpl(`${BD_API}/datasets/v3/scrape?dataset_id=${encodeURIComponent(cfg.dataset)}&format=json&include_errors=true`, {
      method: "POST",
      headers: { authorization: `Bearer ${cfg.key}`, "content-type": "application/json" },
      body: JSON.stringify(list.map((url) => ({ url }))),
      signal: AbortSignal.timeout(90_000),
    });
    if (res.status === 401 || res.status === 403) return { ok: false, error: "Bright Data refused the API key. Check it on the Bright Data connector (Admin > AI Agents)." };
    if (res.status === 202) return { ok: false, error: "Bright Data is still collecting these profiles. Try again in a minute." };
    const j = (await res.json().catch(() => null)) as unknown;
    if (!res.ok) return { ok: false, error: `Bright Data answered ${res.status}.` };
    const rows = Array.isArray(j) ? j : j && typeof j === "object" && Array.isArray((j as { data?: unknown }).data) ? (j as { data: unknown[] }).data : [];
    return { ok: true, profiles: rows.map(parseProfile).filter((x): x is ProfileFacts => !!x) };
  } catch {
    return { ok: false, error: "Bright Data could not be reached." };
  }
}
