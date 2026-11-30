// Social Media app, phase 3: comments, results (likes, comments, impressions, followers), category queues, RSS feeds, review rules and Social Intelligence.
// Pure rules and types: no storage, no network. Real connections will fill comments, results and reviews through the same records; until then test accounts can add them by hand,
// and every screen says which numbers were entered by hand.

import { cleanPost, cleanUrl, postDate, type PlatformKey, type SocialAccount, type SocialPost } from "./shared";

// ─── Types ──────────────────────────────────────────────────────────────────

export interface SocialComment {
  id: string; brandId: string; accountId: string; platform: PlatformKey; postId: string | null;
  author: string; text: string; createdAt: number; readAt: number | null; repliedAt: number | null; reply: string;
  /** "test": added by hand on a test account. "sync": pulled from the platform. */
  source: "test" | "sync";
  /** The id of the comment on the platform (so a sync never adds it twice). */
  externalId?: string;
}
/** The results of one published post. Entered by hand for test accounts; real connections will keep them up to date. */
export interface PostResult {
  postId: string; brandId: string; likes: number; comments: number; impressions: number;
  /** People who interacted at all (Facebook, Instagram): reported by the platform instead of separate likes and comments. */
  engagement?: number;
  updatedAt: number; source: "manual" | "sync";
}
export interface FollowerSnapshot { accountId: string; brandId: string; day: number; followers: number; source: "manual" | "sync" }
export interface Slot { /** 0 = Sunday … 6 = Saturday, UTC. */ day: number; /** "HH:MM", UTC. */ time: string }
export interface SocialCategory { id: string; brandId: string; name: string; colour: string; slots: Slot[]; /** Evergreen: a published post goes back in the queue. */ recycle: boolean; createdAt: number }
export interface RssFeed {
  id: string; brandId: string; url: string; accountIds: string[]; frequency: "hourly" | "daily"; status: "active" | "paused";
  lastCheckedAt: number | null; lastError: string; /** GUIDs already turned into posts (the newest 500). */ seen: string[]; created: number; createdAt: number;
}
export interface ReviewRule { id: string; brandId: string; accountIds: string[]; minRating: number; /** {rating}, {author} and {text} are filled in. */ template: string; status: "active" | "paused"; createdAt: number }
export interface SocialReview { id: string; brandId: string; source: "gbp" | "facebook" | "test"; author: string; rating: number; text: string; createdAt: number; used: boolean }

export const LIMITS3 = { comments: 5000, categories: 20, feeds: 20, rules: 20, reviews: 2000, seen: 500, perRun: 5, replyChars: 2000, followerDays: 800 } as const;
const text = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
const int = (v: unknown): number | null => { const n = typeof v === "number" ? v : Number(v); return Number.isFinite(n) && n >= 0 && Number.isInteger(n) && n <= 1_000_000_000 ? n : null; };

// ─── Comments and results ───────────────────────────────────────────────────

export function cleanComment(input: unknown): { ok: true; value: { author: string; text: string } } | { ok: false; error: string } {
  const c = (input ?? {}) as Record<string, unknown>;
  const body = text(c.text, 2000);
  if (!body) return { ok: false, error: "Write the comment." };
  return { ok: true, value: { author: text(c.author, 100) || "Someone", text: body } };
}

export function cleanResult(input: unknown): { ok: true; value: { likes: number; comments: number; impressions: number } } | { ok: false; error: string } {
  const r = (input ?? {}) as Record<string, unknown>;
  const likes = int(r.likes ?? 0), comments = int(r.comments ?? 0), impressions = int(r.impressions ?? 0);
  if (likes === null || comments === null || impressions === null) return { ok: false, error: "Enter whole numbers, zero or more." };
  return { ok: true, value: { likes, comments, impressions } };
}

export interface CommentFilters { platform?: PlatformKey; accountId?: string; unread?: boolean; replied?: boolean; from?: number; to?: number; q?: string }

export function filterComments(list: readonly SocialComment[], f: CommentFilters): SocialComment[] {
  const q = (f.q ?? "").trim().toLowerCase();
  return list.filter((c) => {
    if (f.platform && c.platform !== f.platform) return false;
    if (f.accountId && c.accountId !== f.accountId) return false;
    if (f.unread && c.readAt !== null) return false;
    if (f.replied === true && c.repliedAt === null) return false;
    if (f.replied === false && c.repliedAt !== null) return false;
    if (f.from !== undefined && c.createdAt < f.from) return false;
    if (f.to !== undefined && c.createdAt > f.to) return false;
    if (q.length >= 2 && !`${c.text} ${c.author}`.toLowerCase().includes(q)) return false;
    return true;
  }).sort((a, b) => b.createdAt - a.createdAt);
}

export interface ResultTotals { posts: number; likes: number; comments: number; impressions: number; engagement: number; followers: number | null }

/** Totals of the results entered or synced for the posts in [from, to] (and the newest follower count per account up to `to`). `null` followers: none recorded. */
export function totalResults(posts: readonly SocialPost[], results: readonly PostResult[], snaps: readonly FollowerSnapshot[], from: number, to: number, accountIds: readonly string[]): ResultTotals {
  const byPost = new Map(results.map((r) => [r.postId, r]));
  const t: ResultTotals = { posts: 0, likes: 0, comments: 0, impressions: 0, engagement: 0, followers: null };
  for (const p of posts) {
    const d = p.publishedAt ?? postDate(p);
    if (d < from || d > to) continue;
    if (accountIds.length && !p.accountIds.some((id) => accountIds.includes(id))) continue;
    const r = byPost.get(p.id);
    if (!r) continue;
    t.posts++; t.likes += r.likes; t.comments += r.comments; t.impressions += r.impressions; t.engagement += r.engagement ?? 0;
  }
  const latest = new Map<string, FollowerSnapshot>();
  for (const s of snaps) {
    if (s.day > to || (accountIds.length && !accountIds.includes(s.accountId))) continue;
    const cur = latest.get(s.accountId);
    if (!cur || s.day > cur.day) latest.set(s.accountId, s);
  }
  if (latest.size) t.followers = [...latest.values()].reduce((n, s) => n + s.followers, 0);
  return t;
}

// ─── Category queue ─────────────────────────────────────────────────────────

const DAYMS = 86_400_000;

export function cleanCategory(input: unknown): { ok: true; value: Pick<SocialCategory, "name" | "colour" | "slots" | "recycle"> } | { ok: false; error: string } {
  const c = (input ?? {}) as Record<string, unknown>;
  const name = text(c.name, 100);
  if (!name) return { ok: false, error: "Give the category a name." };
  const slots: Slot[] = [];
  for (const s of Array.isArray(c.slots) ? c.slots.slice(0, 50) : []) {
    const day = Number((s as Slot)?.day), time = String((s as Slot)?.time ?? "");
    if (!Number.isInteger(day) || day < 0 || day > 6 || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return { ok: false, error: "A time slot needs a weekday and a time like 09:30." };
    if (!slots.some((x) => x.day === day && x.time === time)) slots.push({ day, time });
  }
  if (!slots.length) return { ok: false, error: "Add at least one time slot." };
  const colour = /^#[0-9a-fA-F]{6}$/.test(String(c.colour ?? "")) ? String(c.colour) : "#38BDF8";
  return { ok: true, value: { name, colour, slots, recycle: c.recycle === true } };
}

/** The first slot after `after` that no queued post of the category already uses (looking up to 12 weeks ahead). Null when the category has no slots. */
export function nextFreeSlot(category: Pick<SocialCategory, "slots">, taken: readonly number[], after: number): number | null {
  if (!category.slots.length) return null;
  const used = new Set(taken);
  const startDay = Math.floor(after / DAYMS);
  const candidates: number[] = [];
  for (let d = 0; d <= 7 * 12; d++) {
    const dayStart = (startDay + d) * DAYMS;
    const weekday = new Date(dayStart).getUTCDay();
    for (const s of category.slots) {
      if (s.day !== weekday) continue;
      const [h, m] = s.time.split(":").map(Number);
      const t = dayStart + h * 3_600_000 + m * 60_000;
      if (t > after && !used.has(t)) candidates.push(t);
    }
    if (candidates.length) return Math.min(...candidates);
  }
  return null;
}

// ─── RSS ────────────────────────────────────────────────────────────────────

export interface FeedItem { guid: string; title: string; link: string; summary: string }

const decode = (s: string): string => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/<[^>]+>/g, " ")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

function tag(block: string, name: string): string {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i").exec(block);
  return m ? decode(m[1]) : "";
}

/** Items of an RSS or Atom document. Text only: tags are stripped, links must be web addresses, at most 50 items. */
export function parseFeed(xml: string): FeedItem[] {
  const blocks = [...xml.matchAll(/<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi)].map((m) => m[2]).slice(0, 50);
  const items: FeedItem[] = [];
  for (const b of blocks) {
    const title = tag(b, "title").slice(0, 300);
    const atomLink = /<link[^>]*href=["']([^"']+)["']/i.exec(b)?.[1] ?? "";
    const link = cleanUrl(tag(b, "link") || atomLink);
    const guid = (tag(b, "guid") || tag(b, "id") || link || title).slice(0, 500);
    const summary = (tag(b, "description") || tag(b, "summary") || tag(b, "content")).slice(0, 600);
    if (guid && (title || summary)) items.push({ guid, title, link, summary });
  }
  return items;
}

/** The caption a feed item becomes: its title, a short summary, and the link goes in the post's link. */
export const feedCaption = (i: FeedItem): string => [i.title, i.summary && i.summary !== i.title ? i.summary.slice(0, 280) : ""].filter(Boolean).join("\n\n");

export function cleanFeed(input: unknown, accounts: readonly SocialAccount[]): { ok: true; value: Pick<RssFeed, "url" | "accountIds" | "frequency"> } | { ok: false; error: string } {
  const f = (input ?? {}) as Record<string, unknown>;
  const url = cleanUrl(f.url);
  if (!url) return { ok: false, error: "Enter the feed address (starting with http:// or https://)." };
  const known = new Set(accounts.map((a) => a.id));
  const ids = [...new Set((Array.isArray(f.accountIds) ? f.accountIds : []).filter((x): x is string => typeof x === "string"))];
  if (!ids.length) return { ok: false, error: "Choose at least one account." };
  if (ids.some((id) => !known.has(id))) return { ok: false, error: "One of the selected accounts is not part of this brand." };
  return { ok: true, value: { url, accountIds: ids, frequency: f.frequency === "hourly" ? "hourly" : "daily" } };
}

export const feedDue = (f: Pick<RssFeed, "status" | "frequency" | "lastCheckedAt">, now: number): boolean =>
  f.status === "active" && (f.lastCheckedAt === null || now - f.lastCheckedAt >= (f.frequency === "hourly" ? 3_600_000 : DAYMS));

// ─── Reviews ────────────────────────────────────────────────────────────────

export const DEFAULT_REVIEW_TEMPLATE = "★ {rating}/5 from {author}\n\n\"{text}\"\n\nThank you for the kind words!";

export function cleanReviewRule(input: unknown, accounts: readonly SocialAccount[]): { ok: true; value: Pick<ReviewRule, "accountIds" | "minRating" | "template"> } | { ok: false; error: string } {
  const r = (input ?? {}) as Record<string, unknown>;
  const minRating = Number(r.minRating);
  if (!Number.isInteger(minRating) || minRating < 1 || minRating > 5) return { ok: false, error: "The minimum rating is 1 to 5." };
  const template = text(r.template, 1000) || DEFAULT_REVIEW_TEMPLATE;
  if (!template.includes("{text}")) return { ok: false, error: "The template must include {text}, where the review goes." };
  const p = cleanPost({ caption: template, accountIds: r.accountIds }, accounts);
  if (!p.ok) return p;
  if (!p.value.accountIds.length) return { ok: false, error: "Choose at least one account." };
  return { ok: true, value: { accountIds: p.value.accountIds, minRating, template } };
}

export function cleanReview(input: unknown): { ok: true; value: Pick<SocialReview, "author" | "rating" | "text"> } | { ok: false; error: string } {
  const r = (input ?? {}) as Record<string, unknown>;
  const rating = Number(r.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { ok: false, error: "The rating is 1 to 5." };
  const body = text(r.text, 1000);
  if (!body) return { ok: false, error: "Write the review." };
  return { ok: true, value: { author: text(r.author, 100) || "A customer", rating, text: body } };
}

export const reviewCaption = (template: string, r: Pick<SocialReview, "author" | "rating" | "text">): string =>
  template.replace(/\{rating\}/g, String(r.rating)).replace(/\{author\}/g, r.author).replace(/\{text\}/g, r.text).slice(0, 3000);

// ─── Social Intelligence ────────────────────────────────────────────────────

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export interface Insight { title: string; detail: string }
export interface Intelligence {
  sample: number;
  /** How the posts are spread: what you do, not how it performed. */
  days: { day: string; posts: number }[];
  hours: { hour: number; posts: number }[];
  types: { type: string; posts: number }[];
  hashtags: { tag: string; posts: number }[];
  topPosts: { id: string; caption: string; engagement: number }[];
  insights: Insight[];
}

/** Patterns in the published posts (when, what format, which hashtags) and, when results are recorded, the posts that got most engagement. Needs 5 posts to say anything. */
export function computeIntelligence(posts: readonly SocialPost[], results: readonly PostResult[]): Intelligence {
  const pub = posts.filter((p) => p.status === "published" && p.publishedAt !== null);
  const days = DAY_NAMES.map((day) => ({ day, posts: 0 }));
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, posts: 0 }));
  const types = new Map<string, number>();
  const tags = new Map<string, number>();
  for (const p of pub) {
    const d = new Date(p.publishedAt!);
    days[d.getUTCDay()].posts++; hours[d.getUTCHours()].posts++;
    types.set(p.type, (types.get(p.type) ?? 0) + 1);
    for (const t of new Set((p.caption.match(/#[\p{L}\p{N}_]{2,40}/gu) ?? []).map((x) => x.toLowerCase()))) tags.set(t, (tags.get(t) ?? 0) + 1);
  }
  const byPost = new Map(results.map((r) => [r.postId, r]));
  const topPosts = pub.flatMap((p) => { const r = byPost.get(p.id); return r ? [{ id: p.id, caption: p.caption.slice(0, 140), engagement: Math.max(r.likes + r.comments, r.engagement ?? 0) }] : []; }).sort((a, b) => b.engagement - a.engagement).slice(0, 5);

  const insights: Insight[] = [];
  if (pub.length >= 5) {
    const quiet = days.filter((d) => d.posts === 0).map((d) => d.day);
    if (quiet.length) insights.push({ title: "Days with no posts", detail: `You have not published on ${quiet.join(", ")}. If your audience is active then, try one slot there.` });
    const busiest = [...days].sort((a, b) => b.posts - a.posts)[0];
    insights.push({ title: "Your busiest day", detail: `${busiest.day} has ${busiest.posts} of your ${pub.length} published posts.` });
    const typeList = [...types.entries()].sort((a, b) => b[1] - a[1]);
    if (typeList.length === 1) insights.push({ title: "One format only", detail: `All your posts are "${typeList[0][0]}". Mixing in reels or carousels can show what your audience prefers.` });
    if (!tags.size) insights.push({ title: "No hashtags yet", detail: "None of your published captions use hashtags." });
    if (topPosts.length >= 3) insights.push({ title: "What worked best", detail: `Your top post has ${topPosts[0].engagement} likes and comments: "${topPosts[0].caption.slice(0, 80)}".` });
    else insights.push({ title: "Add results to learn more", detail: "Enter likes and comments for your published posts (Statistics) to see which ones worked best." });
  }
  return {
    sample: pub.length, days, hours: hours.filter((h) => h.posts > 0), types: [...types.entries()].map(([type, n]) => ({ type, posts: n })).sort((a, b) => b.posts - a.posts),
    hashtags: [...tags.entries()].map(([tag, n]) => ({ tag, posts: n })).sort((a, b) => b.posts - a.posts).slice(0, 10), topPosts, insights,
  };
}
