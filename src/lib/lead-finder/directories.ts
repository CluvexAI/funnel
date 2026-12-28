// Lead Finder, third source: business directories (TradeIndia, Sulekha, Y Combinator) read by the
// directory reader (directory-scraper/), a small local Python service built on Scrapling. It is optional: set DIRECTORY_ENGINE_URL
// (e.g. http://127.0.0.1:8090) and start it with `npm run directories:start`. The reader follows each site's robots.txt, waits between pages and stops when a site
// says no, so a directory can come back empty: each directory's outcome is returned next to the businesses. Same create + poll shape as engine.ts. Server side only.

import { mapBusiness, type FoundBusiness } from "./search";

export interface DirectoryConfig { url: string; apiKey: string }

export function directoryConfig(env: NodeJS.ProcessEnv = process.env): DirectoryConfig | null {
  // In local development the reader's default address is used when nothing is set, so `npm run directories:start` is enough. Production needs the setting.
  const fallback = env.NODE_ENV === "development" ? "http://127.0.0.1:8090" : "";
  const url = ((env.DIRECTORY_ENGINE_URL ?? "").trim() || fallback).replace(/\/+$/, "");
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  } catch { return null; }
  return { url, apiKey: (env.DIRECTORY_ENGINE_API_KEY ?? env.SCRAPER_API_KEY ?? "").trim() };
}

/** The directories the reader knows (the same ids as directory-scraper/dirscrape/sources.py). */
export const DIRECTORY_SOURCES = [
  { id: "tradeindia", label: "TradeIndia", region: "India" },
  { id: "sulekha", label: "Sulekha", region: "India" },
  { id: "ycombinator", label: "Y Combinator", region: "Startups, worldwide" },
] as const;
export type DirectoryId = (typeof DIRECTORY_SOURCES)[number]["id"];
/** Businesses read from a pasted link are labelled with this (it is not one of the directories a person can tick). */
export const LINK_SOURCE = { id: "link", label: "Your link" } as const;
const IDS = new Set<string>([...DIRECTORY_SOURCES.map((s) => s.id), LINK_SOURCE.id]);
export const MAX_LINKS = 5;

/** Pasted links, one per line or separated by commas or spaces. A bare "www.site.com" gets https://. Only http(s), no passwords in the link, no #fragment, once each, at most five. */
export function cleanLinks(v: unknown): string[] {
  const raw = typeof v === "string" ? v.split(/[\s,]+/) : Array.isArray(v) ? v : [];
  const out: string[] = [];
  for (const x of raw) {
    if (typeof x !== "string") continue;
    const t = x.trim().slice(0, 2000);
    if (!t) continue;
    let u: URL;
    try { u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`); } catch { continue; }
    if (!/^https?:$/.test(u.protocol) || u.username || u.password || !u.hostname.includes(".")) continue;
    u.hash = "";
    const link = u.toString();
    if (!out.includes(link)) out.push(link);
    if (out.length >= MAX_LINKS) break;
  }
  return out;
}
export const cleanSources = (v: unknown): DirectoryId[] => [...new Set((Array.isArray(v) ? v : []).filter((x): x is DirectoryId => typeof x === "string" && IDS.has(x)))];

export const DIRECTORY_COUNTS = [5, 10, 15, 20, 25, 30] as const;

export type SourceStatus = "pending" | "ok" | "empty" | "robots" | "blocked" | "unreachable" | "missing" | "no_url" | "budget";
export interface SourceReport { id: string; label: string; status: SourceStatus; pages: number; found: number; message: string }
export interface DirectoryJob { id: string; status: "pending" | "working" | "ok" | "failed"; percent: number; places: number; error: string; sources: SourceReport[] }

/** The job name carries the owning workspace, so a job id alone never reads another reseller's results. */
export const dirJobName = (workspace: string | null, count = 20) => `cluvex-dir:${workspace ?? "admin"}:${count}`;
const jobCount = (name: string | undefined, workspace: string | null): number | null => {
  const prefix = `cluvex-dir:${workspace ?? "admin"}:`;
  if (!name || !name.startsWith(prefix)) return null;
  const n = Number(name.slice(prefix.length));
  return Number.isInteger(n) && n > 0 ? n : null;
};

async function call(cfg: DirectoryConfig, path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(cfg.url + path, {
    ...init,
    headers: { ...(init.body ? { "content-type": "application/json" } : {}), ...(cfg.apiKey ? { "x-api-key": cfg.apiKey } : {}) },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
}

/** Is the reader there? (Short wait: this is asked every time the form opens.) */
export async function readerUp(cfg: DirectoryConfig): Promise<boolean> {
  const res = await call(cfg, "/health").catch(() => null);
  return !!res?.ok;
}

export async function startDirectoryJob(cfg: DirectoryConfig, input: { query: string; location: string; sources: unknown; workspace: string | null; count?: number; followWebsites?: boolean }): Promise<{ id: string } | { error: string }> {
  const query = input.query.trim().slice(0, 80);
  const location = input.location.trim().slice(0, 120);
  const sources = cleanSources(input.sources);
  if (query.length < 2) return { error: "Enter what kind of business." };
  if (!sources.length) return { error: "Choose at least one directory." };
  const count = DIRECTORY_COUNTS.includes(input.count as never) ? (input.count as number) : 20;
  const res = await call(cfg, "/api/v1/jobs", { method: "POST", body: JSON.stringify({ name: dirJobName(input.workspace, count), query, location, sources, count, follow_websites: input.followWebsites !== false }) });
  const body = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
  if (!res.ok || !body.id) return { error: `The directory reader rejected the search (${body.error ?? `HTTP ${res.status}`}).` };
  return { id: body.id };
}

/** Read the businesses on pasted links: a business's own website, or a directory page (with `followLinks`, the business pages it lists). The reader fetches only public addresses. */
export async function startLinkJob(cfg: DirectoryConfig, input: { urls: unknown; workspace: string | null; count?: number; followWebsites?: boolean; followLinks?: boolean }): Promise<{ id: string } | { error: string }> {
  const urls = cleanLinks(input.urls);
  if (!urls.length) return { error: "Paste a link that starts with http:// or https://." };
  const count = DIRECTORY_COUNTS.includes(input.count as never) ? (input.count as number) : 20;
  const res = await call(cfg, "/api/v1/jobs", { method: "POST", body: JSON.stringify({ name: dirJobName(input.workspace, count), urls, count, follow_websites: input.followWebsites !== false, follow_links: input.followLinks !== false }) });
  const body = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
  if (!res.ok || !body.id) return { error: `The directory reader rejected the search (${body.error ?? `HTTP ${res.status}`}).` };
  return { id: body.id };
}

interface RawJob { id: string; name?: string; status: string; percent?: number; error?: string; places?: number; sources?: Partial<SourceReport>[]; results?: Record<string, unknown>[] }

const STATUSES = new Set<string>(["pending", "ok", "empty", "robots", "blocked", "unreachable", "missing", "no_url", "budget"]);
const str = (v: unknown, n = 300): string => (typeof v === "string" ? v.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n) : "");

/** Status, each directory's outcome and the businesses so far. `null` when the job is not this workspace's (or does not exist): callers answer 404 either way. */
export async function readDirectoryJob(cfg: DirectoryConfig, id: string, workspace: string | null): Promise<{ job: DirectoryJob; businesses: FoundBusiness[] } | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const res = await call(cfg, `/api/v1/jobs/${id}`);
  if (!res.ok) return null;
  const raw = (await res.json().catch(() => null)) as RawJob | null;
  const count = raw ? jobCount(raw.name, workspace) : null;
  if (!raw || count === null) return null;
  const status = (["pending", "working", "ok", "failed"].includes(raw.status) ? raw.status : "working") as DirectoryJob["status"];
  const sources: SourceReport[] = (Array.isArray(raw.sources) ? raw.sources : []).slice(0, 12).map((s) => ({
    id: str(s.id, 30), label: str(s.label, 60), status: (STATUSES.has(String(s.status)) ? s.status : "pending") as SourceStatus,
    pages: Number(s.pages) || 0, found: Number(s.found) || 0, message: str(s.message, 240),
  }));
  const job: DirectoryJob = { id, status, percent: status === "ok" ? 100 : Math.min(99, Math.max(0, Math.round(raw.percent ?? 0))), places: Number(raw.places) || 0, error: str(raw.error, 240), sources };
  return { job, businesses: mapDirectoryRows(raw.results ?? []).slice(0, count) };
}

const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
/** Only http(s) links are kept: these are shown as clickable links, so anything else is dropped. */
const httpUrl = (v: unknown): string | undefined => { const t = str(v, 500); return /^https?:\/\//i.test(t) ? t : undefined; };

/** Reader rows → the same scored shape the other sources return. Directory ids are not Google place ids, so AI Audit searches Maps by name and city instead. */
export function mapDirectoryRows(rows: Record<string, unknown>[]): FoundBusiness[] {
  const seen = new Set<string>();
  const out: FoundBusiness[] = [];
  for (const r of Array.isArray(rows) ? rows : []) {
    const name = str(r.name, 120);
    const sid = str(r.source, 30);
    if (!name || !IDS.has(sid)) continue;
    const listing = httpUrl(r.source_url);
    const id = `dir:${sid}:${listing ?? `${name}|${str(r.phone, 30)}`}`.slice(0, 300);
    if (seen.has(id)) continue;
    const b = mapBusiness({
      id, displayName: { text: name }, primaryTypeDisplayName: { text: str(r.category, 80) || undefined }, formattedAddress: str(r.address, 300) || undefined,
      nationalPhoneNumber: str(r.phone, 30) || undefined, websiteUri: httpUrl(r.website), rating: num(r.rating), userRatingCount: num(r.reviews),
    });
    if (!b) continue;
    seen.add(id);
    const email = str(r.email, 120);
    const whatsapp = str(r.whatsapp, 30);
    const city = str(r.city, 80), state = str(r.state, 80), street = str(r.street, 200), pin = str(r.pin_code, 20);
    out.push({
      ...b,
      ...(/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? { email } : {}),
      ...(/^\+?\d{7,15}$/.test(whatsapp) ? { whatsapp } : {}),
      ...(street ? { street } : {}), ...(city ? { city } : {}), ...(state ? { state } : {}), ...(pin ? { pinCode: pin } : {}),
      ...(listing ? { listingUrl: listing } : {}),
      source: { id: sid, label: str(r.source_label, 60) || sid },
    });
  }
  return out.sort((a, b) => b.score - a.score);
}
