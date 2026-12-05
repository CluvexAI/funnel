// Runs a Google search for the Outreach prospect search, and returns each organic result's META TITLE, META DESCRIPTION and link, as
// Google shows them. It goes through an official search API, never by loading google.com from the server (Google blocks that and forbids
// it). Two are supported; the first one that is set up in the server environment (.env.local) is used:
//   1. Google Programmable Search (Custom Search JSON API): GOOGLE_CSE_KEY and GOOGLE_CSE_CX. 10 results per page, up to 100; the first
//      100 searches a day are free. The engine must be set to "Search the entire web".
//   2. DataForSEO live Google results: DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD (the account the AI audit already uses). Optional
//      OUTREACH_SERP_LOCATION_CODE (default 2840 = United States; 2356 = India; 2826 = United Kingdom).
// Keys are read here only, never logged and never sent anywhere but their own provider's address. Server only.

export interface SerpItem { title: string; snippet: string; url: string }
export type SerpFetch = { ok: true; items: SerpItem[]; provider: string } | { ok: false; error: string };

export const SERP_RESULTS_PER_PAGE = 10;

import { createHash } from "node:crypto";
import { load } from "./store";
import { brightConfig, brightSerp, unwrapGoogleRedirectUrls } from "./brightdata";
import { decodoConfig, decodoSerp } from "./decodo";
import { agentKey } from "@/lib/agents/keys";
import { googleUrl } from "./serp";
import type { GoogleCountry } from "./dial-codes";
/** The Serpent key: saved on the Serpent connector (Admin > AI Agents > Shared connector library), or SERPENT_API_KEY in the environment. */
export const serpentKey = (env: NodeJS.ProcessEnv = process.env): string => agentKey("serpent", "SERPENT_API_KEY", env).key.trim();
const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10);
export const GOOGLE_SEARCH_LIMIT = (): number => Math.max(1, Number(process.env.OUTREACH_GOOGLE_SEARCHES_PER_DAY) || 30);
/** Google searches run for the Prospects form today, against the daily number. */
export function googleUsage(now = Date.now()): { used: number; limit: number } {
  const g = load().googleSearch;
  return { used: g.day === dayOf(now) ? g.n : 0, limit: GOOGLE_SEARCH_LIMIT() };
}

/** DataForSEO's Basic-auth token (login:password in Base64). It can be pasted into the API key box of the DataForSEO connector in the admin library
 *  (either the Base64 token or login:password), or set as DATAFORSEO_AUTH, or as DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD. Empty when none is set. */
export function dataForSeoAuth(env: NodeJS.ProcessEnv = process.env): string {
  const saved = agentKey("seo", "DATAFORSEO_AUTH", env).key.trim();
  if (saved) return saved.includes(":") ? Buffer.from(saved).toString("base64") : saved;
  const login = env.DATAFORSEO_LOGIN?.trim(), password = env.DATAFORSEO_PASSWORD?.trim();
  return login && password ? Buffer.from(`${login}:${password}`).toString("base64") : "";
}

type Provider = "serpent" | "decodo" | "brightdata" | "google-cse" | "dataforseo";
const LABEL: Record<Provider, string> = { serpent: "Serpent", decodo: "Decodo", brightdata: "Bright Data", "google-cse": "Google Programmable Search", dataforseo: "DataForSEO" };

/** Every provider that is set up, in the order they are tried: Serpent, Decodo, Bright Data, Google Programmable Search, DataForSEO. */
export function serpProviders(env: NodeJS.ProcessEnv = process.env): Provider[] {
  const out: Provider[] = [];
  if (serpentKey(env)) out.push("serpent");
  if (decodoConfig(env)) out.push("decodo");
  const bd = brightConfig(env);
  if (bd) out.push("brightdata"); // the Google Search scraper needs only the key; a saved SERP zone is a second route
  if (env.GOOGLE_CSE_KEY?.trim() && env.GOOGLE_CSE_CX?.trim()) out.push("google-cse");
  if (dataForSeoAuth(env)) out.push("dataforseo");
  return out;
}
export const serpProvider = (env: NodeJS.ProcessEnv = process.env): Provider | null => serpProviders(env)[0] ?? null;

export const SERP_SETUP_HINT = "Google search isn't set up on this server. Add your Serpent API key on the Serpent connector (Admin > AI Agents > Shared connector library) or SERPENT_API_KEY in .env.local, or your Decodo API key on the Decodo connector, or your Bright Data API key on the Bright Data connector (Admin > AI Agents > Shared connector library), or GOOGLE_CSE_KEY and GOOGLE_CSE_CX, or your DataForSEO credentials on the DataForSEO connector (the API key box), or DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD in .env.local.";

const clip = (v: unknown, n: number): string => (typeof v === "string" ? v : "").replace(/\s+/g, " ").trim().slice(0, n);

/** One page (counted from 0) of Google results for `q`. If the first provider fails (a refused key, an unverified account, no credit, down), the next
 *  one that is set up is tried; the answer names each provider that failed. Never throws. */
const refusedDecodo = new Map<string, number>(); // key fingerprint -> skip until (ms)
const fingerprint = (k: string) => createHash("sha256").update(k).digest("hex").slice(0, 16);

/** `country` is where Google is searched from (from the phone code or place of the search); it wins over each service's own default. */
/** Most results Serpent returns in one call; it is asked for them all at once, so one search reads up to ten Google pages. */
export const SERPENT_MAX = 100;

export async function fetchSerp(q: string, page: number, env: NodeJS.ProcessEnv = process.env, fetchImpl: typeof fetch = fetch, country: GoogleCountry | null = null, size = SERP_RESULTS_PER_PAGE): Promise<SerpFetch> {
  const providers = serpProviders(env);
  const notes: string[] = [];
  if (!providers.length) return { ok: false, error: SERP_SETUP_HINT };
  for (const provider of providers) {
    const fp = provider === "decodo" ? fingerprint(decodoConfig(env)!.key) : "";
    if (fp && (refusedDecodo.get(fp) ?? 0) > Date.now() && providers.length > 1) { notes.push("Decodo: key was refused, skipped."); continue; }
    const r = await fetchOne(provider, q, page, env, fetchImpl, country, size);
    if (r.ok) {
      for (const item of r.items) {
        if (/^https?:\/\/(www\.)?google\.[a-z.]+\/url\?/i.test(item.url)) {
          try {
            const dest = new URL(item.url).searchParams.get("q");
            if (dest && /linkedin\.com\//i.test(dest)) item.url = dest;
          } catch {}
        }
      }
      await unwrapGoogleRedirectUrls(r.items, fetchImpl);
      return r;
    }
    if (fp && /refused the API key/.test(r.error)) refusedDecodo.set(fp, Date.now() + 10 * 60_000);
    notes.push(`${LABEL[provider]}: ${r.error}`);
  }
  return { ok: false, error: notes.join(" ") };
}

async function fetchOne(provider: Provider, q: string, page: number, env: NodeJS.ProcessEnv, fetchImpl: typeof fetch, country: GoogleCountry | null, size = SERP_RESULTS_PER_PAGE): Promise<SerpFetch> {
  const p = Math.min(9, Math.max(0, Math.floor(Number(page) || 0)));
  try {
    if (provider === "serpent") {
      // apiserpent.com per-page search: pages by `num` (up to 100), so ask for everything up to the page and keep the last `size`.
      const per = Math.min(SERPENT_MAX, Math.max(1, Math.floor(size)));
      const want = (p + 1) * per;
      if (want > SERPENT_MAX) return { ok: true, provider, items: [] }; // past the 100 results Serpent gives for one search
      const u = new URL("https://apiserpent.com/api/search");
      u.searchParams.set("q", q);
      u.searchParams.set("engine", "google");
      u.searchParams.set("num", String(want));
      if (country) u.searchParams.set("country", country.gl.toLowerCase());
      const res = await fetchImpl(u, { headers: { "X-API-Key": serpentKey(env) }, signal: AbortSignal.timeout(40_000) });
      const j = (await res.json().catch(() => ({}))) as { success?: boolean; code?: string; message?: string; results?: { organic?: { title?: string; snippet?: string; url?: string }[] } };
      if (!res.ok || j.success === false) return { ok: false, error: `${clip(j.message || j.code, 140) || `HTTP ${res.status}`}.` };
      const organic = (j.results?.organic ?? []).filter((x) => x.url);
      return { ok: true, provider, items: organic.slice(p * per, (p + 1) * per).map((x) => ({ title: clip(x.title, 300), snippet: clip(x.snippet, 600), url: clip(x.url, 500) })) };
    }
    if (provider === "decodo") {
      const cfg = decodoConfig(env)!;
      const r = await decodoSerp(country ? { ...cfg, geo: country.name } : cfg, { q, page: p }, fetchImpl);
      return r.ok ? { ok: true, provider, items: r.items } : r;
    }
    if (provider === "brightdata") {
      const cfg = brightConfig(env)!;
      const r = await brightSerp(country ? { ...cfg, country: country.gl } : cfg, { q, page: p, url: googleUrl(q, p) }, fetchImpl, undefined, env);
      return r.ok ? { ok: true, provider, items: r.items } : r;
    }
    if (provider === "google-cse") {
      const u = new URL("https://www.googleapis.com/customsearch/v1");
      u.searchParams.set("key", env.GOOGLE_CSE_KEY!.trim());
      u.searchParams.set("cx", env.GOOGLE_CSE_CX!.trim());
      u.searchParams.set("q", q);
      u.searchParams.set("num", String(SERP_RESULTS_PER_PAGE));
      u.searchParams.set("start", String(p * SERP_RESULTS_PER_PAGE + 1));
      if (country) u.searchParams.set("gl", country.gl);
      const res = await fetchImpl(u, { signal: AbortSignal.timeout(20_000) });
      const j = (await res.json().catch(() => ({}))) as { items?: { title?: string; snippet?: string; link?: string }[]; error?: { message?: string; code?: number } };
      if (!res.ok) return { ok: false, error: `${clip(j.error?.message, 140) || `HTTP ${res.status}`}.` };
      return { ok: true, provider, items: (j.items ?? []).map((x) => ({ title: clip(x.title, 300), snippet: clip(x.snippet, 600), url: clip(x.link, 500) })).filter((x) => x.url) };
    }
    const auth = dataForSeoAuth(env);
    const depth = (p + 1) * SERP_RESULTS_PER_PAGE; // this API pages by depth: ask for everything up to the page, keep the last ten
    const res = await fetchImpl("https://api.dataforseo.com/v3/serp/google/organic/live/regular", {
      method: "POST",
      headers: { authorization: `Basic ${auth}`, "content-type": "application/json" },
      body: JSON.stringify([{ keyword: q, language_code: "en", location_code: country?.locationCode || Number(env.OUTREACH_SERP_LOCATION_CODE) || 2840, depth }]),
      signal: AbortSignal.timeout(40_000),
    });
    const j = (await res.json().catch(() => ({}))) as { status_message?: string; tasks?: { status_code?: number; status_message?: string; result?: { items?: { type?: string; title?: string; description?: string; url?: string }[] }[] }[] };
    const task = j.tasks?.[0];
    if (!res.ok || (task?.status_code && task.status_code >= 40000)) return { ok: false, error: `${clip(task?.status_message || j.status_message, 140) || `HTTP ${res.status}`}.` };
    const organic = (task?.result?.[0]?.items ?? []).filter((x) => x.type === "organic" && x.url);
    return { ok: true, provider, items: organic.slice(p * SERP_RESULTS_PER_PAGE, (p + 1) * SERP_RESULTS_PER_PAGE).map((x) => ({ title: clip(x.title, 300), snippet: clip(x.description, 600), url: clip(x.url, 500) })) };
  } catch {
    return { ok: false, error: "could not be reached." };
  }
}
