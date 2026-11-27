// Social Media app: the shared types and the pure rules (platforms, statuses, validation, filtering, paging, token validity). No storage, no network, no React.
// The store keeps one document per workspace (lib/social/store.ts); a reseller's brands, accounts and posts never meet another's.

export type PlatformKey = "facebook" | "instagram" | "gbp" | "threads" | "bluesky" | "youtube" | "pinterest" | "tiktok";

export interface PlatformInfo {
  key: PlatformKey;
  label: string;
  color: string;
  /** Characters a caption may have on this platform (the strictest limit wins when one post goes to several). */
  maxCaption: number;
  /** Account kinds shown in the accounts table. */
  accountType: "Page" | "Professional" | "Location" | "Profile" | "Board" | "Channel";
  /** What Cluvex can do once an account is connected. Only what is really built is true: the screens never promise more. */
  publish: boolean;
  /** Pulling in the comments of the account's posts. */
  comments: boolean;
  /** Pulling in likes, comments and impressions (and followers). */
  insights: boolean;
  /** A post to this platform must carry an image or a video. */
  needsMedia?: boolean;
}

export const PLATFORMS: readonly PlatformInfo[] = [
  { key: "facebook", label: "Facebook", color: "#1877F2", maxCaption: 63206, accountType: "Page", publish: true, comments: true, insights: true },
  { key: "instagram", label: "Instagram", color: "#E4405F", maxCaption: 2200, accountType: "Professional", publish: true, comments: true, insights: true, needsMedia: true },
  { key: "gbp", label: "Google Business Profile", color: "#4285F4", maxCaption: 1500, accountType: "Location", publish: true, comments: false, insights: true },
  { key: "tiktok", label: "TikTok", color: "#69C9D0", maxCaption: 2200, accountType: "Profile", publish: false, comments: false, insights: false, needsMedia: true },
  { key: "youtube", label: "YouTube", color: "#FF0000", maxCaption: 5000, accountType: "Channel", publish: true, comments: false, insights: false, needsMedia: true },
  { key: "pinterest", label: "Pinterest", color: "#E60023", maxCaption: 500, accountType: "Board", publish: true, comments: false, insights: false, needsMedia: true },
  { key: "threads", label: "Threads", color: "#9CA3AF", maxCaption: 500, accountType: "Profile", publish: true, comments: false, insights: false },
  { key: "bluesky", label: "Bluesky", color: "#0085FF", maxCaption: 300, accountType: "Profile", publish: true, comments: true, insights: true },
];

export const platformInfo = (k: string): PlatformInfo | undefined => PLATFORMS.find((p) => p.key === k);
export const isPlatform = (k: unknown): k is PlatformKey => typeof k === "string" && PLATFORMS.some((p) => p.key === k);

export type PostStatus = "draft" | "pending_approval" | "scheduled" | "publishing" | "published" | "failed" | "cancelled";
export const POST_STATUSES: readonly PostStatus[] = ["draft", "pending_approval", "scheduled", "publishing", "published", "failed", "cancelled"];
export type PostType = "native" | "reel" | "story" | "carousel" | "short" | "imported";
export const POST_TYPES: readonly PostType[] = ["native", "reel", "story", "carousel", "short", "imported"];
export type PostSource = "manual" | "csv" | "recurring" | "review" | "rss" | "imported" | "ai";

export interface Brand { id: string; name: string; website: string; industry: string; location: string; timezone: string; createdAt: number; /** The first-run wizard was finished or skipped. */ setupDone?: boolean }

export type AccountStatus = "connected" | "expired" | "error";
export interface SocialAccount {
  id: string;
  brandId: string;
  platform: PlatformKey;
  name: string;
  handle: string;
  type: PlatformInfo["accountType"];
  status: AccountStatus;
  /** "sandbox": a test account (posts are kept in Cluvex and nothing is sent). "oauth": signed in with the platform. "app-password": Bluesky. */
  mode: "sandbox" | "oauth" | "app-password";
  /** The id on the platform (Page id, Instagram user id, Business Profile location, channel, board...). Empty for a test account. */
  externalId?: string;
  /** SERVER SIDE ONLY: the access token, encrypted at rest. Never part of what the browser receives (see publicAccount). */
  encryptedToken?: string;
  /** SERVER SIDE ONLY: platform extras. A refresh token, if any, is stored encrypted under `refresh`. */
  extra?: Record<string, unknown>;
  scopes?: string;
  /** Why the platform last refused this account (for the Reconnect state), in plain words. */
  healthReason?: string;
  connectedAt: number;
  /** When the platform's access token stops working (null: does not expire). */
  expiresAt: number | null;
  syncPosts: boolean;
}

export interface AccountGroup { id: string; brandId: string; name: string; accountIds: string[] }

export interface SocialPost {
  id: string;
  brandId: string;
  caption: string;
  link: string;
  mediaUrls: string[];
  type: PostType;
  status: PostStatus;
  accountIds: string[];
  /** When it goes out (ms), or null for a draft. */
  scheduledAt: number | null;
  publishedAt: number | null;
  source: PostSource;
  /** Made by the Social Media AI Employee: the audience, the idea, the hook and the scores it was built from (for the explain panel and for learning from the results). */
  meta?: { icpId: string; opportunityId: string; candidateId: string; hookType: string; format: string; predictedPotential: number; toneScore: number; critiqueTotal: number };
  /** "Customize for each channel": a different caption for a platform. A platform without one uses `caption`. */
  variants?: Partial<Record<PlatformKey, string>>;
  /** A first comment added under the post right after it is published (Facebook, Instagram, Bluesky). */
  firstComment?: string;
  /** What happened on each account the last time it was published: the id and link on the platform, or why it failed. */
  deliveries?: { accountId: string; ok: boolean; externalId?: string; permalink?: string; error?: string }[];
  /** The bulk upload or recurring rule that made it (so an import can be undone). */
  batchId?: string;
  /** The category queue it was placed in, and whether a copy was already queued again (evergreen categories). */
  categoryId?: string;
  recycled?: boolean;
  /** Why it failed, in plain words. */
  error: string;
  createdAt: number;
  updatedAt: number;
}

export interface SocialDb { version: 1; brands: Brand[]; accounts: SocialAccount[]; groups: AccountGroup[]; posts: SocialPost[] }
export const emptySocialDb = (): SocialDb => ({ version: 1, brands: [], accounts: [], groups: [], posts: [] });

export const LIMITS = { brands: 50, accounts: 100, groups: 50, posts: 20000, mediaPerPost: 10, caption: 63206, name: 100, url: 2000 } as const;

// ─── Validation ─────────────────────────────────────────────────────────────

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** A web address the post may carry: http(s) only, no sign-in details. Returns "" when it is not one. */
export function cleanUrl(v: unknown): string {
  const s = str(v, LIMITS.url);
  if (!s) return "";
  try {
    const u = new URL(s);
    return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password ? u.toString() : "";
  } catch { return ""; }
}

export function cleanBrand(input: unknown): { ok: true; value: Omit<Brand, "id" | "createdAt"> } | { ok: false; error: string } {
  const b = (input ?? {}) as Record<string, unknown>;
  const name = str(b.name, LIMITS.name);
  if (!name) return { ok: false, error: "Give the brand a name." };
  const tz = str(b.timezone, 60) || "UTC";
  try { new Intl.DateTimeFormat("en", { timeZone: tz }); } catch { return { ok: false, error: "That time zone is not known." }; }
  return { ok: true, value: { name, website: cleanUrl(b.website), industry: str(b.industry, 200), location: str(b.location, 200), timezone: tz } };
}

export interface PostInput { caption?: unknown; link?: unknown; mediaUrls?: unknown; type?: unknown; accountIds?: unknown; scheduledAt?: unknown; variants?: unknown; firstComment?: unknown }

export type PostCheck = { ok: true; value: { caption: string; link: string; mediaUrls: string[]; type: PostType; accountIds: string[]; scheduledAt: number | null; variants: Partial<Record<PlatformKey, string>>; firstComment: string } } | { ok: false; error: string };

/** Checks a post the person typed, against the accounts it goes to. `accounts` are the brand's accounts. */
export function cleanPost(input: PostInput, accounts: readonly SocialAccount[]): PostCheck {
  const caption = str(input.caption, LIMITS.caption);
  const link = cleanUrl(input.link);
  const variants: Partial<Record<PlatformKey, string>> = {};
  if (input.variants && typeof input.variants === "object") {
    for (const [k, v] of Object.entries(input.variants as Record<string, unknown>)) {
      const t = str(v, LIMITS.caption);
      if (!isPlatform(k) || !t) continue;
      const max = platformInfo(k)?.maxCaption ?? LIMITS.caption;
      if (t.length > max) return { ok: false, error: `The ${platformInfo(k)?.label} caption is too long (${t.length} of ${max} characters).` };
      variants[k] = t;
    }
  }
  const firstComment = str(input.firstComment, 500);
  if (input.link && !link) return { ok: false, error: "The link must be a web address starting with http:// or https://." };
  const media = (Array.isArray(input.mediaUrls) ? input.mediaUrls : []).map(cleanUrl).filter(Boolean).slice(0, LIMITS.mediaPerPost);
  if (!caption && !media.length && Object.keys(variants).length === 0) return { ok: false, error: "Write a caption or add media." };
  const type = (POST_TYPES as readonly unknown[]).includes(input.type) ? (input.type as PostType) : "native";
  const ids = [...new Set((Array.isArray(input.accountIds) ? input.accountIds : []).filter((x): x is string => typeof x === "string"))];
  const known = new Map(accounts.map((a) => [a.id, a]));
  if (ids.some((id) => !known.has(id))) return { ok: false, error: "One of the selected accounts is not part of this brand." };
  // The main caption must fit the platforms that use it (those without their own caption).
  const limit = Math.min(LIMITS.caption, ...ids.filter((id) => !variants[known.get(id)!.platform]).map((id) => platformInfo(known.get(id)!.platform)?.maxCaption ?? LIMITS.caption));
  if (caption.length > limit) return { ok: false, error: `The caption is too long for the selected accounts (${caption.length} of ${limit} characters).` };
  let scheduledAt: number | null = null;
  if (input.scheduledAt !== undefined && input.scheduledAt !== null && input.scheduledAt !== "") {
    const t = typeof input.scheduledAt === "number" ? input.scheduledAt : Date.parse(String(input.scheduledAt));
    if (!Number.isFinite(t)) return { ok: false, error: "That date and time is not valid." };
    scheduledAt = Math.round(t);
  }
  return { ok: true, value: { caption, link, mediaUrls: media, type, accountIds: ids, scheduledAt, variants, firstComment } };
}

/** The caption an account's platform gets: its own, or the main one. */
export const captionFor = (post: Pick<SocialPost, "caption" | "variants">, platform: PlatformKey): string => post.variants?.[platform] ?? post.caption;

/** Why this post cannot go to this account at all, or "". A test account takes anything. */
export function cannotPost(account: Pick<SocialAccount, "platform" | "name" | "mode">, post: { mediaUrls: readonly string[] }): string {
  if (account.mode === "sandbox") return "";
  const info = platformInfo(account.platform);
  if (!info) return "Unknown platform.";
  if (!info.publish) return `Posting to ${info.label} is not available yet. ${account.name} is connected, but Cluvex cannot send posts there for now.`;
  if (info.needsMedia && post.mediaUrls.length === 0) return `${info.label} needs an image or a video. Add media to the post.`;
  if (account.platform === "pinterest" && !post.mediaUrls.some((u) => !/\.(mp4|mov|m4v|webm)(\?|#|$)/i.test(u))) return "Pinterest needs an image. Add one to the post.";
  return "";
}

// ─── Status rules ───────────────────────────────────────────────────────────

/** What a post in this status may be asked to do. */
export const canEdit = (s: PostStatus): boolean => s === "draft" || s === "scheduled" || s === "pending_approval" || s === "failed" || s === "cancelled";
export const canSchedule = (s: PostStatus): boolean => s === "draft" || s === "failed" || s === "cancelled" || s === "pending_approval";
export const canCancel = (s: PostStatus): boolean => s === "scheduled" || s === "pending_approval";
export const canPublishNow = (s: PostStatus): boolean => s === "draft" || s === "scheduled" || s === "failed" || s === "pending_approval";
export const canDelete = (s: PostStatus): boolean => s !== "publishing";

// ─── Account health ─────────────────────────────────────────────────────────

const DAY = 86_400_000;
/** Days until the access token expires (the "Validity" column): null when it does not expire, 0 or less when it has. */
export const validityDays = (a: Pick<SocialAccount, "expiresAt">, now: number): number | null => (a.expiresAt === null ? null : Math.ceil((a.expiresAt - now) / DAY));
export const effectiveStatus = (a: Pick<SocialAccount, "status" | "expiresAt">, now: number): AccountStatus =>
  a.status === "connected" && a.expiresAt !== null && a.expiresAt <= now ? "expired" : a.status;

// ─── Listing: filters and paging ────────────────────────────────────────────

export interface PostFilters {
  from?: number; to?: number;
  status?: PostStatus[]; platform?: PlatformKey[]; type?: PostType[];
  accountIds?: string[];
  /** At least 3 characters, like the planner's search box. */
  q?: string;
}
export interface Page { page: number; pageSize: number }
export const PAGE_SIZES = [10, 25, 50] as const;

/** The date a post sits on in the planner: when it goes out, or when it was made. */
export const postDate = (p: Pick<SocialPost, "scheduledAt" | "createdAt">): number => p.scheduledAt ?? p.createdAt;

export function filterPosts(posts: readonly SocialPost[], accounts: readonly SocialAccount[], f: PostFilters): SocialPost[] {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const q = (f.q ?? "").trim().toLowerCase();
  return posts.filter((p) => {
    const d = postDate(p);
    if (f.from !== undefined && d < f.from) return false;
    if (f.to !== undefined && d > f.to) return false;
    if (f.status?.length && !f.status.includes(p.status)) return false;
    if (f.type?.length && !f.type.includes(p.type)) return false;
    if (f.accountIds?.length && !p.accountIds.some((id) => f.accountIds!.includes(id))) return false;
    if (f.platform?.length && !p.accountIds.some((id) => { const a = byId.get(id); return !!a && f.platform!.includes(a.platform); })) return false;
    if (q.length >= 3 && !p.caption.toLowerCase().includes(q)) return false;
    return true;
  });
}

/** Newest first, then one page. `total` is the number of matches before paging. */
export function pagePosts(posts: readonly SocialPost[], page: Page): { items: SocialPost[]; total: number; page: number; pageSize: number; pages: number } {
  const pageSize = (PAGE_SIZES as readonly number[]).includes(page.pageSize) ? page.pageSize : 10;
  const sorted = [...posts].sort((a, b) => postDate(b) - postDate(a));
  const pages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const n = Math.min(Math.max(1, Math.floor(page.page) || 1), pages);
  return { items: sorted.slice((n - 1) * pageSize, n * pageSize), total: sorted.length, page: n, pageSize, pages };
}
