// Lead Finder, second source: the Google Maps Scraper Kit's engine (google-maps-scraper-kit/), a local HTTP service that
// drives headless Chrome. No Google API key, and it can also read each business's email from its own website.
// It is optional: set GMAPS_ENGINE_URL (e.g. http://127.0.0.1:8080) and start it with `npm run engine:start`.
// Jobs take a minute or more, so this is create + poll, not one request. Server-side only.

import { mapBusiness, type FoundBusiness } from "./search";
import { distanceKm, parseRadiusId, radiusId, searchPoints, validPoint, type GeoPoint, type RadiusKm } from "./radius";

export interface EngineConfig { url: string; apiKey: string }

export function engineConfig(env: NodeJS.ProcessEnv = process.env): EngineConfig | null {
  const url = (env.GMAPS_ENGINE_URL ?? "").trim().replace(/\/+$/, "");
  if (!url) return null;
  try {
    const u = new URL(url);
    // The engine has no business being reachable from the internet; it also refuses foreign Host headers. Local or private only.
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  } catch { return null; }
  return { url, apiKey: (env.GMAPS_ENGINE_API_KEY ?? env.SCRAPER_API_KEY ?? "").trim() };
}

export interface EngineJob {
  id: string;
  status: "pending" | "working" | "ok" | "failed";
  /** 0–100 */
  percent: number;
  places: number;
  error: string;
}

/** The job name carries the owning workspace, so a job id alone never reads another reseller's results. */
export const jobName = (workspace: string | null, count = 20) => `cluvex:${workspace ?? "admin"}:${count}`;
const jobCount = (name: string | undefined, workspace: string | null): number | null => {
  const prefix = `cluvex:${workspace ?? "admin"}:`;
  if (!name || !name.startsWith(prefix)) return null;
  const n = Number(name.slice(prefix.length));
  return Number.isInteger(n) && n > 0 ? n : null;
};

export const LEAD_COUNTS = [5, 10, 15, 20, 25, 30] as const;

async function call(cfg: EngineConfig, path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(cfg.url + path, {
    ...init,
    headers: { ...(init.body ? { "content-type": "application/json" } : {}), ...(cfg.apiKey ? { "x-api-key": cfg.apiKey } : {}) },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
}

/** One call to the engine (its key and a 15 second limit). Large searches use it for their own job requests. */
export const engineCall = call;

/** Coordinates for the typed place from the engine's own city list; null when it is not a known city (the keyword still names the place). */
export async function locate(cfg: EngineConfig, location: string): Promise<{ lat: string; lon: string } | null> {
  for (const q of [location, location.split(",")[0]]) {
    if (!q.trim()) continue;
    const res = await call(cfg, `/api/v1/cities?q=${encodeURIComponent(q.trim())}`).catch(() => null);
    if (!res?.ok) continue;
    const list = (await res.json().catch(() => [])) as { lat?: string; lon?: string }[];
    if (Array.isArray(list) && list[0]?.lat && list[0]?.lon) return { lat: String(list[0].lat), lon: String(list[0].lon) };
  }
  return null;
}

/** `location` is "City, State, Country"; or `pin` (a point on the map) with no location. `count` is how many leads to return. */
export async function startJob(cfg: EngineConfig, input: { query: string; location?: string; pin?: { lat: number; lon: number } | null; workspace: string | null; count?: number; /** skip the website pass (emails, WhatsApp, socials): much faster */ light?: boolean; /** map zoom for a pin search (a radius search uses a wider view) */ zoom?: number; /** pages of ~20 places; defaults to what `count` needs */ depth?: number }): Promise<{ id: string } | { error: string }> {
  const query = input.query.trim().slice(0, 80);
  const location = (input.location ?? "").trim().slice(0, 120);
  const pin = input.pin && Math.abs(input.pin.lat) <= 90 && Math.abs(input.pin.lon) <= 180 ? input.pin : null;
  if (!query || (!location && !pin)) return { error: pin === null && !location ? "Enter what kind of business and where." : "Enter what kind of business." };
  const count = LEAD_COUNTS.includes(input.count as never) ? (input.count as number) : 20;
  const at = pin ? { lat: String(pin.lat), lon: String(pin.lon) } : await locate(cfg, location);
  const res = await call(cfg, "/api/v1/jobs", {
    method: "POST",
    body: JSON.stringify({
      name: jobName(input.workspace, count),
      keywords: [pin ? query : `${query} in ${location}`],
      lang: "en",
      ...(at ?? {}),
      ...(input.zoom && Number.isInteger(input.zoom) && input.zoom >= 1 && input.zoom <= 21 ? { zoom: input.zoom } : {}),
      depth: input.depth ?? Math.ceil(count / 20), // ~20 places per batch; extra rows are cut off on read
      max_time: 300,
      email: !input.light,
      whatsapp: !input.light,
      socials: !input.light,
    }),
  });
  const body = (await res.json().catch(() => ({}))) as { ID?: string; id?: string; error?: string; message?: string };
  const id = body.ID ?? body.id;
  if (!res.ok || !id) return { error: `The scraper engine rejected the search (${body.error ?? body.message ?? `HTTP ${res.status}`}).` };
  return { id };
}

interface RawJob { ID: string; Name?: string; Status: string; Error?: string; Progress?: { percent?: number; places?: number } }

/** Status and rows so far. `null` when the job is not this workspace's (or does not exist) — callers answer 404 either way. */
export async function readJob(cfg: EngineConfig, id: string, workspace: string | null): Promise<{ job: EngineJob; businesses: FoundBusiness[]; count: number } | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const res = await call(cfg, `/api/v1/jobs/${id}`);
  if (!res.ok) return null;
  const raw = (await res.json().catch(() => null)) as RawJob | null;
  const count = raw ? jobCount(raw.Name, workspace) : null;
  if (!raw || count === null) return null;
  const status = (["pending", "working", "ok", "failed"].includes(raw.Status) ? raw.Status : "working") as EngineJob["status"];
  const job: EngineJob = { id, status, percent: status === "ok" ? 100 : Math.round(raw.Progress?.percent ?? 0), places: raw.Progress?.places ?? 0, error: raw.Error ?? "" };

  let businesses: FoundBusiness[] = [];
  if (job.places > 0 || status === "ok") {
    const dl = await call(cfg, `/api/v1/jobs/${id}/download?format=json`);
    if (dl.ok) businesses = mapRows((await dl.json().catch(() => [])) as Record<string, string>[]).slice(0, count);
  }
  return { job, businesses, count };
}

const num = (v: string | undefined): number | undefined => { const n = Number(v); return v && Number.isFinite(n) ? n : undefined; };
const text = (v: string | undefined): string | undefined => (v && v.trim() ? v.trim() : undefined);

/** Only http(s) links are kept: these are shown as clickable links, so anything else is dropped. */
function httpUrl(v: string | undefined): string | undefined {
  const t = text(v);
  return t && /^https?:\/\//i.test(t) ? t : undefined;
}

/** complete_address is JSON text: {"street": …, "city": …, "postal_code": …, "state": …}. */
function parseAddress(v: string | undefined): { street?: string; city?: string; state?: string; pinCode?: string } {
  try {
    const o = JSON.parse(v || "{}") as Record<string, unknown>;
    const s = (k: string) => (typeof o[k] === "string" && (o[k] as string).trim() ? (o[k] as string).trim() : undefined);
    return { street: s("street"), city: s("city"), state: s("state"), pinCode: s("postal_code") };
  } catch { return {}; }
}

/** Engine rows → the same scored shape the Google Places source returns, so the page treats both alike. */
export function mapRows(rows: Record<string, string>[]): FoundBusiness[] {
  const seen = new Set<string>();
  const out: FoundBusiness[] = [];
  for (const r of Array.isArray(rows) ? rows : []) {
    const id = text(r.place_id) ?? text(r.data_id) ?? text(r.link);
    if (!id || seen.has(id)) continue;
    const b = mapBusiness({
      id,
      displayName: { text: text(r.title) },
      primaryTypeDisplayName: { text: text(r.category) },
      formattedAddress: text(r.address),
      nationalPhoneNumber: text(r.phone),
      websiteUri: text(r.website),
      rating: num(r.review_rating),
      userRatingCount: num(r.review_count),
      googleMapsUri: text(r.link),
    });
    if (!b) continue;
    seen.add(id);
    // "a@x.in,b@x.in": keep the first address; ignore anything that does not look like one.
    const email = (r.emails ?? "").split(/[,;\s]+/).find((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
    const parts = parseAddress(r.complete_address);
    const socials: NonNullable<FoundBusiness["socials"]> = {};
    for (const k of ["instagram", "facebook", "linkedin", "tiktok", "youtube", "x"] as const) {
      const u = httpUrl(r[k]);
      if (u) socials[k] = u;
    }
    const lat = num(r.latitude), lon = num(r.longitude);
    const whatsapp = text(r.whatsapp);
    const thumbnail = httpUrl(r.thumbnail);
    out.push({
      ...b,
      ...(email ? { email } : {}),
      ...(lat !== undefined && lon !== undefined && (lat !== 0 || lon !== 0) ? { lat, lon } : {}),
      ...(whatsapp ? { whatsapp } : {}),
      ...(thumbnail ? { thumbnail } : {}),
      ...(parts.street ? { street: parts.street } : {}),
      ...(parts.city ? { city: parts.city } : {}),
      ...(parts.state ? { state: parts.state } : {}),
      ...(parts.pinCode ? { pinCode: parts.pinCode } : {}),
      ...(Object.keys(socials).length ? { socials } : {}),
    });
  }
  return out.sort((a, b) => b.score - a.score);
}

export interface CityHit { city: string; state: string; country: string }

/** Cities that start with `q`, biggest first, from the engine's built-in list ("Pune, Maharashtra, IN" → city, state, country name). */
export async function searchCities(cfg: EngineConfig, q: string): Promise<CityHit[]> {
  const term = q.trim().slice(0, 60);
  if (term.length < 2) return [];
  const res = await call(cfg, `/api/v1/cities?q=${encodeURIComponent(term)}`);
  if (!res.ok) return [];
  const list = (await res.json().catch(() => [])) as { label?: string; country?: string }[];
  let names: Intl.DisplayNames | null = null;
  try { names = new Intl.DisplayNames(["en"], { type: "region" }); } catch { /* keep the code */ }
  const seen = new Set<string>();
  const out: CityHit[] = [];
  for (const row of Array.isArray(list) ? list : []) {
    const parts = String(row.label ?? "").split(",").map((x) => x.trim());
    const cc = (row.country ?? parts[parts.length - 1] ?? "").toUpperCase();
    const city = parts[0];
    if (!city) continue;
    const state = parts.length > 2 ? parts[1] : "";
    let country = cc;
    try { country = names?.of(cc) ?? cc; } catch { /* keep the code */ }
    const key = `${city}|${state}|${cc}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ city, state, country });
  }
  return out.slice(0, 8);
}

// ─── Raw jobs: several keywords at once, rows kept as the engine wrote them (used by AI Audit for rankings and the Google profile) ───

export type RawRow = Record<string, string>;

export interface RawJobInput {
  keywords: string[];
  /** A place name ("Pune") the engine knows, to centre the map on. */
  near?: string;
  workspace: string | null;
  /** Result batches per keyword, about 20 places each. */
  depth?: number;
  /** Up to 5 recent reviews and the star histogram for each place. */
  reviewsMax?: number;
  /** Visit each place's website for social links. */
  socials?: boolean;
}

export async function startRawJob(cfg: EngineConfig, input: RawJobInput): Promise<{ id: string } | { error: string }> {
  const keywords = input.keywords.map((k) => k.trim().slice(0, 120)).filter(Boolean).slice(0, 6);
  if (keywords.length === 0) return { error: "Nothing to search for." };
  const at = input.near ? await locate(cfg, input.near) : null;
  const res = await call(cfg, "/api/v1/jobs", {
    method: "POST",
    body: JSON.stringify({
      name: jobName(input.workspace, 20),
      keywords,
      lang: "en",
      ...(at ?? {}),
      depth: Math.max(1, Math.min(3, input.depth ?? 1)),
      max_time: 280,
      email: false,
      whatsapp: false,
      socials: !!input.socials,
      reviews_max: Math.max(0, Math.min(5, input.reviewsMax ?? 0)),
    }),
  });
  const body = (await res.json().catch(() => ({}))) as { ID?: string; id?: string; error?: string; message?: string };
  const id = body.ID ?? body.id;
  if (!res.ok || !id) return { error: `The scraper engine rejected the search (${body.error ?? body.message ?? `HTTP ${res.status}`}).` };
  return { id };
}

/** Waits for a raw job to finish (or `timeoutMs` to pass) and returns its rows; null if it failed, timed out or is not this workspace's. */
export async function awaitRawRows(cfg: EngineConfig, id: string, workspace: string | null, timeoutMs = 120_000): Promise<RawRow[] | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2500));
    const res = await call(cfg, `/api/v1/jobs/${id}`).catch(() => null);
    if (!res?.ok) return null;
    const raw = (await res.json().catch(() => null)) as RawJob | null;
    if (!raw || jobCount(raw.Name, workspace) === null || raw.Status === "failed") return null;
    if (raw.Status === "ok") {
      const dl = await call(cfg, `/api/v1/jobs/${id}/download?format=json`).catch(() => null);
      const rows = dl?.ok ? ((await dl.json().catch(() => [])) as RawRow[]) : [];
      return Array.isArray(rows) ? rows : [];
    }
  }
  return null;
}

/**
 * Radius search: the same search at a few points inside the circle (see radius.ts), one engine job each. `id` is one string the page polls.
 * A point whose job cannot start is skipped; the search fails only when none can.
 */
export async function startRadiusJob(cfg: EngineConfig, input: { query: string; center: GeoPoint; radiusKm: RadiusKm; workspace: string | null; count?: number; light?: boolean }): Promise<{ id: string } | { error: string }> {
  if (!validPoint(input.center)) return { error: "Enter what kind of business." };
  const count = LEAD_COUNTS.includes(input.count as never) ? (input.count as number) : 20;
  const jobs: string[] = [];
  let lastError = "";
  for (const p of searchPoints(input.center, input.radiusKm, count)) {
    const job = await startJob(cfg, { query: input.query, pin: { lat: p.lat, lon: p.lon }, zoom: p.zoom, depth: 1, workspace: input.workspace, count, light: input.light });
    if ("error" in job) lastError = job.error;
    else jobs.push(job.id);
  }
  if (!jobs.length) return { error: lastError || "The scraper engine rejected the search." };
  return { id: radiusId({ radiusKm: input.radiusKm, center: { lat: Number(input.center.lat.toFixed(5)), lon: Number(input.center.lon.toFixed(5)) }, jobs }) };
}

/** Status and the businesses inside the circle so far, over all the points' jobs. `null` unless every job is this workspace's. */
export async function readRadiusJob(cfg: EngineConfig, id: string, workspace: string | null): Promise<{ job: EngineJob; businesses: FoundBusiness[] } | null> {
  const parsed = parseRadiusId(id);
  if (!parsed) return null;
  const reads = await Promise.all(parsed.jobs.map((j) => readJob(cfg, j, workspace)));
  if (reads.some((r) => r === null)) return null;
  const done = reads as { job: EngineJob; businesses: FoundBusiness[]; count: number }[];
  const finished = done.every((r) => r.job.status === "ok" || r.job.status === "failed");
  const anyOk = done.some((r) => r.job.status === "ok");
  const status: EngineJob["status"] = !finished ? "working" : anyOk ? "ok" : "failed";
  const seen = new Set<string>();
  const inside: FoundBusiness[] = [];
  for (const r of done) for (const b of r.businesses) {
    if (seen.has(b.placeId) || b.lat === undefined || b.lon === undefined) continue; // a place with no coordinates cannot be placed in the circle
    const km = distanceKm(parsed.center, { lat: b.lat, lon: b.lon });
    if (km > parsed.radiusKm) continue;
    seen.add(b.placeId);
    inside.push({ ...b, distanceKm: Math.round(km * 10) / 10 });
  }
  const count = Math.max(...done.map((r) => r.count), 1);
  inside.sort((a, b) => b.score - a.score);
  return {
    job: {
      id,
      status,
      percent: status === "ok" ? 100 : Math.round(done.reduce((s, r) => s + r.job.percent, 0) / done.length),
      places: done.reduce((s, r) => s + r.job.places, 0),
      error: status === "failed" ? done.find((r) => r.job.error)?.job.error || "The search failed. Try again." : "",
    },
    businesses: inside.slice(0, count),
  };
}
