// Social Media app: the browser side of /api/social. Every call answers { ok: true, ... } or { ok: false, error }.
import type { Intelligence, PostResult, ResultTotals, RssFeed, ReviewRule, SocialCategory, SocialComment, SocialReview } from "@/lib/social/more";
import type { ImportRow, PostTemplate, RecurringRule, StatsResult } from "@/lib/social/content";
import type { CompanyProfile, Icp, ProductDetails, ToneCheck, VoiceProfile } from "@/lib/social-ai/rules";
import type { AiSettings, Candidate, Opportunity, TrendSignal } from "@/lib/social-ai/store";
import type { LearningReport } from "@/lib/social-ai/employee";
import type { AccountGroup, AccountStatus, Brand, PlatformKey, PostType, SocialAccount, SocialPost } from "@/lib/social/shared";

export type PublicAccount = Pick<SocialAccount, "id" | "brandId" | "platform" | "name" | "handle" | "type" | "mode" | "connectedAt" | "expiresAt" | "syncPosts"> & { status: AccountStatus; validityDays: number | null; healthReason: string };
export type PostPage = { items: SocialPost[]; total: number; page: number; pageSize: number; pages: number };

async function call<T>(url: string, init?: RequestInit): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const res = await fetch(url, { cache: "no-store", ...init, headers: init?.body ? { "Content-Type": "application/json" } : undefined });
    const j = (await res.json().catch(() => null)) as ({ ok?: boolean; error?: string } & T) | null;
    if (!res.ok || !j || j.ok === false) return { ok: false, error: j?.error ?? "Something went wrong. Try again." };
    return { ok: true, data: j as T };
  } catch { return { ok: false, error: "Could not reach the server. Check your connection and try again." }; }
}

const json = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });
const b = (brand: string) => `/api/social/${encodeURIComponent(brand)}`;

export const api = {
  brands: () => call<{ brands: Brand[] }>("/api/social/brands"),
  createBrand: (v: { name: string; website?: string; timezone?: string }) => call<{ brand: Brand }>("/api/social/brands", json("POST", v)),
  platforms: (brand: string) => call<{ platforms: object[] }>(`/api/social/platforms?brand=${encodeURIComponent(brand)}`),
  confirmGrant: (brand: string, grantId: string, picks: { kind: string; id: string }[]) => call<{ accounts: PublicAccount[] }>(`${b(brand)}/grants/${encodeURIComponent(grantId)}`, json("POST", { picks })),
  connectBluesky: (brand: string, handle: string, appPassword: string) => call<{ account: PublicAccount }>(`${b(brand)}/bluesky`, json("POST", { handle, appPassword })),
  sync: (brand: string) => call<{ accounts: number; results: number; comments: number; followers: number; errors: string[] }>(`${b(brand)}/sync`, json("POST")),
  writeCaption: (brand: string, idea: string, platforms: string[]) => call<{ caption: string }>(`${b(brand)}/caption`, json("POST", { idea, platforms })),
  savePlatformKeys: (platform: string, id: string, secret: string) => call<object>("/api/social/platform-keys", json("PUT", { platform, id, secret })),
  accounts: (brand: string) => call<{ accounts: PublicAccount[] }>(`${b(brand)}/accounts`),
  connect: (brand: string, platform: PlatformKey, name: string) => call<{ account: PublicAccount }>(`${b(brand)}/accounts`, json("POST", { platform, name })),
  setSync: (brand: string, id: string, syncPosts: boolean) => call<{ account: PublicAccount }>(`${b(brand)}/accounts/${id}`, json("PATCH", { syncPosts })),
  disconnect: (brand: string, id: string) => call<object>(`${b(brand)}/accounts/${id}`, json("DELETE")),
  groups: (brand: string) => call<{ groups: AccountGroup[] }>(`${b(brand)}/groups`),
  createGroup: (brand: string, name: string, accountIds: string[]) => call<{ group: AccountGroup }>(`${b(brand)}/groups`, json("POST", { name, accountIds })),
  deleteGroup: (brand: string, id: string) => call<object>(`${b(brand)}/groups/${id}`, json("DELETE")),
  posts: (brand: string, query: URLSearchParams) => call<PostPage>(`${b(brand)}/posts?${query.toString()}`),
  createPost: (brand: string, v: PostDraft & { submit?: boolean }) => call<{ post: SocialPost }>(`${b(brand)}/posts`, json("POST", v)),
  updatePost: (brand: string, id: string, v: PostDraft) => call<{ post: SocialPost }>(`${b(brand)}/posts/${id}`, json("PATCH", v)),
  act: (brand: string, id: string, action: "schedule" | "cancel" | "publish-now" | "duplicate", extra?: { scheduledAt?: number }) =>
    call<{ post: SocialPost }>(`${b(brand)}/posts/${id}`, json("PATCH", { action, ...extra })),
  deletePost: (brand: string, id: string) => call<object>(`${b(brand)}/posts/${id}`, json("DELETE")),
  postsAll: (brand: string, query: URLSearchParams) => call<{ items: SocialPost[] }>(`${b(brand)}/posts?${query.toString()}&all=1`),
  approve: (brand: string, id: string) => call<{ post: SocialPost }>(`${b(brand)}/posts/${id}`, json("PATCH", { action: "approve" })),
  reject: (brand: string, id: string, note: string) => call<{ post: SocialPost }>(`${b(brand)}/posts/${id}`, json("PATCH", { action: "reject", note })),
  templates: (brand: string) => call<{ templates: PostTemplate[] }>(`${b(brand)}/templates`),
  saveTemplate: (brand: string, v: { name: string; caption: string; link?: string; type?: PostType }) => call<{ template: PostTemplate }>(`${b(brand)}/templates`, json("POST", v)),
  deleteTemplate: (brand: string, id: string) => call<object>(`${b(brand)}/templates/${id}`, json("DELETE")),
  recurring: (brand: string) => call<{ rules: RecurringRule[] }>(`${b(brand)}/recurring`),
  createRecurring: (brand: string, v: object) => call<{ rule: RecurringRule }>(`${b(brand)}/recurring`, json("POST", v)),
  setRecurring: (brand: string, id: string, status: "active" | "paused") => call<{ rule: RecurringRule }>(`${b(brand)}/recurring/${id}`, json("PATCH", { status })),
  deleteRecurring: (brand: string, id: string, withPosts: boolean) => call<object>(`${b(brand)}/recurring/${id}${withPosts ? "?withPosts=1" : ""}`, json("DELETE")),
  previewImport: (brand: string, csv: string, accountIds: string[]) => call<{ rows: ImportRow[]; valid: number; errors: number }>(`${b(brand)}/imports`, json("POST", { csv, accountIds })),
  commitImport: (brand: string, csv: string, accountIds: string[]) => call<{ result: { batchId: string; created: number; skipped: number } }>(`${b(brand)}/imports`, json("POST", { csv, accountIds, commit: true })),
  undoImport: (brand: string, batch: string) => call<{ result: { removed: number } }>(`${b(brand)}/imports/${batch}`, json("DELETE")),
  // Strategy: audience (company, product, ICPs), voice, trends, drafts, learnings (the Social Media AI Employee).
  company: (brand: string) => call<{ company: CompanyProfile | null }>(`${b(brand)}/company`),
  saveCompany: (brand: string, v: object) => call<{ company: CompanyProfile }>(`${b(brand)}/company`, json("PATCH", v)),
  draftCompany: (brand: string, websiteUrl: string, language: string) => call<{ draft: { company: Partial<CompanyProfile>; product: Partial<ProductDetails> } }>(`${b(brand)}/company/generate`, json("POST", { websiteUrl, language })),
  product: (brand: string) => call<{ product: ProductDetails | null }>(`${b(brand)}/product`),
  saveProduct: (brand: string, v: object) => call<{ product: ProductDetails }>(`${b(brand)}/product`, json("PATCH", v)),
  icps: (brand: string, archived = false) => call<{ icps: Icp[] }>(`${b(brand)}/icps${archived ? "?archived=1" : ""}`),
  addIcps: (brand: string, profiles: object[]) => call<{ icps: Icp[]; skipped: number }>(`${b(brand)}/icps`, json("POST", { profiles })),
  generateIcps: (brand: string) => call<{ icps: Icp[]; skipped: number; provider: string }>(`${b(brand)}/icps`, json("POST", { generate: true })),
  updateIcp: (brand: string, id: string, v: object) => call<{ icp: Icp }>(`${b(brand)}/icps/${id}`, json("PATCH", v)),
  icpAction: (brand: string, id: string, action: "primary" | "archive" | "duplicate") => call<object>(`${b(brand)}/icps/${id}`, json("PATCH", { action })),
  deleteIcp: (brand: string, id: string) => call<object>(`${b(brand)}/icps/${id}`, json("DELETE")),
  voice: (brand: string) => call<{ voice: VoiceProfile | null }>(`${b(brand)}/voice`),
  saveVoice: (brand: string, v: object) => call<{ voice: VoiceProfile }>(`${b(brand)}/voice`, json("PATCH", v)),
  learnVoice: (brand: string, posts: string[]) => call<{ suggestion: Partial<VoiceProfile>; from: string; count: number }>(`${b(brand)}/voice/learn`, json("POST", { posts })),
  checkVoice: (brand: string, text: string) => call<ToneCheck>(`${b(brand)}/voice/check`, json("POST", { text })),
  trends: (brand: string) => call<{ signals: TrendSignal[]; liveAvailable: boolean; lastScanAt: number | null; lastUsedLive: boolean }>(`${b(brand)}/trends`),
  scanTrends: (brand: string, force = false) => call<{ fromCache: boolean; live: boolean; notice: string; lastScanAt: number; opportunities: Opportunity[] }>(`${b(brand)}/trends/scan`, json("POST", { force })),
  opportunities: (brand: string, status?: string) => call<{ opportunities: Opportunity[] }>(`${b(brand)}/opportunities${status ? `?status=${status}` : ""}`),
  draftOpportunity: (brand: string, id: string, platforms: string[] = []) => call<{ candidates: Candidate[]; provider: string }>(`${b(brand)}/opportunities/${id}/draft`, json("POST", { platforms })),
  dismissOpportunity: (brand: string, id: string) => call<object>(`${b(brand)}/opportunities/${id}/dismiss`, json("POST")),
  candidates: (brand: string) => call<{ candidates: Candidate[] }>(`${b(brand)}/candidates`),
  editCandidate: (brand: string, id: string, v: object) => call<{ candidate: Candidate }>(`${b(brand)}/candidates/${id}`, json("PATCH", v)),
  rewriteCandidate: (brand: string, id: string, note: string) => call<{ candidate: Candidate }>(`${b(brand)}/candidates/${id}/rewrite`, json("POST", { note })),
  sendCandidate: (brand: string, id: string) => call<{ postId: string; needsAccount: boolean }>(`${b(brand)}/candidates/${id}/send`, json("POST")),
  rejectCandidate: (brand: string, id: string, reason: string) => call<{ candidate: Candidate }>(`${b(brand)}/candidates/${id}/reject`, json("POST", { reason })),
  aiSettings: (brand: string) => call<{ settings: AiSettings }>(`${b(brand)}/ai-settings`),
  saveAiSettings: (brand: string, v: object) => call<{ settings: AiSettings }>(`${b(brand)}/ai-settings`, json("PATCH", v)),
  learnings: (brand: string) => call<LearningReport>(`${b(brand)}/learnings`),
  finishSetup: (brand: string, v: { industry?: string; location?: string }) => call<object>(`${b(brand)}/setup`, json("POST", v)),
  stats: (brand: string, query: URLSearchParams) => call<StatsResult & { from: number; to: number; lastSynced: number | null; note: string; results: { current: ResultTotals; previous: ResultTotals } }>(`${b(brand)}/stats?${query.toString()}`),
  comments: (brand: string, query: URLSearchParams) => call<{ items: SocialComment[]; total: number; unread: number; page: number; pages: number }>(`${b(brand)}/comments?${query.toString()}`),
  addComment: (brand: string, v: { accountId: string; text: string; author?: string }) => call<{ comment: SocialComment }>(`${b(brand)}/comments`, json("POST", v)),
  readComment: (brand: string, id: string) => call<object>(`${b(brand)}/comments/${id}`, json("PATCH", { action: "read" })),
  readAllComments: (brand: string) => call<object>(`${b(brand)}/comments/read`, json("POST", { ids: "all" })),
  replyComment: (brand: string, id: string, reply: string) => call<{ comment: SocialComment }>(`${b(brand)}/comments/${id}`, json("PATCH", { action: "reply", reply })),
  deleteComment: (brand: string, id: string) => call<object>(`${b(brand)}/comments/${id}`, json("DELETE")),
  results: (brand: string) => call<{ results: PostResult[] }>(`${b(brand)}/results`),
  saveResult: (brand: string, v: { postId: string; likes: number; comments: number; impressions: number }) => call<{ result: PostResult }>(`${b(brand)}/results`, json("POST", v)),
  saveFollowers: (brand: string, accountId: string, followers: number) => call<object>(`${b(brand)}/results`, json("POST", { accountId, followers })),
  categories: (brand: string) => call<{ categories: SocialCategory[] }>(`${b(brand)}/categories`),
  createCategory: (brand: string, v: { name: string; slots: { day: number; time: string }[]; recycle: boolean }) => call<{ category: SocialCategory }>(`${b(brand)}/categories`, json("POST", v)),
  deleteCategory: (brand: string, id: string) => call<object>(`${b(brand)}/categories/${id}`, json("DELETE")),
  queuePost: (brand: string, id: string, categoryId: string) => call<{ post: SocialPost }>(`${b(brand)}/posts/${id}`, json("PATCH", { action: "queue", categoryId })),
  feeds: (brand: string) => call<{ feeds: RssFeed[] }>(`${b(brand)}/feeds`),
  createFeed: (brand: string, v: { url: string; accountIds: string[]; frequency: string }) => call<{ feed: RssFeed }>(`${b(brand)}/feeds`, json("POST", v)),
  setFeed: (brand: string, id: string, status: "active" | "paused") => call<{ feed: RssFeed }>(`${b(brand)}/feeds/${id}`, json("PATCH", { status })),
  checkFeed: (brand: string, id: string) => call<{ result: { created: number } }>(`${b(brand)}/feeds/${id}`, json("PATCH", { action: "check" })),
  deleteFeed: (brand: string, id: string) => call<object>(`${b(brand)}/feeds/${id}`, json("DELETE")),
  reviewRules: (brand: string) => call<{ rules: ReviewRule[] }>(`${b(brand)}/review-rules`),
  createReviewRule: (brand: string, v: { accountIds: string[]; minRating: number; template?: string }) => call<{ rule: ReviewRule }>(`${b(brand)}/review-rules`, json("POST", v)),
  setReviewRule: (brand: string, id: string, status: "active" | "paused") => call<{ rule: ReviewRule }>(`${b(brand)}/review-rules/${id}`, json("PATCH", { status })),
  deleteReviewRule: (brand: string, id: string) => call<object>(`${b(brand)}/review-rules/${id}`, json("DELETE")),
  reviews: (brand: string) => call<{ reviews: SocialReview[] }>(`${b(brand)}/reviews`),
  addReview: (brand: string, v: { author: string; rating: number; text: string }) => call<{ review: SocialReview }>(`${b(brand)}/reviews`, json("POST", v)),
  intelligence: (brand: string) => call<Intelligence>(`${b(brand)}/intelligence`),
  invites: (brand: string) => call<{ invites: { id: string; createdAt: number; expiresAt: number; usedAt: number | null; revokedAt: number | null; active: boolean }[] }>(`${b(brand)}/invites`),
  createInvite: (brand: string) => call<{ id: string; url: string; expiresAt: number }>(`${b(brand)}/invites`, json("POST")),
  revokeInvite: (brand: string, id: string) => call<object>(`${b(brand)}/invites/${id}`, json("DELETE")),
};

export interface PostDraft { caption: string; link: string; mediaUrls: string[]; type: PostType; accountIds: string[]; scheduledAt: number | null; variants?: Partial<Record<PlatformKey, string>>; firstComment?: string }
