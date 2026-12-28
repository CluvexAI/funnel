// AI Audit signals: the real, publicly measurable facts behind the report.
//   - Google Business Profile: rating, review count, the 1-5 star split, the latest reviews, hours, phone, website (from Google Maps).
//   - Keyword rankings: where the business appears in Google Maps for the searches its customers type ("dentist in Pune"...).
//   - Social profiles: links found on the business's website, and follower counts when the public profile page shows them.
// Visitors and viral posts cannot be measured from outside; the reseller adds the figures the owner shares (see `manual`).
// Nothing here is guessed: a value that cannot be found is left out and the report says so.

import { parseSocialPage, socialProfilesFrom, type SocialProfile } from "./social";
import { safeFetchText } from "@/lib/net/safe-fetch";
import { awaitRawRows, startRawJob, type EngineConfig, type RawRow } from "@/lib/lead-finder/engine";
import { slugify } from "./local";
import type { SeoSignals } from "./dataforseo";
export { reviewHealth } from "./local";

export type Network = "instagram" | "facebook" | "linkedin" | "tiktok" | "youtube" | "x";
const NETWORKS: Network[] = ["instagram", "facebook", "linkedin", "tiktok", "youtube", "x"];

/** What Google shows about the business beyond the checks: where it is, its ids, hours and attributes (from the scraper engine's row). */
export interface GbpDetails {
  address: string;
  city: string;
  state: string;
  pinCode: string;
  /** Two-letter country code, "" when unknown. */
  country: string;
  lat: number | null;
  lon: number | null;
  /** Google's place id ("ChIJ…"); "" when the row had none or it was not in that form. */
  placeId: string;
  /** The number in the CID link (decimal), "" when unknown. */
  cid: string;
  plusCode: string;
  hours: { day: string; hours: string }[];
  attributes: { group: string; enabled: string[] }[];
  owner: string;
}

export interface GbpSignals {
  rating: number | null;
  reviews: number | null;
  /** How many reviews gave 1, 2, 3, 4, 5 stars. */
  histogram: Record<string, number> | null;
  /** Newest reviews Google shows first (text trimmed; reviewer names are never collected). */
  recent: { rating: number; when: string; text: string }[];
  hasHours: boolean;
  hasPhone: boolean;
  hasWebsite: boolean;
  categories: string[];
  priceRange: string;
  /** Google's own description of the business, when it has one. */
  description: string;
  /** Photos Google shows in the panel (a sample, so "at least"); null when the engine returned none. */
  photos?: number | null;
  hasMenuLink?: boolean;
  hasReservationLink?: boolean;
  hasOrderLink?: boolean;
  /** Place details for the profile report; absent on audits made before it existed. */
  details?: GbpDetails;
  found: boolean;
}

export interface RankSignal { keyword: string; position: number | null; total: number }
export type SocialSignal = SocialProfile;

export type { VisitorMonth } from "./plan";
import type { VisitorMonth } from "./plan";

/** "Jan 2026: 1200" per line (also "2026-01 1,200", "Jan 1.2K") → up to 12 months, in the order given. Lines that are not a month and a number are dropped. */
export function parseVisitorHistory(text: string): VisitorMonth[] {
  const out: VisitorMonth[] = [];
  for (const line of text.split(/\r?\n|;/)) {
    const m = /^\s*([A-Za-z]{3,9}\.?(?:\s+\d{4})?|\d{4}-\d{2})\s*[:=\-–]?\s*([\d.,]+\s*[KkMm]?)\s*$/.exec(line);
    if (!m) continue;
    const v = toCount(m[2].replace(/\s+/g, ""));
    if (v == null || v < 0 || v > 1e9) continue;
    out.push({ month: m[1].replace(/\s+/g, " ").trim().slice(0, 12), visitors: Math.round(v) });
    if (out.length >= 12) break;
  }
  return out;
}

/** Figures the owner shared that cannot be measured from outside; entered by the reseller. */
export interface ManualFigures {
  monthlyVisitors?: number | null;
  instagramFollowers?: number | null;
  facebookFollowers?: number | null;
  /** Most viral post: link and its reach or likes. */
  viralPostUrl?: string;
  viralPostReach?: number | null;
  /** Visitors month by month, oldest first (from the owner's analytics). */
  visitorHistory?: VisitorMonth[];
  notes?: string;
}

export interface Signals { gbp?: GbpSignals; ranks?: RankSignal[]; social?: SocialSignal[]; manual?: ManualFigures; /** The website in Google: positions, ranked keywords, backlinks, domain strength (DataForSEO). */ seo?: SeoSignals }

const text = (v: string | undefined) => (typeof v === "string" ? v.trim() : "");
const num = (v: unknown): number | null => { if (v === "" || v === null || v === undefined) return null; const n = typeof v === "number" ? v : Number(v); return Number.isFinite(n) ? n : null; };

// ─── pure parsing (tested) ───────────────────────────────────────────────────

/** "1,234" → 1234, "12.5K" → 12500, "1.2M" → 1200000. */
export function toCount(s: string): number | null {
  const m = /^([\d.,]+)\s*([KkMm])?$/.exec(s.trim());
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ""));
  if (!Number.isFinite(n)) return null;
  return Math.round(n * (m[2] ? (m[2].toLowerCase() === "k" ? 1_000 : 1_000_000) : 1));
}

/** Follower and post counts from a public profile page's description tag. Null when the page shows none (login walls, private pages). */
export function parseProfile(network: Network, html: string): { followers: number | null; posts: number | null } {
  const meta = /<meta[^>]+(?:property|name)=["'](?:og:description|description)["'][^>]+content=["']([^"']*)["']/i.exec(html) ?? /<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["'](?:og:description|description)["']/i.exec(html);
  const d = (meta?.[1] ?? "").replace(/&amp;/g, "&");
  if (!d) return { followers: null, posts: null };
  const count = (re: RegExp) => { const m = re.exec(d); return m ? toCount(m[1]) : null; };
  if (network === "instagram") return { followers: count(/([\d.,]+[KkMm]?)\s+Followers/i), posts: count(/([\d.,]+[KkMm]?)\s+Posts/i) };
  if (network === "facebook") return { followers: count(/([\d.,]+[KkMm]?)\s+followers/i) ?? count(/([\d.,]+[KkMm]?)\s+likes/i), posts: null };
  return { followers: count(/([\d.,]+[KkMm]?)\s+(?:followers|subscribers)/i), posts: null };
}

const sameName = (a: string, b: string): boolean => {
  const x = slugify(a), y = slugify(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [s, l] = x.length <= y.length ? [x, y] : [y, x];
  return s.length >= 6 && l.includes(s);
};

/** Where `name` appears in each keyword's results (1 = first), in the order the engine returned them. */
export function rankPositions(rows: RawRow[], keywords: string[], name: string): RankSignal[] {
  return keywords.map((keyword) => {
    const list = rows.filter((r) => r.input_id === keyword);
    const i = list.findIndex((r) => sameName(text(r.title), name));
    return { keyword, position: i >= 0 ? i + 1 : null, total: list.length };
  });
}

/** 0-100: first place in every search = 100, absent from all = 0. The same formula scores a business and its rivals. */
export function rankScore(ranks: RankSignal[]): number {
  // A search that listed only a handful of places says little about being absent from it; it counts only when the business is in it.
  const valid = ranks.filter((r) => r.total >= 10 || r.position);
  if (valid.length === 0) return 0;
  const sum = valid.reduce((t, r) => t + (r.position ? 100 * (1 - (r.position - 1) / Math.max(r.total, r.position)) : 0), 0);
  return Math.round(sum / valid.length);
}

/** The searches a customer of this kind of business types. */
export function keywordsFor(category: string, city: string): string[] {
  const c = category.trim().toLowerCase();
  const where = city.trim();
  if (!c || !where) return [];
  return [`${c} in ${where}`, `best ${c} in ${where}`, `${c} near ${where}`, `top ${c} ${where}`];
}

/** How many entries a JSON list column holds; null when the column is empty or not a list. */
function jsonCount(v: string | undefined): number | null {
  try { const a = JSON.parse(v || "null"); return Array.isArray(a) ? a.length : null; } catch { return null; }
}

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const json = <T,>(v: string | undefined): T | null => { try { const j = JSON.parse(v || "null"); return j === null || j === undefined ? null : (j as T); } catch { return null; } };

/** The place details of a scraper row. Anything the row does not have is left empty, never guessed. */
export function detailsFrom(row: RawRow): GbpDetails {
  const addr = json<Record<string, unknown>>(row.complete_address) ?? {};
  const s = (k: string) => (typeof addr[k] === "string" ? (addr[k] as string).trim() : "");
  const hoursRaw = json<Record<string, unknown>>(row.open_hours) ?? {};
  const hours = DAYS.filter((d) => d in hoursRaw).map((d) => ({ day: d, hours: (Array.isArray(hoursRaw[d]) ? (hoursRaw[d] as unknown[]).map(String).join(", ") : String(hoursRaw[d] ?? "")).replace(/[\u202f\u00a0]/g, " ").trim() })).filter((h) => h.hours);
  const about = json<{ name?: unknown; options?: { name?: unknown; enabled?: unknown }[] }[]>(row.about);
  const attributes = (Array.isArray(about) ? about : []).map((g) => ({ group: String(g?.name ?? "").trim(), enabled: (Array.isArray(g?.options) ? g.options : []).filter((o) => o && o.enabled === true).map((o) => String(o.name ?? "").trim()).filter(Boolean) })).filter((g) => g.group && g.enabled.length > 0).slice(0, 8);
  const owner = json<{ name?: unknown }>(row.owner)?.name;
  const place = text(row.place_id);
  const lat = num(row.latitude), lon = num(row.longitude);
  return {
    address: text(row.address), city: s("city"), state: s("state"), pinCode: s("postal_code"), country: s("country").toUpperCase().slice(0, 2),
    lat: lat !== null && Math.abs(lat) <= 90 ? lat : null, lon: lon !== null && Math.abs(lon) <= 180 ? lon : null,
    placeId: /^ChIJ[A-Za-z0-9_-]{16,}$/.test(place) ? place : "", cid: /^\d{5,25}$/.test(text(row.cid)) ? text(row.cid) : "", plusCode: text(row.plus_code),
    hours, attributes, owner: typeof owner === "string" ? owner.trim() : "",
  };
}

export function gbpFrom(row: RawRow | undefined): GbpSignals {
  const empty: GbpSignals = { rating: null, reviews: null, histogram: null, recent: [], hasHours: false, hasPhone: false, hasWebsite: false, categories: [], priceRange: "", description: "", found: false };
  if (!row) return empty;
  let histogram: GbpSignals["histogram"] = null;
  try { const h = JSON.parse(row.reviews_per_rating || "null"); if (h && typeof h === "object") histogram = h as Record<string, number>; } catch { /* none */ }
  const recent: GbpSignals["recent"] = [];
  try {
    for (const r of (JSON.parse(row.user_reviews || "[]") as { Rating?: number; When?: string; Description?: string }[]).slice(0, 5)) {
      if (typeof r.Rating === "number") recent.push({ rating: r.Rating, when: text(r.When), text: text(r.Description).slice(0, 240) });
    }
  } catch { /* none */ }
  let categories: string[] = [];
  try { const c = JSON.parse(row.categories || "[]"); if (Array.isArray(c)) categories = c.map(String).slice(0, 5); } catch { categories = text(row.categories) ? text(row.categories).split(/[|,;]/).map((x) => x.trim()).filter(Boolean).slice(0, 5) : []; }
  if (categories.length === 0 && text(row.category)) categories = [text(row.category)];
  return {
    rating: num(row.review_rating), reviews: num(row.review_count), histogram, recent,
    hasHours: !!text(row.open_hours) && text(row.open_hours) !== "{}" && text(row.open_hours) !== "null", hasPhone: !!text(row.phone), hasWebsite: !!text(row.website),
    categories, priceRange: text(row.price_range), description: text(row.descriptions).slice(0, 300),
    photos: jsonCount(row.images), hasMenuLink: !!text(row.menu), hasReservationLink: !!text(row.reservations), hasOrderLink: !!text(row.order_online),
    // A row with no rating and no review count is only a name the engine could not read details for.
    details: detailsFrom(row),
    found: num(row.review_rating) !== null || num(row.review_count) !== null,
  };
}


// ─── gathering (network) ─────────────────────────────────────────────────────

export interface Gathered {
  signals: Signals;
  /** Every place found by the customer searches, tagged with the search (`input_id`), in Google's order. */
  rows: RawRow[];
  keywords: string[];
}

/** Links from the Google listing and the website, merged (one per network), then each Facebook / Instagram / YouTube page is read. */
export async function socialCounts(fromGoogle: Partial<Record<Network, string>>, fromWebsite: string[]): Promise<SocialSignal[]> {
  const found = new Map<Network, { url: string; foundOn: ("google" | "website")[] }>();
  for (const n of NETWORKS) { const u = fromGoogle[n]; if (u && /^https?:\/\//i.test(u)) found.set(n, { url: u, foundOn: ["google"] }); }
  for (const p of socialProfilesFrom(fromWebsite)) {
    const have = found.get(p.network);
    if (have) { if (!have.foundOn.includes("website")) have.foundOn.push("website"); } else found.set(p.network, { url: p.url, foundOn: ["website"] });
  }
  const out: SocialSignal[] = [];
  await Promise.all([...found].map(async ([network, { url, foundOn }]) => {
    const base: SocialSignal = { network, url, foundOn, followers: null, posts: null };
    if (network === "instagram" || network === "facebook" || network === "youtube") {
      try {
        const page = await safeFetchText(url, { timeoutMs: 8_000 });
        const r = parseSocialPage(network, page.body);
        out.push({ ...base, followers: r.followers, posts: r.posts, following: r.following, talkingAbout: r.talkingAbout, wereHere: r.wereHere, name: r.name, bio: r.bio.slice(0, 300), hasImage: r.hasImage, readable: !r.walled && (r.followers != null || r.posts != null || !!r.bio || !!r.name) });
        return;
      } catch { /* the page is not public or not reachable: the link alone is still shown */ }
      out.push({ ...base, readable: false });
      return;
    }
    out.push(base);
  }));
  return out.sort((a, b) => NETWORKS.indexOf(a.network) - NETWORKS.indexOf(b.network));
}

/** Runs the Google Maps searches and reads the public profiles. Returns whatever it could find; never throws. */
export async function gatherSignals(biz: { name: string; city?: string; category?: string; website: string; /** profile links found on the business's own website */ socialUrls?: string[] }, ws: string | null, cfg: EngineConfig): Promise<Gathered> {
  const keywords = keywordsFor(biz.category ?? "", biz.city ?? "");
  const empty: Gathered = { signals: {}, rows: [], keywords };
  if (!biz.city) return empty;
  try {
    // Two searches at once. A: every customer search, names and positions only (rankings, rivals). D: the first search again with
    // each place's full panel (star split, newest reviews, social links). A business's own page cannot be searched by name alone:
    // the engine only reads full details for places found inside a result list.
    const [a, d] = await Promise.all([
      startRawJob(cfg, { keywords, near: biz.city, workspace: ws, depth: 2 }),
      startRawJob(cfg, { keywords: [keywords[0]], near: biz.city, workspace: ws, depth: 1, reviewsMax: 5, socials: true }),
    ]);
    const [rowsA, rowsD] = await Promise.all([
      "id" in a ? awaitRawRows(cfg, a.id, ws, 170_000) : Promise.resolve(null),
      "id" in d ? awaitRawRows(cfg, d.id, ws, 170_000) : Promise.resolve(null),
    ]);

    const own = (rowsD ?? []).find((r) => sameName(text(r.title), biz.name)) ?? (rowsA ?? []).find((r) => sameName(text(r.title), biz.name));
    const signals: Signals = { gbp: gbpFrom(own) };
    if (rowsA && keywords.length) signals.ranks = rankPositions(rowsA, keywords, biz.name);
    const links: Partial<Record<Network, string>> = {};
    if (own) for (const n of NETWORKS) { const u = text(own[n]); if (u) links[n] = u; }
    const social = await socialCounts(links, biz.socialUrls ?? []);
    if (social.length) signals.social = social;
    return { signals, rows: rowsA ?? [], keywords };
  } catch {
    return empty;
  }
}
