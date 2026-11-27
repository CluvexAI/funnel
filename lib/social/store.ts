// Social Media app: persistence, one document per workspace (.data/social-media-store.json for the agency, a separate file for each reseller).
// Everything here runs inside the signed-in account's workspace (ownerRoute), so a reseller reaches only their own brands, accounts and posts.
// Publishing in this version is the sandbox publisher: a due post is marked published inside Cluvex and nothing is sent to a social network.

import { ambientDoc } from "@/lib/workspace-context";
import { newId } from "@/lib/webinars/shared";
import type { AudienceProfile, InviteLink, PostTemplate, RecurringRule } from "./content";
import type { FollowerSnapshot, PostResult, RssFeed, ReviewRule, SocialCategory, SocialComment, SocialReview } from "./more";
import {
  LIMITS, cannotPost, canCancel, canDelete, canEdit, canPublishNow, canSchedule, cleanBrand, cleanPost, effectiveStatus, emptySocialDb, filterPosts, isPlatform, pagePosts, platformInfo, postDate,
  type AccountGroup, type Brand, type Page, type PlatformKey, type PostFilters, type PostInput, type SocialAccount, type SocialDb, type SocialPost,
} from "./shared";

/** The workspace document: the core collections plus the phase-2 ones (templates, recurring rules, audience profiles, invite links). */
export type Db = SocialDb & {
  templates: PostTemplate[]; recurring: RecurringRule[]; icps: AudienceProfile[]; invites: InviteLink[];
  comments: SocialComment[]; results: PostResult[]; followers: FollowerSnapshot[]; categories: SocialCategory[]; feeds: RssFeed[]; reviewRules: ReviewRule[]; reviews: SocialReview[];
};
const emptyDb = (): Db => ({ ...emptySocialDb(), templates: [], recurring: [], icps: [], invites: [], comments: [], results: [], followers: [], categories: [], feeds: [], reviewRules: [], reviews: [] });

const io = ambientDoc("social-media", "SOCIAL_MEDIA_STORE_PATH", "social-media-store.json");

export function readDb(): Db {
  try {
    const raw = io.read() as Partial<SocialDb> | null | undefined;
    if (!raw || typeof raw !== "object") return emptyDb();
    const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
    const r = raw as Partial<Db>;
    return { version: 1, brands: arr<Brand>(r.brands), accounts: arr<SocialAccount>(r.accounts).filter((a) => isPlatform(a.platform)), // an account of a removed platform (LinkedIn) is not shown
       groups: arr<AccountGroup>(r.groups), posts: arr<SocialPost>(r.posts), templates: arr<PostTemplate>(r.templates), recurring: arr<RecurringRule>(r.recurring), icps: arr<AudienceProfile>(r.icps), invites: arr<InviteLink>(r.invites),
      comments: arr<SocialComment>(r.comments), results: arr<PostResult>(r.results), followers: arr<FollowerSnapshot>(r.followers), categories: arr<SocialCategory>(r.categories), feeds: arr<RssFeed>(r.feeds), reviewRules: arr<ReviewRule>(r.reviewRules), reviews: arr<SocialReview>(r.reviews) };
  } catch { return emptyDb(); }
}

export function mutateDb<T>(fn: (db: Db) => T): T {
  const db = readDb();
  const before = JSON.stringify(db);
  const r = fn(db);
  if (JSON.stringify(db) !== before) io.write(db);
  return r;
}

const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
export type Result<T> = { ok: true; value: T } | { ok: false; error: string; status: 400 | 404 | 409 };
const fail = (error: string, status: 400 | 404 | 409 = 400): { ok: false; error: string; status: 400 | 404 | 409 } => ({ ok: false, error, status });

// ─── Brands ─────────────────────────────────────────────────────────────────

/** The workspace's brands. The first visit makes one called "My brand", so the app opens ready to use. */
export function listBrands(now = Date.now()): Brand[] {
  return copy(mutateDb((db) => {
    if (!db.brands.length) db.brands.push({ id: newId("br"), name: "My brand", website: "", industry: "", location: "", timezone: "UTC", createdAt: now });
    return db.brands;
  }));
}

export const getBrand = (id: string): Brand | null => copy(readDb().brands.find((b) => b.id === id) ?? null);

export function createBrand(input: unknown, now = Date.now()): Result<Brand> {
  const c = cleanBrand(input);
  if (!c.ok) return fail(c.error);
  return mutateDb((db) => {
    if (db.brands.length >= LIMITS.brands) return fail(`You can have up to ${LIMITS.brands} brands.`, 409);
    const brand: Brand = { id: newId("br"), createdAt: now, ...c.value };
    db.brands.push(brand);
    return { ok: true as const, value: copy(brand) };
  });
}

export function updateBrand(id: string, input: unknown): Result<Brand> {
  const c = cleanBrand(input);
  if (!c.ok) return fail(c.error);
  return mutateDb((db) => {
    const b = db.brands.find((x) => x.id === id);
    if (!b) return fail("Brand not found.", 404);
    Object.assign(b, c.value);
    return { ok: true as const, value: copy(b) };
  });
}

/** Deletes the brand with its accounts, groups and posts. The last brand cannot be deleted. */
export function deleteBrand(id: string): Result<true> {
  return mutateDb((db) => {
    if (!db.brands.some((b) => b.id === id)) return fail("Brand not found.", 404);
    if (db.brands.length <= 1) return fail("Keep at least one brand.", 409);
    db.brands = db.brands.filter((b) => b.id !== id);
    db.accounts = db.accounts.filter((a) => a.brandId !== id);
    db.groups = db.groups.filter((g) => g.brandId !== id);
    db.posts = db.posts.filter((p) => p.brandId !== id);
    for (const k of ["templates", "recurring", "icps", "invites", "comments", "results", "followers", "categories", "feeds", "reviewRules", "reviews"] as const) (db[k] as { brandId: string }[]) = (db[k] as { brandId: string }[]).filter((x) => x.brandId !== id);
    return { ok: true as const, value: true as const };
  });
}

const brandExists = (db: Db, id: string) => db.brands.some((b) => b.id === id);

// ─── Accounts ───────────────────────────────────────────────────────────────

export const listAccounts = (brandId: string): SocialAccount[] => copy(readDb().accounts.filter((a) => a.brandId === brandId));

/** Connects a sandbox account (a test account: nothing is sent to the platform). */
export function connectSandbox(brandId: string, platform: unknown, name: unknown, now = Date.now()): Result<SocialAccount> {
  if (!isPlatform(platform)) return fail("Choose a platform.");
  const label = typeof name === "string" ? name.trim().slice(0, LIMITS.name) : "";
  return mutateDb((db) => {
    if (!brandExists(db, brandId)) return fail("Brand not found.", 404);
    if (db.accounts.length >= LIMITS.accounts) return fail(`You can connect up to ${LIMITS.accounts} accounts.`, 409);
    const info = platformInfo(platform)!;
    const n = db.accounts.filter((a) => a.brandId === brandId && a.platform === platform).length + 1;
    const display = label || `Test ${info.label} ${n}`;
    const account: SocialAccount = {
      id: newId("sa"), brandId, platform: platform as PlatformKey, name: display, handle: `@${display.toLowerCase().replace(/[^a-z0-9]+/g, "") || "test"}`,
      type: info.accountType, status: "connected", mode: "sandbox", connectedAt: now, expiresAt: null, syncPosts: false,
    };
    db.accounts.push(account);
    return { ok: true as const, value: copy(account) };
  });
}

export function setSyncPosts(brandId: string, id: string, on: boolean): Result<SocialAccount> {
  return mutateDb((db) => {
    const a = db.accounts.find((x) => x.id === id && x.brandId === brandId);
    if (!a) return fail("Account not found.", 404);
    a.syncPosts = on;
    return { ok: true as const, value: copy(a) };
  });
}

/** Disconnects an account. It is taken off its groups and off scheduled posts; a post left with no account goes back to a draft. */
export function removeAccount(brandId: string, id: string, now = Date.now()): Result<true> {
  return mutateDb((db) => {
    if (!db.accounts.some((x) => x.id === id && x.brandId === brandId)) return fail("Account not found.", 404);
    db.accounts = db.accounts.filter((a) => a.id !== id);
    db.comments = db.comments.filter((c) => c.accountId !== id);
    db.followers = db.followers.filter((s) => s.accountId !== id);
    for (const g of db.groups) g.accountIds = g.accountIds.filter((x) => x !== id);
    for (const p of db.posts) {
      if (!p.accountIds.includes(id)) continue;
      p.accountIds = p.accountIds.filter((x) => x !== id);
      if (!p.accountIds.length && (p.status === "scheduled" || p.status === "pending_approval")) { p.status = "draft"; p.updatedAt = now; }
    }
    return { ok: true as const, value: true as const };
  });
}

// ─── Groups ─────────────────────────────────────────────────────────────────

export const listGroups = (brandId: string): AccountGroup[] => copy(readDb().groups.filter((g) => g.brandId === brandId));

function cleanGroup(db: Db, brandId: string, name: unknown, accountIds: unknown): Result<{ name: string; accountIds: string[] }> {
  const n = typeof name === "string" ? name.trim().slice(0, LIMITS.name) : "";
  if (!n) return fail("Give the group a name.");
  const own = new Set(db.accounts.filter((a) => a.brandId === brandId).map((a) => a.id));
  const ids = [...new Set((Array.isArray(accountIds) ? accountIds : []).filter((x): x is string => typeof x === "string"))];
  if (ids.some((id) => !own.has(id))) return fail("One of the accounts is not part of this brand.");
  return { ok: true, value: { name: n, accountIds: ids } };
}

export function createGroup(brandId: string, name: unknown, accountIds: unknown): Result<AccountGroup> {
  return mutateDb((db) => {
    if (!brandExists(db, brandId)) return fail("Brand not found.", 404);
    if (db.groups.length >= LIMITS.groups) return fail(`You can have up to ${LIMITS.groups} groups.`, 409);
    const c = cleanGroup(db, brandId, name, accountIds);
    if (!c.ok) return c;
    const g: AccountGroup = { id: newId("sg"), brandId, ...c.value };
    db.groups.push(g);
    return { ok: true as const, value: copy(g) };
  });
}

export function updateGroup(brandId: string, id: string, name: unknown, accountIds: unknown): Result<AccountGroup> {
  return mutateDb((db) => {
    const g = db.groups.find((x) => x.id === id && x.brandId === brandId);
    if (!g) return fail("Group not found.", 404);
    const c = cleanGroup(db, brandId, name, accountIds);
    if (!c.ok) return c;
    Object.assign(g, c.value);
    return { ok: true as const, value: copy(g) };
  });
}

export function deleteGroup(brandId: string, id: string): Result<true> {
  return mutateDb((db) => {
    if (!db.groups.some((x) => x.id === id && x.brandId === brandId)) return fail("Group not found.", 404);
    db.groups = db.groups.filter((g) => g.id !== id);
    return { ok: true as const, value: true as const };
  });
}

// ─── Posts ──────────────────────────────────────────────────────────────────

export function listPosts(brandId: string, filters: PostFilters, page: Page) {
  const db = readDb();
  const posts = db.posts.filter((p) => p.brandId === brandId);
  return copy(pagePosts(filterPosts(posts, db.accounts.filter((a) => a.brandId === brandId), filters), page));
}

/** Every match of a filter (up to 500), newest first, for the calendar. */
export function listPostsAll(brandId: string, filters: PostFilters, cap = 500): SocialPost[] {
  const db = readDb();
  const posts = db.posts.filter((p) => p.brandId === brandId);
  return copy(filterPosts(posts, db.accounts.filter((a) => a.brandId === brandId), filters)).sort((a, b) => postDate(b) - postDate(a)).slice(0, cap);
}

export const getPost = (brandId: string, id: string): SocialPost | null => copy(readDb().posts.find((p) => p.id === id && p.brandId === brandId) ?? null);

const own = (db: Db, brandId: string) => db.accounts.filter((a) => a.brandId === brandId);

/** A new post. With a date and accounts it is scheduled; without, a draft. `submit` asks for approval instead. */
export function createPost(brandId: string, input: PostInput & { submit?: unknown }, now = Date.now()): Result<SocialPost> {
  return mutateDb((db) => {
    if (!brandExists(db, brandId)) return fail("Brand not found.", 404);
    if (db.posts.length >= LIMITS.posts) return fail("This workspace has reached the limit of saved posts.", 409);
    const c = cleanPost(input, own(db, brandId));
    if (!c.ok) return fail(c.error);
    const ready = c.value.accountIds.length > 0 && c.value.scheduledAt !== null;
    if (ready || input.submit === true) {
      for (const id of c.value.accountIds) { const a = db.accounts.find((x) => x.id === id); const why = a ? cannotPost(a, c.value) : ""; if (why) return fail(why); }
    }
    if (input.submit === true && !c.value.accountIds.length) return fail("Choose at least one account before asking for approval.");
    const post: SocialPost = {
      id: newId("sp"), brandId, ...c.value, status: input.submit === true ? "pending_approval" : ready ? "scheduled" : "draft",
      publishedAt: null, source: "manual", error: "", createdAt: now, updatedAt: now,
    };
    db.posts.push(post);
    return { ok: true as const, value: copy(post) };
  });
}

export function updatePost(brandId: string, id: string, input: PostInput, now = Date.now()): Result<SocialPost> {
  return mutateDb((db) => {
    const p = db.posts.find((x) => x.id === id && x.brandId === brandId);
    if (!p) return fail("Post not found.", 404);
    if (!canEdit(p.status)) return fail(p.status === "published" ? "A published post cannot be edited." : "This post is being published. Try again in a moment.", 409);
    const c = cleanPost({ caption: input.caption ?? p.caption, link: input.link ?? p.link, mediaUrls: input.mediaUrls ?? p.mediaUrls, type: input.type ?? p.type, variants: input.variants ?? p.variants, firstComment: input.firstComment ?? p.firstComment, accountIds: input.accountIds ?? p.accountIds, scheduledAt: input.scheduledAt === undefined ? p.scheduledAt : input.scheduledAt }, own(db, brandId));
    if (!c.ok) return fail(c.error);
    Object.assign(p, c.value, { updatedAt: now });
    if (p.status === "scheduled" && (!p.accountIds.length || p.scheduledAt === null)) p.status = "draft";
    return { ok: true as const, value: copy(p) };
  });
}

export function deletePost(brandId: string, id: string): Result<true> {
  return mutateDb((db) => {
    const p = db.posts.find((x) => x.id === id && x.brandId === brandId);
    if (!p) return fail("Post not found.", 404);
    if (!canDelete(p.status)) return fail("This post is being published. Try again in a moment.", 409);
    db.posts = db.posts.filter((x) => x !== p);
    db.results = db.results.filter((r) => r.postId !== id);
    return { ok: true as const, value: true as const };
  });
}

/** Puts a post in the queue for a date (in the future or now). */
export function schedulePost(brandId: string, id: string, when: unknown, now = Date.now()): Result<SocialPost> {
  return mutateDb((db) => {
    const p = db.posts.find((x) => x.id === id && x.brandId === brandId);
    if (!p) return fail("Post not found.", 404);
    if (!canSchedule(p.status) && p.status !== "scheduled") return fail("This post cannot be scheduled now.", 409);
    const c = cleanPost({ ...p, scheduledAt: when }, own(db, brandId));
    if (!c.ok) return fail(c.error);
    if (!c.value.accountIds.length) return fail("Choose at least one account first.");
    if (c.value.scheduledAt === null) return fail("Choose a date and time.");
    for (const id of c.value.accountIds) { const a = db.accounts.find((x) => x.id === id); const why = a ? cannotPost(a, c.value) : ""; if (why) return fail(why); }
    Object.assign(p, c.value, { status: "scheduled", error: "", updatedAt: now });
    return { ok: true as const, value: copy(p) };
  });
}

export function cancelPost(brandId: string, id: string, now = Date.now()): Result<SocialPost> {
  return mutateDb((db) => {
    const p = db.posts.find((x) => x.id === id && x.brandId === brandId);
    if (!p) return fail("Post not found.", 404);
    if (!canCancel(p.status)) return fail("Only a scheduled post can be cancelled.", 409);
    p.status = "cancelled"; p.updatedAt = now;
    return { ok: true as const, value: copy(p) };
  });
}

export function duplicatePost(brandId: string, id: string, now = Date.now()): Result<SocialPost> {
  return mutateDb((db) => {
    const p = db.posts.find((x) => x.id === id && x.brandId === brandId);
    if (!p) return fail("Post not found.", 404);
    if (db.posts.length >= LIMITS.posts) return fail("This workspace has reached the limit of saved posts.", 409);
    const live = new Set(db.accounts.map((a) => a.id));
    const copyPost: SocialPost = { ...copy(p), id: newId("sp"), status: "draft", scheduledAt: null, publishedAt: null, error: "", accountIds: p.accountIds.filter((x) => live.has(x)), createdAt: now, updatedAt: now };
    db.posts.push(copyPost);
    return { ok: true as const, value: copy(copyPost) };
  });
}

// ─── Publishing (sandbox) ───────────────────────────────────────────────────

/** Why this post cannot go out right now, or "" when it can. Every account must still be connected. */
function blocker(db: Db, p: SocialPost, now: number): string {
  if (!p.accountIds.length) return "No account is selected.";
  for (const id of p.accountIds) {
    const a = db.accounts.find((x) => x.id === id);
    if (!a) return "An account of this post was disconnected.";
    if (effectiveStatus(a, now) !== "connected") return `${a.name} needs to be reconnected.`;
  }
  return "";
}

/** Publishes the post (sandbox). Returns whether it went out; otherwise it is failed, with the reason. */
function publish(db: Db, p: SocialPost, now: number): boolean {
  const why = blocker(db, p, now);
  if (why) { p.status = "failed"; p.error = why; p.updatedAt = now; return false; }
  p.status = "published"; p.publishedAt = now; p.error = ""; p.updatedAt = now;
  return true;
}

/** True when a post goes to at least one real (not test) account: those are sent by lib/social/publish.ts, never marked published here. */
export const postHasRealAccount = (db: Db, p: Pick<SocialPost, "accountIds">): boolean => p.accountIds.some((id) => db.accounts.find((a) => a.id === id)?.mode !== undefined && db.accounts.find((a) => a.id === id)?.mode !== "sandbox");

export function publishNow(brandId: string, id: string, now = Date.now()): Result<SocialPost> {
  return mutateDb((db) => {
    const p = db.posts.find((x) => x.id === id && x.brandId === brandId);
    if (!p) return fail("Post not found.", 404);
    if (!canPublishNow(p.status)) return fail("This post cannot be published now.", 409);
    if (postHasRealAccount(db, p)) return fail("This post goes to a real account: it is sent by the publishing pipeline.", 409);
    publish(db, p, now);
    return { ok: true as const, value: copy(p) };
  });
}

/** The cron pass for this workspace: scheduled posts whose time has come are published (or failed, with the reason). */
export function runDuePosts(now = Date.now()): { published: number; failed: number } {
  return mutateDb((db) => {
    let published = 0, failed = 0;
    for (const p of db.posts) {
      if (p.status !== "scheduled" || p.scheduledAt === null || p.scheduledAt > now) continue;
      if (postHasRealAccount(db, p)) continue; // real accounts are handled by runDuePostsAsync
      if (publish(db, p, now)) published++; else failed++;
    }
    return { published, failed };
  });
}

/** Adds what the AI employee built a post from. */
export function attachPostMeta(brandId: string, postId: string, meta: NonNullable<SocialPost["meta"]>): Result<SocialPost> {
  return mutateDb((db) => {
    const p = db.posts.find((x) => x.id === postId && x.brandId === brandId);
    if (!p) return fail("Post not found.", 404);
    p.meta = meta; p.source = "ai";
    return { ok: true as const, value: copy(p) };
  });
}
