// Competitor side-by-side and the 30-60-90 day action plan. Pure: built only from what was measured, never invented.

import type { Competitor, Metrics } from "./local";
import type { Check, DeepAudit, SectionKey } from "./deep";
import type { Signals } from "./signals";

export interface VisitorMonth { month: string; visitors: number }

/** Change from the first to the last month, in percent (null with fewer than two months or a zero start). */
export function visitorTrend(h: VisitorMonth[] | undefined): number | null {
  if (!h || h.length < 2 || !h[0].visitors) return null;
  return Math.round(((h[h.length - 1].visitors - h[0].visitors) / h[0].visitors) * 100);
}

// ─── competitor side-by-side ─────────────────────────────────────────────────

export interface CompareRow { label: string; you: string; others: string[]; verdict: "ahead" | "behind" | "even" | "unknown" }
export interface CompareTable { names: string[]; rows: CompareRow[] }
export interface CompareYou { name: string; rating: number | null; reviews: number | null; website: string; fame: number; metrics: Metrics | null; mapsPosition?: number | null }

const n = (v: number | null | undefined) => (v == null ? "—" : v.toLocaleString("en-IN"));

/** Higher is better. "even" when all values are within 1 of the best. Unknown when you or every rival is missing. */
function judge(you: number | null | undefined, others: (number | null | undefined)[], lowerIsBetter = false): CompareRow["verdict"] {
  const o = others.filter((x): x is number => x != null);
  if (you == null || !o.length) return "unknown";
  const best = lowerIsBetter ? Math.min(...o) : Math.max(...o);
  const diff = lowerIsBetter ? best - you : you - best;
  return Math.abs(diff) < 1e-9 || Math.abs(you - best) <= (lowerIsBetter ? 0 : 0.05) ? "even" : diff > 0 ? "ahead" : "behind";
}

export function compareTable(you: CompareYou, rivals: Competitor[]): CompareTable {
  const rs = rivals.slice(0, 3);
  const rows: CompareRow[] = [];
  const add = (label: string, y: string, o: string[], verdict: CompareRow["verdict"]) => rows.push({ label, you: y, others: o, verdict });
  add("Google rating", you.rating != null ? `★ ${you.rating}` : "—", rs.map((c) => (c.rating != null ? `★ ${c.rating}` : "—")), judge(you.rating, rs.map((c) => c.rating)));
  add("Google reviews", n(you.reviews), rs.map((c) => n(c.reviews)), judge(you.reviews, rs.map((c) => c.reviews)));
  add("Has a website", you.website ? "Yes" : "No", rs.map((c) => (c.website ? "Yes" : "No")), judge(you.website ? 1 : 0, rs.map((c) => (c.website ? 1 : 0))));
  add("Local fame score", `${you.fame}/100`, rs.map((c) => `${c.fame}/100`), judge(you.fame, rs.map((c) => c.fame)));
  if (you.metrics) {
    const m: [keyof Metrics, string][] = [["search", "Found in search"], ["wordOfMouth", "Word of mouth"], ["reviewsBuzz", "Reviews buzz"], ["referral", "Referrals"]];
    for (const [k, label] of m) add(label, `${you.metrics[k]}`, rs.map((c) => `${c.metrics[k]}`), judge(you.metrics[k], rs.map((c) => c.metrics[k])));
  }
  if (you.mapsPosition !== undefined || rs.some((c) => c.ranks?.length)) {
    const theirs = rs.map((c) => c.ranks?.[0]?.position ?? null);
    add("Google Maps position (top search)", you.mapsPosition ? `#${you.mapsPosition}` : "Not in top results", theirs.map((p) => (p ? `#${p}` : "Not in top results")), judge(you.mapsPosition ?? null, theirs, true));
  }
  return { names: [you.name, ...rs.map((c) => c.name)], rows };
}

// ─── 30-60-90 day plan ───────────────────────────────────────────────────────

export interface PlanItem { title: string; why: string; section: SectionKey | "reviews" | "growth" }
export interface ActionPlan { d30: PlanItem[]; d60: PlanItem[]; d90: PlanItem[] }

/** Which window a fix belongs to. Quick edits first, then build-work, then things that need time to compound. Unlisted → by section. */
const WINDOW: Record<string, 30 | 60 | 90> = {
  hours: 30, phone: 30, description: 30, categories: 30, photos: 30, "food-links": 30, website: 60, recency: 30, unhappy: 30, rating: 30, "review-count": 30, price: 30,
  titles: 30, "dup-titles": 30, meta: 30, h1: 30, alt: 30, "local-title": 30, robots: 30, noindex: 30, "https-redirect": 30, "ai-bots": 30, llms: 30, canonical: 30, hosts: 30, broken: 30,
  sitemap: 60, schema: 60, faq: 60, nap: 60, sameas: 60, entity: 60, expected: 60, "home-links": 60, orphans: 60, depth: 60, speed: 60, lcp: 60, cls: 60, "404": 60, "no-site": 60,
  "social-found": 30, "social-site-links": 30, "instagram-bio": 30, "facebook-bio": 30, "instagram-photo": 30, "facebook-photo": 30, "ig-posts": 60, "ig-followers": 90, "fb-followers": 90, "fb-checkins": 90,
  thin: 90, trust: 90, pages: 90, fresh: 90, "google-keywords": 90,
};
const SECTION_WINDOW: Record<SectionKey, 30 | 60 | 90> = { social: 30, gmb: 30, technical: 60, structure: 60, seo: 60, aeo: 60 };
const CAP = 5;

/** Fail before warn, then the check's own weight, then keep the report order. */
const urgency = (c: Check) => (c.status === "fail" ? 0 : 1) - (c.weight ?? 1) * 0.01;

export function buildPlan(deep: DeepAudit | undefined, signals: Signals | undefined, rivals: Competitor[], rating: number | null, reviews: number | null): ActionPlan {
  const out: ActionPlan = { d30: [], d60: [], d90: [] };
  const seen = new Set<string>();
  const push = (w: 30 | 60 | 90, item: PlanItem) => {
    const key = item.title.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out[w === 30 ? "d30" : w === 60 ? "d60" : "d90"].push(item);
  };

  // Reviews against nearby rivals is the clearest lever for a local business; it needs no website at all.
  const rivalReviews = rivals.map((c) => c.reviews).filter((x): x is number => x != null);
  if (reviews != null && rivalReviews.length) {
    const avg = Math.round(rivalReviews.reduce((a, b) => a + b, 0) / rivalReviews.length);
    if (reviews < avg * 0.8) {
      push(30, { section: "reviews", title: "Ask every happy customer for a Google review", why: `You have ${reviews.toLocaleString("en-IN")} reviews; nearby rivals average ${avg.toLocaleString("en-IN")}. Share a review link on WhatsApp and at the counter.` });
      push(90, { section: "reviews", title: `Reach ${avg.toLocaleString("en-IN")}+ Google reviews`, why: "Review count is the most visible trust signal in Maps results. Aim for a steady few each week." });
    }
  }
  if (rating != null && rating < 4.2) push(30, { section: "reviews", title: "Reply to every review, starting with the unhappy ones", why: `A ${rating} rating costs clicks. Calm, specific replies show new customers you care.` });

  const sections: SectionKey[] = ["gmb", "social", "technical", "structure", "seo", "aeo"];
  const items: { c: Check; s: SectionKey }[] = [];
  for (const s of sections) for (const c of deep?.sections[s].checks ?? []) if (c.status === "fail" || c.status === "warn") items.push({ c, s });
  items.sort((a, b) => urgency(a.c) - urgency(b.c));
  for (const { c, s } of items) {
    if (!c.fix) continue;
    const w = WINDOW[c.id] ?? SECTION_WINDOW[s];
    const bucket = w === 30 ? out.d30 : w === 60 ? out.d60 : out.d90;
    if (bucket.length >= CAP) continue;
    push(w, { section: s, title: c.fix.replace(/\.$/, ""), why: `${c.label}: ${c.detail}` });
  }

  // Nothing found for the later windows still deserves a real next step, not a blank column.
  if (!out.d90.length && signals?.seo && (signals.seo.referringDomains ?? 0) < 20) push(90, { section: "growth", title: "Earn links from local directories, newspapers and suppliers", why: `Only ${signals.seo.referringDomains ?? 0} websites link to yours; links are a main reason Google trusts a site.` });
  if (!out.d90.length) push(90, { section: "growth", title: "Post a Google Business Profile update and a new photo every week", why: "Fresh activity keeps the profile ahead of rivals who go quiet." });
  return out;
}
