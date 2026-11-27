// Social Media app: pulling in what the platforms know: the results of published posts, the comments on them and the follower counts.
// Bluesky gives exact likes, replies and reposts; Facebook and Instagram give the platform's own impressions and engagement (and comments); Business Profile gives views.
// A platform that cannot report something is skipped, never guessed. Each account is synced at most every 30 minutes; a refused sign-in marks the account for reconnecting.

import { FacebookPublisher, GbpPublisher, InstagramPublisher, PublishError, type MetricsResult, type PlatformPublisher } from "@/lib/content-studio/publishers";
import type { SocialConnection } from "@/lib/content-studio/types";
import { newId } from "@/lib/webinars/shared";
import { BlueskyError, getFollowers, postCounts, postReplies, refreshSession } from "./bluesky";
import { accountRefreshToken, accountToken, markUnhealthy, updateTokens } from "./connect";
import { ensureFresh } from "./publish";
import { LIMITS3, type PostResult, type SocialComment } from "./more";
import { platformInfo, type PlatformKey, type SocialAccount, type SocialPost } from "./shared";
import { mutateDb, readDb, type Db } from "./store";

const HALF_HOUR = 30 * 60_000;
const MONTH = 30 * 86_400_000;
const GRAPH = "https://graph.facebook.com/v22.0";

export interface SyncReport { accounts: number; results: number; comments: number; followers: number; errors: string[] }

type Fetcher = typeof fetch;
export interface SyncDeps {
  /** Replaces how Facebook, Instagram and Business Profile post insights are read (tests). */
  metrics?: Partial<Record<PlatformKey, (a: SocialAccount, externalId: string) => Promise<MetricsResult>>>;
  fetcher?: Fetcher;
}

const asConnection = (a: SocialAccount, now: number): SocialConnection => ({
  id: a.id, portalId: "social-media", platform: a.platform as SocialConnection["platform"], externalId: a.externalId ?? "", name: a.name, encryptedToken: a.encryptedToken ?? "", scopes: a.scopes ?? "",
  status: "connected", expiresAt: a.expiresAt, connectedAt: a.connectedAt, lastHealthAt: now, healthReason: "", extra: a.extra ?? {},
});

const studioPublisher = (p: PlatformKey): PlatformPublisher | null =>
  p === "facebook" ? new FacebookPublisher() : p === "instagram" ? new InstagramPublisher() : p === "gbp" ? new GbpPublisher() : null;

const day = (t: number) => Math.floor(t / 86_400_000) * 86_400_000;

function saveResult(db: Db, post: SocialPost, patch: Partial<PostResult>, now: number): void {
  let r = db.results.find((x) => x.postId === post.id);
  if (r?.source === "manual") return; // numbers a person typed are not overwritten by a sync
  if (!r) { r = { postId: post.id, brandId: post.brandId, likes: 0, comments: 0, impressions: 0, updatedAt: now, source: "sync" }; db.results.push(r); }
  Object.assign(r, patch, { updatedAt: now, source: "sync" as const });
}

/** The access token to use for Bluesky: the stored one, renewed once with the refresh token when Bluesky says it ended. */
async function withBluesky<T>(a: SocialAccount, run: (jwt: string) => Promise<T>): Promise<T> {
  const token = accountToken(a);
  if (!token) throw new BlueskyError("Bluesky sign-in missing.", 401);
  try { return await run(token); } catch (e) {
    if (!(e instanceof BlueskyError) || e.status !== 401) throw e;
    const refresh = accountRefreshToken(a);
    if (!refresh) throw e;
    const s = await refreshSession(refresh);
    updateTokens(a.id, { accessToken: s.accessJwt, refreshToken: s.refreshJwt, expiresAt: null });
    return await run(s.accessJwt);
  }
}

async function facebookFollowers(a: SocialAccount, f: Fetcher): Promise<number | null> {
  const token = accountToken(a);
  if (!token || !a.externalId) return null;
  const base = a.platform === "instagram" && a.extra?.login === "instagram" ? "https://graph.instagram.com/v22.0" : GRAPH;
  const res = await f(`${base}/${a.externalId}?fields=followers_count&access_token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) return null;
  const j = (await res.json().catch(() => ({}))) as { followers_count?: number };
  return typeof j.followers_count === "number" ? j.followers_count : null;
}

async function facebookComments(a: SocialAccount, externalPostId: string, f: Fetcher): Promise<{ id: string; author: string; text: string; createdAt: number }[]> {
  const token = accountToken(a);
  if (!token) return [];
  const base = a.platform === "instagram" && a.extra?.login === "instagram" ? "https://graph.instagram.com/v22.0" : GRAPH;
  const fields = a.platform === "instagram" ? "id,text,username,timestamp" : "id,message,from{name},created_time";
  const res = await f(`${base}/${externalPostId}/comments?fields=${encodeURIComponent(fields)}&limit=50&access_token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new PublishError(`Comments could not be read (HTTP ${res.status}).`, res.status === 401 || res.status === 403 ? "needs_attention" : "retryable", res.status);
  const j = (await res.json().catch(() => ({}))) as { data?: { id: string; message?: string; text?: string; from?: { name?: string }; username?: string; created_time?: string; timestamp?: string }[] };
  return (j.data ?? []).flatMap((c) => {
    const text = (c.message ?? c.text ?? "").trim();
    return text ? [{ id: c.id, author: c.from?.name ?? c.username ?? "Someone", text: text.slice(0, 2000), createdAt: Date.parse(c.created_time ?? c.timestamp ?? "") || Date.now() }] : [];
  });
}

/** Syncs one brand. `force` ignores the 30-minute pause (the Refresh button). */
export async function syncBrand(brandId: string, now = Date.now(), force = false, deps: SyncDeps = {}): Promise<SyncReport> {
  const f = deps.fetcher ?? fetch;
  const report: SyncReport = { accounts: 0, results: 0, comments: 0, followers: 0, errors: [] };
  const db0 = readDb();
  const accounts = db0.accounts.filter((a) => a.brandId === brandId && a.mode !== "sandbox" && a.status === "connected");
  const posts = db0.posts.filter((p) => p.brandId === brandId && p.status === "published" && (p.publishedAt ?? 0) > now - MONTH);

  for (const original of accounts) {
    const last = Number(original.extra?.lastSyncAt ?? 0);
    if (!force && now - last < HALF_HOUR) continue;
    report.accounts++;
    const info = platformInfo(original.platform)!;
    try {
      const a = await ensureFresh(original, now);
      const theirs = posts.flatMap((p) => (p.deliveries ?? []).filter((d) => d.ok && d.accountId === a.id && d.externalId).map((d) => ({ post: p, externalId: d.externalId! })));

      // Results of the posts
      if (info.insights) {
        if (a.platform === "bluesky") {
          const counts = await withBluesky(a, (jwt) => postCounts(jwt, theirs.map((t) => t.externalId), f));
          mutateDb((db) => { for (const t of theirs) { const c = counts.get(t.externalId); if (c) { saveResult(db, t.post, { likes: c.likes, comments: c.replies, impressions: 0 }, now); report.results++; } } });
        } else {
          const reader = deps.metrics?.[a.platform] ?? (async (acc: SocialAccount, id: string) => studioPublisher(acc.platform)!.fetchMetrics(asConnection(acc, now), id, "7d"));
          for (const t of theirs.slice(0, 25)) {
            try {
              const m = await reader(a, t.externalId);
              mutateDb((db) => saveResult(db, t.post, { impressions: m.impressions || m.reach, engagement: m.engagement }, now));
              report.results++;
            } catch (e) { if (e instanceof PublishError && e.errorClass === "needs_attention") throw e; }
          }
        }
      }

      // Comments
      if (info.comments && theirs.length) {
        const found: { post: SocialPost; id: string; author: string; text: string; createdAt: number }[] = [];
        for (const t of theirs.slice(0, 25)) {
          if (a.platform === "bluesky") for (const r of await withBluesky(a, (jwt) => postReplies(jwt, t.externalId, f))) found.push({ post: t.post, id: r.uri, author: r.author, text: r.text, createdAt: r.createdAt });
          else for (const c of await facebookComments(a, t.externalId, f)) found.push({ post: t.post, id: c.id, author: c.author, text: c.text, createdAt: c.createdAt });
        }
        mutateDb((db) => {
          for (const c of found) {
            if (db.comments.length >= LIMITS3.comments) break;
            if (db.comments.some((x) => x.accountId === a.id && x.externalId === c.id)) continue;
            const row: SocialComment = { id: newId("sc"), brandId, accountId: a.id, platform: a.platform, postId: c.post.id, author: c.author, text: c.text, createdAt: c.createdAt, readAt: null, repliedAt: null, reply: "", source: "sync", externalId: c.id };
            db.comments.push(row); report.comments++;
          }
        });
      }

      // Followers
      if (info.insights) {
        const n = a.platform === "bluesky" ? await withBluesky(a, (jwt) => getFollowers(jwt, a.externalId ?? "", f)) : a.platform === "facebook" || a.platform === "instagram" ? await facebookFollowers(a, f) : null;
        if (n !== null) {
          mutateDb((db) => {
            const d = day(now);
            const s = db.followers.find((x) => x.accountId === a.id && x.day === d);
            if (s) { s.followers = n; s.source = "sync"; } else db.followers.push({ accountId: a.id, brandId, day: d, followers: n, source: "sync" });
          });
          report.followers++;
        }
      }
      mutateDb((db) => { const x = db.accounts.find((y) => y.id === a.id); if (x) x.extra = { ...(x.extra ?? {}), lastSyncAt: now }; });
    } catch (e) {
      const message = e instanceof Error ? e.message : "Sync failed.";
      report.errors.push(`${original.name}: ${message}`.slice(0, 200));
      if ((e instanceof PublishError && e.errorClass === "needs_attention") || (e instanceof BlueskyError && e.status === 401)) markUnhealthy(original.id, message);
    }
  }
  return report;
}

/** The cron pass for this workspace: every brand with real accounts, each account at most every 30 minutes. */
export async function runSync(now = Date.now(), deps: SyncDeps = {}): Promise<{ accounts: number; results: number; comments: number }> {
  const brands = [...new Set(readDb().accounts.filter((a) => a.mode !== "sandbox").map((a) => a.brandId))];
  const total = { accounts: 0, results: 0, comments: 0 };
  for (const b of brands) { const r = await syncBrand(b, now, false, deps); total.accounts += r.accounts; total.results += r.results; total.comments += r.comments; }
  return total;
}
