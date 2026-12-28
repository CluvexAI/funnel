// AI Audit, local-competition side: how a business compares with the ones around it. Every number here is computed from real
// Google Maps data (rating, review count, website) with fixed formulas, so the same inputs always give the same scores. The
// money figure is a rough estimate and is labelled as one wherever it is shown.

export interface Metrics { search: number; wordOfMouth: number; reviewsBuzz: number; referral: number }

export interface Competitor {
  name: string;
  category: string;
  rating: number | null;
  reviews: number | null;
  website: string;
  thumbnail: string;
  mapsUrl: string;
  /** 0-100, the average of the four metrics. */
  fame: number;
  metrics: Metrics;
  /** One plain sentence about how this competitor compares, written by the AI agent. */
  insight: string;
  /** Where it ranks in the same Google Maps searches (position, or null when absent). */
  ranks?: { keyword: string; position: number | null }[];
  /** Social networks and ad tags read from its homepage (best effort). */
  presence?: import("./presence").Presence;
}

export interface LocalFinding { severity: "critical" | "warning" | "note"; title: string; detail: string }
export interface Scripts { whatsapp: string; call: string; email: string }

export const METRIC_LABEL: Record<keyof Metrics, string> = {
  search: "Local search visibility",
  wordOfMouth: "Word-of-mouth & shares",
  reviewsBuzz: "Google reviews buzz",
  referral: "Repeat & referral power",
};

const clamp = (n: number, lo = 5, hi = 95) => Math.max(lo, Math.min(hi, Math.round(n)));

/** Reviews on a log scale: 10 reviews is a start, 100 is solid, 1,000+ is well known. */
export function reviewsBuzz(reviews: number | null | undefined): number {
  const r = Math.max(0, reviews ?? 0);
  return clamp((100 * Math.log10(1 + r)) / Math.log10(1 + 5000));
}

/** `quality` (0-100) is the website's own audit score when we looked at the site; competitors only get "has a website or not". */
export function metricsFor(b: { website: string; rating: number | null; reviews: number | null; quality?: number; /** 0-100 from where the business ranks in Google Maps searches (signals.ts), when we measured it */ rankScore?: number }): Metrics {
  const buzz = reviewsBuzz(b.reviews);
  const site = b.website ? 1 : 0;
  const q = typeof b.quality === "number" ? b.quality / 100 : site ? 0.5 : 0;
  const stars = b.rating == null ? 0 : b.rating >= 4.5 ? 10 : b.rating >= 4 ? 6 : b.rating >= 3.5 ? 2 : 0;
  return {
    search: b.rankScore !== undefined ? clamp(0.7 * b.rankScore + site * 10 + q * 6 + stars * 0.6) : clamp(8 + site * 22 + q * 15 + 0.3 * buzz + stars),
    wordOfMouth: clamp(8 + site * 10 + q * 8 + 0.35 * buzz + stars * 0.8),
    reviewsBuzz: buzz,
    referral: clamp(6 + site * 10 + q * 8 + 0.22 * buzz),
  };
}

export const fameOf = (m: Metrics): number => Math.round((m.search + m.wordOfMouth + m.reviewsBuzz + m.referral) / 4);

export const fameLabel = (fame: number): string => (fame >= 65 ? "STRONG" : fame >= 45 ? "BUILDING" : fame >= 30 ? "WEAK" : "CRITICAL");
export const fameTag = (fame: number): string => (fame >= 65 ? "WELL KNOWN LOCALLY" : fame >= 45 ? "STILL BUILDING" : fame >= 30 ? "HARD TO FIND" : "INVISIBLE LOCALLY");

// Rough monthly value (in rupees) of the local customers a well-known business of this kind wins from search and word of mouth.
const BASELINE: [RegExp, number][] = [
  [/real estate|property|builder/i, 200_000], [/dent|clinic|doctor|hospital|physio/i, 150_000], [/restaurant|cafe|bakery|food|hotel|dhaba/i, 120_000],
  [/coaching|school|class|tuition|academy/i, 100_000], [/gym|fitness|yoga/i, 80_000], [/salon|beauty|spa|parlou?r/i, 80_000],
];

/** Rough monthly revenue left on the table: the baseline for this kind of business times how far its fame score is from 100. */
export function estimateLoss(category: string, fame: number): { monthly: number; basis: string } {
  const base = BASELINE.find(([re]) => re.test(category))?.[1] ?? 100_000;
  const monthly = Math.max(5_000, Math.round((base * (100 - fame)) / 100 / 5_000) * 5_000);
  return { monthly, basis: `A rough estimate: a typical well-known ${category ? category.toLowerCase() : "local business"} wins about ₹${base.toLocaleString("en-IN")} a month from local search and word of mouth, and this business reaches ${fame}% of that. It is not a promise of results.` };
}

export const slugify = (s: string): string => s.toLowerCase().normalize("NFKD").replace(/\p{M}+/gu, "").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60);

const sameBusiness = (a: string, b: string): boolean => {
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.length >= 6 && long.includes(short); // "Tadka Restaurant" vs "Tadka Restaurant Kalyan"
};

/** The nearby businesses worth comparing with: other places, most reviewed first, never the business itself. */
export function pickCompetitors<T extends { name: string; reviews: number | null }>(rows: T[], ownName: string, n = 3): T[] {
  const own = slugify(ownName);
  return rows
    .filter((r) => !sameBusiness(slugify(r.name), own))
    .sort((a, b) => (b.reviews ?? 0) - (a.reviews ?? 0))
    .slice(0, n);
}

export const inr = (n: number): string => `₹${Math.round(n).toLocaleString("en-IN")}`;

/** A WhatsApp number for wa.me: digits only, with India's +91 added to a plain 10-digit number. */
export function whatsappDigits(raw: string): string {
  const d = raw.replace(/\D/g, "").replace(/^0+/, "");
  return d.length === 10 ? `91${d}` : d;
}

/** Share of reviews that are 4-5 stars, and of 1-2 stars: how healthy the review profile is. */
export function reviewHealth(h: Record<string, number> | null): { positive: number; negative: number; total: number } | null {
  if (!h) return null;
  const n = (k: string) => Math.max(0, Number(h[k]) || 0);
  const total = n("1") + n("2") + n("3") + n("4") + n("5");
  if (total === 0) return null;
  return { positive: Math.round(((n("4") + n("5")) / total) * 100), negative: Math.round(((n("1") + n("2")) / total) * 100), total };
}
