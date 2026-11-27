// Social Media app, phase 3: the workspace store for comments, results, category queues, RSS feeds, review rules and Social Intelligence.
// Same rules as store.ts: everything runs inside the signed-in account's workspace. Comments, results and reviews are added by hand on TEST accounts for now (and marked so);
// real connections will fill the same records.

import { safeFetchText } from "@/lib/net/safe-fetch";
import { newId } from "@/lib/webinars/shared";
import {
  LIMITS3, cleanCategory, cleanComment, cleanFeed, cleanResult, cleanReview, cleanReviewRule, computeIntelligence, feedCaption, feedDue, filterComments, nextFreeSlot, parseFeed, reviewCaption, totalResults,
  type CommentFilters, type FollowerSnapshot, type Intelligence, type PostResult, type ResultTotals, type RssFeed, type ReviewRule, type SocialCategory, type SocialComment, type SocialReview,
} from "./more";
import type { PostType, SocialPost } from "./shared";
import { mutateDb, readDb, type Db, type Result } from "./store";

const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const fail = (error: string, status: 400 | 404 | 409 = 400): { ok: false; error: string; status: 400 | 404 | 409 } => ({ ok: false, error, status });
const brandExists = (db: Db, id: string) => db.brands.some((b) => b.id === id);
const ownAccounts = (db: Db, brandId: string) => db.accounts.filter((a) => a.brandId === brandId);

// ─── Comments ───────────────────────────────────────────────────────────────

export function listComments(brandId: string, filters: CommentFilters, page = 1, pageSize = 25): { items: SocialComment[]; total: number; unread: number; page: number; pages: number } {
  const db = readDb();
  const all = filterComments(db.comments.filter((c) => c.brandId === brandId), filters);
  const pages = Math.max(1, Math.ceil(all.length / pageSize));
  const n = Math.min(Math.max(1, Math.floor(page) || 1), pages);
  return copy({ items: all.slice((n - 1) * pageSize, n * pageSize), total: all.length, unread: all.filter((c) => c.readAt === null).length, page: n, pages });
}

/** Adds a comment by hand on a test account (real connections will sync their own). */
export function addComment(brandId: string, accountId: string, input: unknown, postId?: string, now = Date.now()): Result<SocialComment> {
  const c = cleanComment(input);
  if (!c.ok) return fail(c.error);
  return mutateDb((db) => {
    const a = ownAccounts(db, brandId).find((x) => x.id === accountId);
    if (!a) return fail("Account not found.", 404);
    if (db.comments.length >= LIMITS3.comments) return fail("The comment inbox is full. Delete some comments first.", 409);
    const own = postId && db.posts.some((p) => p.id === postId && p.brandId === brandId) ? postId : null;
    const comment: SocialComment = { id: newId("sc"), brandId, accountId, platform: a.platform, postId: own, ...c.value, createdAt: now, readAt: null, repliedAt: null, reply: "", source: "test" };
    db.comments.push(comment);
    return { ok: true as const, value: copy(comment) };
  });
}

export function markRead(brandId: string, ids: string[] | "all", now = Date.now()): Result<{ changed: number }> {
  return mutateDb((db) => {
    let changed = 0;
    for (const c of db.comments) {
      if (c.brandId !== brandId || c.readAt !== null) continue;
      if (ids !== "all" && !ids.includes(c.id)) continue;
      c.readAt = now; changed++;
    }
    return { ok: true as const, value: { changed } };
  });
}

/** Saves the reply. For a test account it stays in Cluvex; real connections will send it to the platform. */
export function replyToComment(brandId: string, id: string, reply: unknown, now = Date.now()): Result<SocialComment> {
  const text = typeof reply === "string" ? reply.trim().slice(0, LIMITS3.replyChars) : "";
  if (!text) return fail("Write a reply.");
  return mutateDb((db) => {
    const c = db.comments.find((x) => x.id === id && x.brandId === brandId);
    if (!c) return fail("Comment not found.", 404);
    c.reply = text; c.repliedAt = now; c.readAt ??= now;
    return { ok: true as const, value: copy(c) };
  });
}

export function deleteComment(brandId: string, id: string): Result<true> {
  return mutateDb((db) => {
    if (!db.comments.some((x) => x.id === id && x.brandId === brandId)) return fail("Comment not found.", 404);
    db.comments = db.comments.filter((c) => c.id !== id);
    return { ok: true as const, value: true as const };
  });
}

// ─── Results (likes, comments, impressions) and followers ───────────────────

/** Records the results of a published post, by hand. */
export function recordResult(brandId: string, postId: string, input: unknown, now = Date.now()): Result<PostResult> {
  const c = cleanResult(input);
  if (!c.ok) return fail(c.error);
  return mutateDb((db) => {
    const p = db.posts.find((x) => x.id === postId && x.brandId === brandId);
    if (!p) return fail("Post not found.", 404);
    if (p.status !== "published") return fail("Results can be entered for a published post.", 409);
    let r = db.results.find((x) => x.postId === postId);
    if (!r) { r = { postId, brandId, likes: 0, comments: 0, impressions: 0, updatedAt: now, source: "manual" }; db.results.push(r); }
    Object.assign(r, c.value, { updatedAt: now });
    return { ok: true as const, value: copy(r) };
  });
}

export const listResults = (brandId: string): PostResult[] => copy(readDb().results.filter((r) => r.brandId === brandId));

export function recordFollowers(brandId: string, accountId: string, followers: unknown, now = Date.now()): Result<FollowerSnapshot> {
  const n = typeof followers === "number" ? followers : Number(followers);
  if (!Number.isInteger(n) || n < 0 || n > 1_000_000_000) return fail("Enter a whole number, zero or more.");
  return mutateDb((db) => {
    if (!ownAccounts(db, brandId).some((a) => a.id === accountId)) return fail("Account not found.", 404);
    const day = Math.floor(now / 86_400_000) * 86_400_000;
    let s = db.followers.find((x) => x.accountId === accountId && x.day === day);
    if (!s) { s = { accountId, brandId, day, followers: n, source: "manual" }; db.followers.push(s); } else s.followers = n;
    const mine = db.followers.filter((x) => x.accountId === accountId).sort((a, b) => a.day - b.day);
    if (mine.length > LIMITS3.followerDays) db.followers = db.followers.filter((x) => !(x.accountId === accountId && mine.slice(0, mine.length - LIMITS3.followerDays).includes(x)));
    return { ok: true as const, value: copy(s) };
  });
}

export function resultTotals(brandId: string, from: number, to: number, accountIds: string[]): { current: ResultTotals; previous: ResultTotals } {
  const db = readDb();
  const posts = db.posts.filter((p) => p.brandId === brandId);
  const results = db.results.filter((r) => r.brandId === brandId);
  const snaps = db.followers.filter((s) => s.brandId === brandId);
  const len = Math.max(1, to - from);
  return copy({ current: totalResults(posts, results, snaps, from, to, accountIds), previous: totalResults(posts, results, snaps, from - len - 1, from - 1, accountIds) });
}

// ─── Category queue ─────────────────────────────────────────────────────────

export const listCategories = (brandId: string): SocialCategory[] => copy(readDb().categories.filter((c) => c.brandId === brandId));

export function createCategory(brandId: string, input: unknown, now = Date.now()): Result<SocialCategory> {
  const c = cleanCategory(input);
  if (!c.ok) return fail(c.error);
  return mutateDb((db) => {
    if (!brandExists(db, brandId)) return fail("Brand not found.", 404);
    if (db.categories.filter((x) => x.brandId === brandId).length >= LIMITS3.categories) return fail(`You can have up to ${LIMITS3.categories} categories.`, 409);
    const cat: SocialCategory = { id: newId("cg"), brandId, createdAt: now, ...c.value };
    db.categories.push(cat);
    return { ok: true as const, value: copy(cat) };
  });
}

export function deleteCategory(brandId: string, id: string): Result<true> {
  return mutateDb((db) => {
    if (!db.categories.some((x) => x.id === id && x.brandId === brandId)) return fail("Category not found.", 404);
    db.categories = db.categories.filter((c) => c.id !== id);
    for (const p of db.posts) if (p.categoryId === id) delete p.categoryId; // the posts stay, out of the queue's rules
    return { ok: true as const, value: true as const };
  });
}

/** The queue's times already in use: its posts that have not gone out. */
const queued = (db: Db, categoryId: string, exceptPostId = ""): number[] => db.posts.filter((p) => p.id !== exceptPostId && p.categoryId === categoryId && p.status === "scheduled" && p.scheduledAt !== null).map((p) => p.scheduledAt!);

/** Puts a post in the category's queue: it gets the next free slot and is scheduled. The post needs accounts. */
export function queuePost(brandId: string, postId: string, categoryId: string, now = Date.now()): Result<SocialPost> {
  return mutateDb((db) => {
    const p = db.posts.find((x) => x.id === postId && x.brandId === brandId);
    const cat = db.categories.find((x) => x.id === categoryId && x.brandId === brandId);
    if (!p) return fail("Post not found.", 404);
    if (!cat) return fail("Category not found.", 404);
    if (!(["draft", "cancelled", "failed", "scheduled", "pending_approval"] as string[]).includes(p.status)) return fail("This post cannot be queued now.", 409);
    if (!p.accountIds.length) return fail("Choose at least one account for the post first.");
    const when = nextFreeSlot(cat, queued(db, cat.id, p.id), now);
    if (when === null) return fail("This category has no free time slot in the next 12 weeks.", 409);
    p.categoryId = cat.id; p.scheduledAt = when; p.status = "scheduled"; p.error = ""; p.updatedAt = now;
    return { ok: true as const, value: copy(p) };
  });
}

/** Evergreen categories: a published post is queued again at the next free slot (once per post). Returns how many were queued. */
export function runRecycle(now = Date.now()): number {
  return mutateDb((db) => {
    let n = 0;
    for (const p of [...db.posts]) {
      if (p.status !== "published" || p.recycled || !p.categoryId) continue;
      const cat = db.categories.find((c) => c.id === p.categoryId);
      if (!cat?.recycle) continue;
      const live = new Set(ownAccounts(db, p.brandId).map((a) => a.id));
      const ids = p.accountIds.filter((x) => live.has(x));
      const when = nextFreeSlot(cat, queued(db, cat.id), now);
      p.recycled = true;
      if (!ids.length || when === null) continue;
      db.posts.push({ ...copy(p), id: newId("sp"), status: "scheduled", scheduledAt: when, publishedAt: null, accountIds: ids, error: "", recycled: false, source: "manual", createdAt: now, updatedAt: now });
      n++;
    }
    return n;
  });
}

// ─── RSS ────────────────────────────────────────────────────────────────────

export const listFeeds = (brandId: string): RssFeed[] => copy(readDb().feeds.filter((f) => f.brandId === brandId));

export function createFeed(brandId: string, input: unknown, now = Date.now()): Result<RssFeed> {
  return mutateDb((db) => {
    if (!brandExists(db, brandId)) return fail("Brand not found.", 404);
    const c = cleanFeed(input, ownAccounts(db, brandId));
    if (!c.ok) return fail(c.error);
    if (db.feeds.filter((f) => f.brandId === brandId).length >= LIMITS3.feeds) return fail(`You can have up to ${LIMITS3.feeds} feeds.`, 409);
    const feed: RssFeed = { id: newId("rf"), brandId, ...c.value, status: "active", lastCheckedAt: null, lastError: "", seen: [], created: 0, createdAt: now };
    db.feeds.push(feed);
    return { ok: true as const, value: copy(feed) };
  });
}

export function setFeedStatus(brandId: string, id: string, status: "active" | "paused"): Result<RssFeed> {
  return mutateDb((db) => {
    const f = db.feeds.find((x) => x.id === id && x.brandId === brandId);
    if (!f) return fail("Feed not found.", 404);
    f.status = status;
    return { ok: true as const, value: copy(f) };
  });
}

export function deleteFeed(brandId: string, id: string): Result<true> {
  return mutateDb((db) => {
    if (!db.feeds.some((x) => x.id === id && x.brandId === brandId)) return fail("Feed not found.", 404);
    db.feeds = db.feeds.filter((f) => f.id !== id);
    return { ok: true as const, value: true as const };
  });
}

export type FeedFetcher = (url: string) => Promise<string>;
/** The real fetcher: public addresses only, redirects re-checked, 10 seconds, 1.5 MB. */
export const fetchFeedText: FeedFetcher = async (url) => (await safeFetchText(url, { timeoutMs: 10_000, maxBytes: 1_500_000, accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5", userAgent: "CluvexFeedBot/1.0" })).body;

/**
 * Checks one feed now: new items (by GUID) become posts waiting for approval, at most five a time, newest first. Never published without approval.
 * The first check only remembers what is already in the feed, so a new feed does not flood the planner with old items.
 */
export async function checkFeed(brandId: string, id: string, fetcher: FeedFetcher = fetchFeedText, now = Date.now()): Promise<Result<{ created: number }>> {
  const feed = readDb().feeds.find((f) => f.id === id && f.brandId === brandId);
  if (!feed) return fail("Feed not found.", 404);
  let items: ReturnType<typeof parseFeed> = [];
  let error = "";
  try {
    items = parseFeed(await fetcher(feed.url));
    if (!items.length) error = "No posts found in this feed.";
  } catch (e) { error = e instanceof Error && e.message ? "The feed could not be read: " + e.message.slice(0, 120) : "The feed could not be read."; }
  return mutateDb((db) => {
    const f = db.feeds.find((x) => x.id === id && x.brandId === brandId);
    if (!f) return fail("Feed not found.", 404);
    f.lastCheckedAt = now; f.lastError = error;
    if (error) return { ok: true as const, value: { created: 0 } };
    const first = f.seen.length === 0 && f.created === 0;
    const fresh = items.filter((i) => !f.seen.includes(i.guid));
    const make = first ? [] : fresh.slice(0, LIMITS3.perRun);
    const live = new Set(ownAccounts(db, brandId).map((a) => a.id));
    const ids = f.accountIds.filter((x) => live.has(x));
    let created = 0;
    for (const i of ids.length ? make : []) {
      db.posts.push({ id: newId("sp"), brandId, caption: feedCaption(i).slice(0, 3000), link: i.link, mediaUrls: [], type: "native" as PostType, status: "pending_approval", accountIds: ids, scheduledAt: null, publishedAt: null, source: "rss", error: "", createdAt: now, updatedAt: now });
      created++;
    }
    f.seen = [...(first ? items : make).map((i) => i.guid), ...f.seen].slice(0, LIMITS3.seen);
    f.created += created;
    return { ok: true as const, value: { created } };
  });
}

/** The cron pass: every due active feed of this workspace is checked. */
export async function runFeeds(now = Date.now(), fetcher: FeedFetcher = fetchFeedText): Promise<{ checked: number; created: number }> {
  const due = readDb().feeds.filter((f) => feedDue(f, now));
  let created = 0;
  for (const f of due) { const r = await checkFeed(f.brandId, f.id, fetcher, now); if (r.ok) created += r.value.created; }
  return { checked: due.length, created };
}

// ─── Reviews → posts ────────────────────────────────────────────────────────

export const listReviewRules = (brandId: string): ReviewRule[] => copy(readDb().reviewRules.filter((r) => r.brandId === brandId));
export const listReviews = (brandId: string): SocialReview[] => copy(readDb().reviews.filter((r) => r.brandId === brandId)).sort((a, b) => b.createdAt - a.createdAt);

export function createReviewRule(brandId: string, input: unknown, now = Date.now()): Result<ReviewRule> {
  return mutateDb((db) => {
    if (!brandExists(db, brandId)) return fail("Brand not found.", 404);
    const c = cleanReviewRule(input, ownAccounts(db, brandId));
    if (!c.ok) return fail(c.error);
    if (db.reviewRules.filter((r) => r.brandId === brandId).length >= LIMITS3.rules) return fail(`You can have up to ${LIMITS3.rules} review rules.`, 409);
    const rule: ReviewRule = { id: newId("rr"), brandId, ...c.value, status: "active", createdAt: now };
    db.reviewRules.push(rule);
    makeReviewPosts(db, brandId, now); // reviews that already qualify are turned into posts to approve
    return { ok: true as const, value: copy(rule) };
  });
}

export function setReviewRuleStatus(brandId: string, id: string, status: "active" | "paused"): Result<ReviewRule> {
  return mutateDb((db) => {
    const r = db.reviewRules.find((x) => x.id === id && x.brandId === brandId);
    if (!r) return fail("Rule not found.", 404);
    r.status = status;
    return { ok: true as const, value: copy(r) };
  });
}

export function deleteReviewRule(brandId: string, id: string): Result<true> {
  return mutateDb((db) => {
    if (!db.reviewRules.some((x) => x.id === id && x.brandId === brandId)) return fail("Rule not found.", 404);
    db.reviewRules = db.reviewRules.filter((r) => r.id !== id);
    return { ok: true as const, value: true as const };
  });
}

/** Adds a review by hand (for trying the rules out). Real connections will bring the brand's own Google and Facebook reviews. */
export function addReview(brandId: string, input: unknown, now = Date.now()): Result<SocialReview> {
  const c = cleanReview(input);
  if (!c.ok) return fail(c.error);
  return mutateDb((db) => {
    if (!brandExists(db, brandId)) return fail("Brand not found.", 404);
    if (db.reviews.length >= LIMITS3.reviews) return fail("Too many saved reviews. Delete some first.", 409);
    const review: SocialReview = { id: newId("rv"), brandId, source: "test", ...c.value, createdAt: now, used: false };
    db.reviews.push(review);
    makeReviewPosts(db, brandId, now);
    return { ok: true as const, value: copy(review) };
  });
}

/** Turns unused reviews that meet an active rule's minimum rating into posts waiting for approval (never auto-published). Each review is used once. */
function makeReviewPosts(db: Db, brandId: string, now: number): number {
  let n = 0;
  const rules = db.reviewRules.filter((r) => r.brandId === brandId && r.status === "active");
  const live = new Set(ownAccounts(db, brandId).map((a) => a.id));
  for (const review of db.reviews) {
    if (review.brandId !== brandId || review.used) continue;
    const rule = rules.find((r) => review.rating >= r.minRating);
    if (!rule) continue;
    const ids = rule.accountIds.filter((x) => live.has(x));
    if (!ids.length) continue;
    db.posts.push({ id: newId("sp"), brandId, caption: reviewCaption(rule.template, review), link: "", mediaUrls: [], type: "native", status: "pending_approval", accountIds: ids, scheduledAt: null, publishedAt: null, source: "review", error: "", createdAt: now, updatedAt: now });
    review.used = true; n++;
  }
  return n;
}

/** The cron pass (and after a rule is made): reviews that now qualify become posts to approve. */
export function runReviews(now = Date.now()): number {
  return mutateDb((db) => db.brands.reduce((n, b) => n + makeReviewPosts(db, b.id, now), 0));
}

// ─── Social Intelligence ────────────────────────────────────────────────────

export function intelligence(brandId: string): Intelligence {
  const db = readDb();
  return computeIntelligence(db.posts.filter((p) => p.brandId === brandId), db.results.filter((r) => r.brandId === brandId));
}
