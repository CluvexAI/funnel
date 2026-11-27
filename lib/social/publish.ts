// Social Media app: publishing to the real platforms. A post goes to each of its accounts; a test (sandbox) account is simply marked published inside Cluvex.
// Facebook, Instagram, and Google Business Profile use the Content Studio's publishers (one set of code for the highest-risk part); Bluesky, Threads and Pinterest are here.
// TikTok and YouTube can be connected but cannot post yet: a post to them fails with that reason instead of pretending.
//
// Safety: the post is marked "publishing" before anything is sent (a second pass cannot send it again), every account's outcome is saved, and a retry sends only to the accounts
// that did not succeed. SOCIAL_PUBLISH_MODE=sandbox turns real accounts into dry runs (nothing leaves Cluvex).

import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { uploadDir } from "@/lib/uploads/storage";
import { refreshAccessToken } from "@/lib/google/oauth";
import { refreshInstagramToken } from "@/lib/content-studio/instagram-login";
import type { MediaAsset, PostFormat, PostVariant, SocialConnection } from "@/lib/content-studio/types";
import { FacebookPublisher, GbpPublisher, InstagramPublisher, PublishError, type PlatformPublisher } from "@/lib/content-studio/publishers";
import { BlueskyError, publishPost as blueskyPublish, refreshSession, replyTo } from "./bluesky";
import { accountRefreshToken, accountToken, markUnhealthy, updateTokens } from "./connect";
import { cannotPost, captionFor, type PlatformKey, type SocialAccount, type SocialPost } from "./shared";
import { mutateDb, publishNow as publishSandboxNow, readDb, type Db, type Result } from "./store";

type Delivery = NonNullable<SocialPost["deliveries"]>[number] & { note?: string };
/** Adds the first comment under a published post. Replaced in tests. */
export type Commenter = (account: SocialAccount, out: Delivered, text: string) => Promise<void>;
export interface Delivered { externalId: string; permalink: string; /** Bluesky: the content id needed to reply under the post. */ cid?: string }
export type Adapter = (account: SocialAccount, post: SocialPost, now: number) => Promise<Delivered>;

const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const fail = (error: string, status: 400 | 404 | 409 = 400): { ok: false; error: string; status: 400 | 404 | 409 } => ({ ok: false, error, status });
const isVideo = (u: string) => /\.(mp4|mov|m4v|webm)(\?|#|$)/i.test(u);
const origin = () => (process.env.APP_ORIGIN || "http://localhost:3000").replace(/\/$/, "");
const dryRun = () => (process.env.SOCIAL_PUBLISH_MODE ?? "").toLowerCase() === "sandbox";

// ─── Content Studio publishers (Facebook, Instagram, Google Business Profile) ─────────

const STUDIO: Partial<Record<PlatformKey, () => PlatformPublisher>> = {
  facebook: () => new FacebookPublisher(), instagram: () => new InstagramPublisher(), gbp: () => new GbpPublisher(),
};

function studioFormat(post: SocialPost): PostFormat {
  if (post.type === "reel" || post.type === "short" || post.type === "story") return post.mediaUrls.some(isVideo) ? "reel" : "image";
  if (post.type === "carousel") return "carousel";
  return post.mediaUrls.length ? (post.mediaUrls.some(isVideo) && !post.mediaUrls.some((u) => !isVideo(u)) ? "video" : "image") : "text";
}

const asConnection = (a: SocialAccount, now: number): SocialConnection => ({
  id: a.id, portalId: "social-media", platform: a.platform as SocialConnection["platform"], externalId: a.externalId ?? "", name: a.name, encryptedToken: a.encryptedToken ?? "", scopes: a.scopes ?? "",
  status: "connected", expiresAt: a.expiresAt, connectedAt: a.connectedAt, lastHealthAt: now, healthReason: "", extra: a.extra ?? {},
});

const asVariant = (a: SocialAccount, p: SocialPost): PostVariant => ({
  id: p.id, calendarItemId: p.id, portalId: "social-media", platform: a.platform as PostVariant["platform"], connectionId: a.id, format: studioFormat(p), caption: p.caption, hashtags: [], cta: "",
  mediaIds: p.mediaUrls.map((_, i) => `m${i}`), policyStatus: "pass", policyReasons: [], status: "approved", externalPostId: null, permalink: null, error: "", publishedAt: null,
  extra: { linkUrl: p.link || undefined }, createdAt: p.createdAt, updatedAt: p.updatedAt,
} as unknown as PostVariant);

const asMedia = (p: SocialPost): MediaAsset[] => p.mediaUrls.map((url, i) => ({
  id: `m${i}`, portalId: "social-media", type: isVideo(url) ? "video" : "image", storageUrl: url, fileName: url.split("/").pop() ?? "", bytes: 0, width: null, height: null, durationMs: null,
  specValidation: {}, source: "upload", altText: "", createdAt: p.createdAt,
}) as MediaAsset);

async function viaStudio(a: SocialAccount, p: SocialPost, now: number): Promise<Delivered> {
  const make = STUDIO[a.platform];
  if (!make) throw new PublishError(`Posting to ${a.platform} is not available yet.`, "fatal");
  const r = await make().publish({ variant: asVariant(a, p), connection: asConnection(a, now), media: asMedia(p), publicBaseUrl: origin(), now });
  return { externalId: r.externalId, permalink: r.permalink };
}

// ─── Bluesky ────────────────────────────────────────────────────────────────

/** The first comment: Facebook and Instagram through their comments edge, Bluesky as a reply. Other platforms have no such thing here. */
async function firstCommentVia(a: SocialAccount, out: Delivered, text: string): Promise<void> {
  const token = accountToken(a);
  if (!token) throw new PublishError("sign-in missing", "needs_attention", 401);
  if (a.platform === "bluesky") {
    const did = String(a.extra?.did ?? a.externalId ?? "");
    try { await replyTo({ did, accessJwt: token }, { uri: out.externalId, cid: out.cid ?? "" }, text); } catch (e) {
      if (!(e instanceof BlueskyError) || e.status !== 401) throw e;
      const refresh = accountRefreshToken(a);
      if (!refresh) throw e;
      const s = await refreshSession(refresh);
      updateTokens(a.id, { accessToken: s.accessJwt, refreshToken: s.refreshJwt, expiresAt: null });
      await replyTo({ did, accessJwt: s.accessJwt }, { uri: out.externalId, cid: out.cid ?? "" }, text);
    }
    return;
  }
  if (a.platform !== "facebook" && a.platform !== "instagram") return;
  const base = a.platform === "instagram" && a.extra?.login === "instagram" ? "https://graph.instagram.com/v22.0" : "https://graph.facebook.com/v22.0";
  await api(`${base}/${encodeURIComponent(out.externalId)}/comments`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ message: text, access_token: token }).toString() }, a.platform === "facebook" ? "Facebook" : "Instagram");
}

const FIRST_COMMENT_PLATFORMS: readonly PlatformKey[] = ["facebook", "instagram", "bluesky"];

async function viaBluesky(a: SocialAccount, p: SocialPost): Promise<Delivered> {
  const did = String(a.extra?.did ?? a.externalId ?? ""), handle = String(a.extra?.handle ?? a.name);
  let token = accountToken(a);
  if (!token) throw new PublishError("Bluesky sign-in missing. Reconnect the account.", "needs_attention", 401);
  try {
    return await blueskyPublish({ did, handle, accessJwt: token }, p.caption, p.link);
  } catch (e) {
    if (!(e instanceof BlueskyError) || e.status !== 401) throw e;
    // The access token lasts about two hours: renew it with the refresh token, once.
    const refresh = accountRefreshToken(a);
    if (!refresh) throw new PublishError("The Bluesky session ended. Reconnect the account.", "needs_attention", 401);
    const s = await refreshSession(refresh);
    updateTokens(a.id, { accessToken: s.accessJwt, refreshToken: s.refreshJwt, expiresAt: null });
    token = s.accessJwt;
    return await blueskyPublish({ did, handle: s.handle || handle, accessJwt: token }, p.caption, p.link);
  }
}

// ─── Threads and Pinterest ──────────────────────────────────────────────────

async function api(url: string, init: RequestInit, what: string): Promise<Record<string, unknown>> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
  const j = (await res.json().catch(() => ({}))) as Record<string, unknown> & { error?: { message?: string } | string; message?: string };
  if (!res.ok) {
    const msg = typeof j.error === "string" ? j.error : j.error?.message || (typeof j.message === "string" ? j.message : "");
    throw new PublishError(`${what}: ${msg || `HTTP ${res.status}`}`.slice(0, 220), res.status === 401 ? "needs_attention" : res.status === 429 || res.status >= 500 ? "retryable" : "fatal", res.status);
  }
  return j;
}

async function viaThreads(a: SocialAccount, p: SocialPost): Promise<Delivered> {
  const token = accountToken(a);
  if (!token) throw new PublishError("Threads sign-in missing. Reconnect the account.", "needs_attention", 401);
  const user = a.externalId || "me";
  const image = p.mediaUrls.find((u) => !isVideo(u));
  const text = [p.caption.trim(), p.link.trim()].filter(Boolean).join("\n\n").slice(0, 500);
  const create = await api(`https://graph.threads.net/v1.0/${encodeURIComponent(user)}/threads`, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ media_type: image ? "IMAGE" : "TEXT", text, ...(image ? { image_url: image } : {}), access_token: token }).toString(),
  }, "Threads");
  if (image) await new Promise((r) => setTimeout(r, 3000)); // the image is processed before it can be published
  const pub = await api(`https://graph.threads.net/v1.0/${encodeURIComponent(user)}/threads_publish`, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ creation_id: String(create.id ?? ""), access_token: token }).toString(),
  }, "Threads");
  const id = String(pub.id ?? "");
  let permalink = "";
  try { permalink = String((await api(`https://graph.threads.net/v1.0/${encodeURIComponent(id)}?fields=permalink&access_token=${encodeURIComponent(token)}`, {}, "Threads")).permalink ?? ""); } catch { /* the post is out; the link is a nicety */ }
  return { externalId: id, permalink };
}

async function viaPinterest(a: SocialAccount, p: SocialPost): Promise<Delivered> {
  const token = accountToken(a);
  if (!token) throw new PublishError("Pinterest sign-in missing. Reconnect the account.", "needs_attention", 401);
  const image = p.mediaUrls.find((u) => !isVideo(u));
  if (!image) throw new PublishError("Pinterest needs an image.", "fatal", 400);
  const board = String(a.extra?.boardId ?? a.externalId ?? "");
  const pin = await api("https://api.pinterest.com/v5/pins", {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ board_id: board, title: p.caption.trim().split("\n")[0].slice(0, 100), description: p.caption.trim().slice(0, 500), ...(p.link ? { link: p.link } : {}), media_source: { source_type: "image_url", url: image } }),
  }, "Pinterest");
  const id = String(pin.id ?? "");
  return { externalId: id, permalink: id ? `https://www.pinterest.com/pin/${id}/` : "" };
}

async function readMediaBytes(url: string): Promise<Buffer> {
  const baseName = url.split("/").pop()?.split("?")[0] ?? "";
  const local = path.join(uploadDir(), baseName);
  if (existsSync(local)) return readFile(local);
  const fullUrl = /^https?:\/\//i.test(url) ? url : `${origin()}${url.startsWith("/") ? "" : "/"}${url}`;
  const res = await fetch(fullUrl, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`Could not download media file (${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

async function viaYouTube(a: SocialAccount, p: SocialPost): Promise<Delivered> {
  const token = accountToken(a);
  if (!token) throw new PublishError("YouTube sign-in missing. Reconnect the account.", "needs_attention", 401);
  const videoUrl = p.mediaUrls.find(isVideo) || p.mediaUrls[0];
  if (!videoUrl) throw new PublishError("YouTube Shorts needs a video file.", "fatal", 400);

  const bytes = await readMediaBytes(videoUrl);
  const lines = p.caption.trim().split("\n");
  const title = (lines[0] || "Short Video Reel").replace(/^#+/, "").trim().slice(0, 100);
  const description = [p.caption.trim(), "#Shorts #Reels"].filter(Boolean).join("\n\n").slice(0, 5000);

  // 1. Resumable upload initialization
  const initRes = await fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Type": "video/mp4",
      "X-Upload-Content-Length": String(bytes.length),
    },
    body: JSON.stringify({
      snippet: {
        title,
        description,
        tags: ["Shorts", "Reels", "Cluvex"],
        categoryId: "22",
      },
      status: {
        privacyStatus: "public",
        selfDeclaredMadeForKids: false,
      },
    }),
    signal: AbortSignal.timeout(30_000),
  });

  if (!initRes.ok) {
    const errBody = await initRes.text().catch(() => "");
    throw new PublishError(`YouTube upload failed (HTTP ${initRes.status}): ${errBody.slice(0, 200)}`, initRes.status === 401 ? "needs_attention" : "fatal", initRes.status);
  }

  const uploadLocation = initRes.headers.get("location");
  if (!uploadLocation) throw new PublishError("YouTube did not provide an upload location.", "retryable");

  // 2. Upload binary video stream
  const uploadRes = await fetch(uploadLocation, {
    method: "PUT",
    headers: {
      "Content-Type": "video/mp4",
      "Content-Length": String(bytes.length),
    },
    body: new Uint8Array(bytes),
    signal: AbortSignal.timeout(180_000),
  });

  if (!uploadRes.ok) {
    const errBody = await uploadRes.text().catch(() => "");
    throw new PublishError(`YouTube video transfer failed (HTTP ${uploadRes.status}): ${errBody.slice(0, 200)}`, uploadRes.status === 401 ? "needs_attention" : "fatal", uploadRes.status);
  }

  const j = (await uploadRes.json().catch(() => ({}))) as { id?: string };
  const id = String(j.id ?? "");
  if (!id) throw new PublishError("YouTube did not return a video ID.", "fatal");

  return { externalId: id, permalink: `https://www.youtube.com/shorts/${id}` };
}

// ─── Tokens that expire ─────────────────────────────────────────────────────

/** Renews a token that is about to expire: Google (Business Profile) with its refresh token, Instagram's own login by extending it. Others are left as they are. */
export async function ensureFresh(a: SocialAccount, now: number): Promise<SocialAccount> {
  if (a.mode !== "oauth" || a.expiresAt === null || a.expiresAt - now > 300_000) return a;
  try {
    if (a.platform === "gbp" || a.platform === "youtube") {
      const refresh = accountRefreshToken(a);
      if (!refresh) throw new Error("no refresh token");
      const t = await refreshAccessToken(refresh);
      updateTokens(a.id, { accessToken: t.accessToken, refreshToken: t.refreshToken ?? null, expiresAt: t.expiresAt });
    } else if (a.platform === "instagram" && a.extra?.login === "instagram") {
      const t = await refreshInstagramToken(accountToken(a) ?? "");
      updateTokens(a.id, { accessToken: t.token, expiresAt: t.expiresAt });
    } else return a;
    return readDb().accounts.find((x) => x.id === a.id) ?? a;
  } catch {
    markUnhealthy(a.id, "The sign-in could not be renewed. Reconnect the account.");
    throw new PublishError(`${a.name}: the sign-in has expired. Reconnect the account.`, "needs_attention", 401);
  }
}

// ─── The pipeline ───────────────────────────────────────────────────────────

const adapterFor = (platform: PlatformKey): Adapter => {
  if (platform === "bluesky") return (a, p) => viaBluesky(a, p);
  if (platform === "threads") return (a, p) => viaThreads(a, p);
  if (platform === "pinterest") return (a, p) => viaPinterest(a, p);
  if (platform === "youtube") return (a, p) => viaYouTube(a, p);
  return (a, p, now) => viaStudio(a, p, now);
};

const hasReal = (db: Db, p: SocialPost) => p.accountIds.some((id) => db.accounts.find((a) => a.id === id)?.mode !== "sandbox");

/**
 * Sends a post to all its accounts now. Test accounts and dry runs only mark it; real accounts get a real post.
 * `adapters` replaces how a platform is reached (tests).
 */
export async function publishPostNow(brandId: string, postId: string, now = Date.now(), adapters: Partial<Record<PlatformKey, Adapter>> = {}, commenter: Commenter = firstCommentVia): Promise<Result<SocialPost>> {
  // 1. Claim the post: nothing is sent unless it was still publishable, and it cannot be claimed twice.
  const claim = mutateDb((db) => {
    const p = db.posts.find((x) => x.id === postId && x.brandId === brandId);
    if (!p) return fail("Post not found.", 404);
    if (!["draft", "scheduled", "failed", "pending_approval"].includes(p.status)) return fail("This post cannot be published now.", 409);
    if (!p.accountIds.length) { p.status = "failed"; p.error = "No account is selected."; p.updatedAt = now; return { ok: true as const, value: { post: copy(p), real: false, done: true } }; }
    if (!hasReal(db, p)) return { ok: true as const, value: { post: copy(p), real: false, done: false } };
    p.status = "publishing"; p.error = ""; p.updatedAt = now;
    return { ok: true as const, value: { post: copy(p), real: true, done: false } };
  });
  if (!claim.ok) return claim;
  if (claim.value.done) return { ok: true, value: claim.value.post };
  if (!claim.value.real) return publishSandboxNow(brandId, postId, now); // only test accounts: the plain, instant path

  // 2. Send to every account that has not succeeded yet.
  const post = claim.value.post;
  const accounts = new Map(readDb().accounts.map((a) => [a.id, a]));
  const deliveries: Delivery[] = (post.deliveries ?? []).filter((d) => d.ok);
  for (const id of post.accountIds) {
    if (deliveries.some((d) => d.accountId === id && d.ok)) continue;
    const a = accounts.get(id);
    if (!a) { deliveries.push({ accountId: id, ok: false, error: "This account was disconnected." }); continue; }
    const refusal = cannotPost(a, post);
    if (refusal) { deliveries.push({ accountId: id, ok: false, error: refusal }); continue; }
    if (a.mode === "sandbox" || dryRun()) { deliveries.push({ accountId: id, ok: true, externalId: `test-${postId}`, permalink: "" }); continue; }
    try {
      const fresh = await ensureFresh(a, now);
      // Customize for each channel: this platform's own caption, if it has one.
      const forThis: SocialPost = { ...post, caption: captionFor(post, a.platform) };
      const out = await (adapters[a.platform] ?? adapterFor(a.platform))(fresh, forThis, now);
      const delivery: Delivery = { accountId: id, ok: true, externalId: out.externalId, permalink: out.permalink };
      // The first comment is an extra: if it cannot be added the post is still published, and the delivery says so.
      if (post.firstComment && FIRST_COMMENT_PLATFORMS.includes(a.platform)) {
        try { await commenter(fresh, out, post.firstComment); } catch (e) { delivery.note = `Posted, but the first comment could not be added: ${e instanceof Error ? e.message : "unknown error"}`.slice(0, 200); }
      }
      deliveries.push(delivery);
    } catch (e) {
      const message = e instanceof Error ? e.message : "The platform did not accept the post.";
      if ((e instanceof PublishError && e.errorClass === "needs_attention") || (e instanceof BlueskyError && e.status === 401)) markUnhealthy(a.id, message);
      deliveries.push({ accountId: id, ok: false, error: `${a.name}: ${message}`.slice(0, 300) });
    }
  }

  // 3. Save the outcome.
  return mutateDb((db) => {
    const p = db.posts.find((x) => x.id === postId && x.brandId === brandId);
    if (!p) return fail("Post not found.", 404);
    const bad = deliveries.filter((d) => !d.ok);
    p.deliveries = deliveries;
    p.updatedAt = now;
    if (bad.length === 0) { p.status = "published"; p.publishedAt = now; p.error = ""; }
    else { p.status = "failed"; p.error = bad.map((d) => d.error ?? "Failed.").join(" | ").slice(0, 600); if (deliveries.some((d) => d.ok)) p.error = `Posted to ${deliveries.filter((d) => d.ok).length} of ${deliveries.length} accounts. ${p.error}`.slice(0, 700); }
    return { ok: true as const, value: copy(p) };
  });
}

/** The cron pass: scheduled posts whose time has come are published, at most 20 per run (the rest wait for the next minute). */
export async function runDuePostsAsync(now = Date.now(), adapters: Partial<Record<PlatformKey, Adapter>> = {}): Promise<{ published: number; failed: number }> {
  const due = readDb().posts.filter((p) => p.status === "scheduled" && p.scheduledAt !== null && p.scheduledAt <= now).sort((a, b) => a.scheduledAt! - b.scheduledAt!).slice(0, 20);
  let published = 0, failed = 0;
  for (const p of due) {
    const r = await publishPostNow(p.brandId, p.id, now, adapters);
    if (r.ok && r.value.status === "published") published++; else failed++;
  }
  return { published, failed };
}
