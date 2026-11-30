// Content Studio — Publishers (plan §5, §10). Every platform sits behind one publisher
// interface so API policy changes are isolated. Official APIs only: Meta Graph API for
// Facebook Pages and Instagram (container flow), Google Business Profile API for Local
// Posts. Sandbox mode (`CS_PUBLISH_MODE=sandbox`, the default) simulates the platform so
// the whole pipeline — retries, idempotency, reconciler — can be exercised without live
// credentials and drilled with forced failures ([SIMULATE-FAIL], [SIMULATE-429]).

import { decrypt } from "@/lib/client-portals/crypto";
import type { MediaAsset, Platform, PostVariant, SocialConnection } from "./types";

export type ErrorClass = "retryable" | "needs_attention" | "fatal";

export class PublishError extends Error {
  errorClass: ErrorClass;
  status: number;
  constructor(message: string, errorClass: ErrorClass, status = 0) {
    super(message);
    this.errorClass = errorClass;
    this.status = status;
  }
}

/** Plan §10 error classification. */
export function classifyHttpError(status: number, message: string): ErrorClass {
  if (status === 429 || status === 408 || status >= 500) return "retryable";
  if (status === 401) return "needs_attention"; // expired/revoked token
  if (status === 403) return /permission|scope/i.test(message) ? "needs_attention" : "fatal";
  if (status === 400) return /policy|violation|prohibited/i.test(message) ? "fatal" : "needs_attention";
  if (status === 0) return "retryable"; // network
  return "retryable";
}

export interface PublishInput {
  variant: PostVariant;
  connection: SocialConnection;
  media: MediaAsset[];
  /** Public base URL for media ingestion (Instagram requires reachable URLs). */
  publicBaseUrl: string;
  now: number;
}

export interface PublishResult {
  externalId: string;
  permalink: string;
  /** IG containers etc. need follow-up polling — surfaced to the worker. */
  pendingUntil?: number;
}

export interface MetricsResult {
  reach: number;
  impressions: number;
  engagement: number;
  clicks: number;
  videoViews: number;
  shares: number;
  saves: number;
  calls: number;
  directionRequests: number;
}

export interface PlatformPublisher {
  platform: Platform;
  publish(input: PublishInput): Promise<PublishResult>;
  deletePost(connection: SocialConnection, externalId: string): Promise<void>;
  fetchMetrics(connection: SocialConnection, externalId: string, window: "24h" | "72h" | "7d"): Promise<MetricsResult>;
}

export const IG_DAILY_QUOTA = 50; // per IG account per rolling 24h — verify current cap

const GRAPH = "https://graph.facebook.com/v22.0";
const IG_LOGIN_GRAPH = "https://graph.instagram.com/v22.0";

/** Instagram connections made with "Log in with Instagram" use graph.instagram.com; Page-linked ones use graph.facebook.com. */
const igGraph = (c: SocialConnection): string => (c.extra?.login === "instagram" ? IG_LOGIN_GRAPH : GRAPH);

function tokenOf(connection: SocialConnection): string {
  try {
    return connection.encryptedToken ? decrypt(connection.encryptedToken) : "";
  } catch {
    return "";
  }
}

function mediaUrl(media: MediaAsset | undefined, publicBaseUrl: string): string {
  if (!media) return "";
  if (/^https?:\/\//i.test(media.storageUrl)) return media.storageUrl;
  return `${publicBaseUrl.replace(/\/$/, "")}${media.storageUrl.startsWith("/") ? "" : "/"}${media.storageUrl}`;
}

// ─── Facebook Page publisher (plan §5.1) ────────────────────────────────────

class FacebookPublisher implements PlatformPublisher {
  platform: Platform = "facebook";

  async publish(input: PublishInput): Promise<PublishResult> {
    const token = tokenOf(input.connection);
    if (!token) throw new PublishError("Facebook token missing — reconnect needed.", "needs_attention", 401);
    const pageId = input.connection.externalId;
    const caption = input.variant.caption;
    const image = input.media.find((m) => m.type === "image");
    // A draft can carry both a flyer and a reel: the format decides which one is posted.
    const wantsVideo = input.variant.format === "video" || input.variant.format === "reel";
    const video = wantsVideo || !image ? input.media.find((m) => m.type === "video") : undefined;

    let path = `/${pageId}/feed`;
    const body: Record<string, string> = { message: caption, access_token: token };
    if (video) {
      path = `/${pageId}/videos`;
      body.file_url = mediaUrl(video, input.publicBaseUrl);
      body.description = caption;
    } else if (image) {
      path = `/${pageId}/photos`;
      body.url = mediaUrl(image, input.publicBaseUrl);
      body.caption = caption;
    }
    if (input.variant.extra?.linkUrl) {
      body.link = input.variant.extra.linkUrl;
    }

    const res = await fetch(`${GRAPH}${path}`, {
      method: "POST",
      signal: AbortSignal.timeout(30_000),
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(body).toString(),
    });
    const data = (await res.json().catch(() => ({}))) as { id?: string; post_id?: string; error?: { message?: string } };
    if (!res.ok || data.error) {
      const message = data.error?.message || `Facebook publish failed (HTTP ${res.status})`;
      throw new PublishError(message, classifyHttpError(res.status, message), res.status);
    }
    const externalId = data.post_id || data.id || "";
    return {
      externalId,
      permalink: `https://www.facebook.com/${externalId.replace("_", "/posts/")}`,
    };
  }

  async deletePost(connection: SocialConnection, externalId: string): Promise<void> {
    const token = tokenOf(connection);
    const res = await fetch(`${GRAPH}/${externalId}?access_token=${encodeURIComponent(token)}`, {
      method: "DELETE",
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok && res.status !== 404) {
      throw new PublishError(`Facebook delete failed (HTTP ${res.status})`, classifyHttpError(res.status, ""), res.status);
    }
  }

  async fetchMetrics(connection: SocialConnection, externalId: string): Promise<MetricsResult> {
    const token = tokenOf(connection);
    const res = await fetch(
      `${GRAPH}/${externalId}/insights?metric=post_impressions,post_engaged_users,post_clicks,post_video_views&access_token=${encodeURIComponent(token)}`,
      { signal: AbortSignal.timeout(30_000) },
    );
    if (!res.ok) {
      throw new PublishError(`Facebook insights failed (HTTP ${res.status})`, classifyHttpError(res.status, ""), res.status);
    }
    const data = (await res.json()) as { data?: { name: string; values?: { value?: number }[] }[] };
    const get = (name: string) => data.data?.find((d) => d.name === name)?.values?.[0]?.value ?? 0;
    const impressions = get("post_impressions");
    const engagement = get("post_engaged_users");
    return {
      reach: impressions,
      impressions,
      engagement,
      clicks: get("post_clicks"),
      videoViews: get("post_video_views"),
      shares: 0,
      saves: 0,
      calls: 0,
      directionRequests: 0,
    };
  }
}

// ─── Instagram publisher — container flow (plan §5.1) ───────────────────────

class InstagramPublisher implements PlatformPublisher {
  platform: Platform = "instagram";

  async publish(input: PublishInput): Promise<PublishResult> {
    const token = tokenOf(input.connection);
    if (!token) throw new PublishError("Instagram token missing — reconnect needed.", "needs_attention", 401);
    const igId = input.connection.externalId;
    const G = igGraph(input.connection);
    const image = input.media.find((m) => m.type === "image");
    const video = input.media.find((m) => m.type === "video");
    const isReel = Boolean(video) && (input.variant.format === "reel" || input.variant.format === "video" || !image);

    if (!image && !video) {
      throw new PublishError("Instagram requires media.", "fatal", 400);
    }

    // 1. Create the media container.
    const containerBody: Record<string, string> = {
      caption: input.variant.caption,
      access_token: token,
      media_type: isReel ? "REELS" : "IMAGE",
    };
    if (isReel && video) containerBody.video_url = mediaUrl(video, input.publicBaseUrl);
    else if (image) containerBody.image_url = mediaUrl(image, input.publicBaseUrl);

    const createRes = await fetch(`${G}/${igId}/media`, {
      method: "POST",
      signal: AbortSignal.timeout(30_000),
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(containerBody).toString(),
    });
    const created = (await createRes.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
    if (!createRes.ok || created.error) {
      const message = created.error?.message || `Instagram container failed (HTTP ${createRes.status})`;
      throw new PublishError(message, classifyHttpError(createRes.status, message), createRes.status);
    }
    const containerId = created.id ?? "";

    // 2. Poll container status until FINISHED (video processing can take minutes).
    const deadline = Date.now() + (isReel ? 5 * 60_000 : 60_000);
    while (Date.now() < deadline) {
      const statusRes = await fetch(`${G}/${containerId}?fields=status_code&access_token=${encodeURIComponent(token)}`, {
        signal: AbortSignal.timeout(30_000),
      });
      const status = (await statusRes.json().catch(() => ({}))) as { status_code?: string; error?: { message?: string } };
      if (status.status_code === "FINISHED") break;
      if (status.status_code === "ERROR" || status.error) {
        throw new PublishError(
          status.error?.message || "Instagram media processing failed.",
          "needs_attention",
          400,
        );
      }
      await new Promise((r) => setTimeout(r, 5000));
    }

    // 3. Publish the container.
    const publishRes = await fetch(`${G}/${igId}/media_publish`, {
      method: "POST",
      signal: AbortSignal.timeout(30_000),
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ creation_id: containerId, access_token: token }).toString(),
    });
    const published = (await publishRes.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
    if (!publishRes.ok || published.error) {
      const message = published.error?.message || `Instagram publish failed (HTTP ${publishRes.status})`;
      throw new PublishError(message, classifyHttpError(publishRes.status, message), publishRes.status);
    }
    return {
      externalId: published.id ?? "",
      permalink: `https://www.instagram.com/p/${(published.id ?? "").slice(0, 12)}/`,
    };
  }

  async deletePost(connection: SocialConnection, externalId: string): Promise<void> {
    const token = tokenOf(connection);
    const G = igGraph(connection);
    const res = await fetch(`${G}/${externalId}?access_token=${encodeURIComponent(token)}`, {
      method: "DELETE",
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok && res.status !== 404) {
      throw new PublishError(`Instagram delete failed (HTTP ${res.status})`, classifyHttpError(res.status, ""), res.status);
    }
  }

  async fetchMetrics(connection: SocialConnection, externalId: string): Promise<MetricsResult> {
    const token = tokenOf(connection);
    const G = igGraph(connection);
    const res = await fetch(
      `${G}/${externalId}/insights?metric=impressions,reach,engagement,saved,video_views&access_token=${encodeURIComponent(token)}`,
      { signal: AbortSignal.timeout(30_000) },
    );
    if (!res.ok) {
      throw new PublishError(`Instagram insights failed (HTTP ${res.status})`, classifyHttpError(res.status, ""), res.status);
    }
    const data = (await res.json()) as { data?: { name: string; values?: { value?: number }[] }[] };
    const get = (name: string) => data.data?.find((d) => d.name === name)?.values?.[0]?.value ?? 0;
    return {
      reach: get("reach"),
      impressions: get("impressions"),
      engagement: get("engagement"),
      clicks: 0,
      videoViews: get("video_views"),
      shares: 0,
      saves: get("saved"),
      calls: 0,
      directionRequests: 0,
    };
  }
}

// ─── Google Business Profile publisher — Local Posts (plan §5.2) ────────────

class GbpPublisher implements PlatformPublisher {
  platform: Platform = "gbp";

  private base(connection: SocialConnection): string {
    const accountId = String(connection.extra?.accountId ?? "");
    return `https://mybusiness.googleapis.com/v4/${accountId}/${connection.externalId}/localPosts`;
  }

  async publish(input: PublishInput): Promise<PublishResult> {
    const token = tokenOf(input.connection);
    if (!token) throw new PublishError("Google token missing — reconnect needed.", "needs_attention", 401);
    const v = input.variant;
    const postType = (v.extra?.gbpPostType ?? "whats_new").toUpperCase();
    const image = input.media.find((m) => m.type === "image");
    const body: Record<string, unknown> = {
      topicType: postType,
      languageCode: "en",
      summary: v.caption.slice(0, 1500),
    };
    if (image) body.media = [{ mediaFormat: "PHOTO", sourceUrl: mediaUrl(image, input.publicBaseUrl) }];
    if (v.extra?.ctaButton) {
      body.callToAction = {
        actionType: v.extra.ctaButton.toUpperCase().replace(/ /g, "_"),
        url: v.extra.linkUrl || input.publicBaseUrl,
      };
    }
    if (postType === "OFFER") body.offer = { couponCode: "", redeemableOnline: false, termsConditions: v.extra.offerDetails ?? "" };
    if (postType === "EVENT") body.event = { title: v.caption.slice(0, 60), schedule: { startDate: {}, endDate: {} } };

    const res = await fetch(this.base(input.connection), {
      method: "POST",
      signal: AbortSignal.timeout(30_000),
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as { name?: string; error?: { message?: string } };
    if (!res.ok || data.error) {
      const message = data.error?.message || `GBP publish failed (HTTP ${res.status})`;
      throw new PublishError(message, classifyHttpError(res.status, message), res.status);
    }
    return {
      externalId: data.name ?? "",
      permalink: `https://business.google.com/posts/${data.name ?? ""}`,
    };
  }

  async deletePost(connection: SocialConnection, externalId: string): Promise<void> {
    const token = tokenOf(connection);
    const res = await fetch(`https://mybusiness.googleapis.com/v4/${externalId}`, {
      method: "DELETE",
      signal: AbortSignal.timeout(30_000),
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok && res.status !== 404) {
      throw new PublishError(`GBP delete failed (HTTP ${res.status})`, classifyHttpError(res.status, ""), res.status);
    }
  }

  async fetchMetrics(connection: SocialConnection, externalId: string): Promise<MetricsResult> {
    const token = tokenOf(connection);
    const res = await fetch(`https://mybusiness.googleapis.com/v4/${externalId}`, {
      signal: AbortSignal.timeout(30_000),
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      throw new PublishError(`GBP metrics failed (HTTP ${res.status})`, classifyHttpError(res.status, ""), res.status);
    }
    const data = (await res.json()) as { searchData?: { views?: number }; callToAction?: { totalInteractions?: number } };
    const views = data.searchData?.views ?? 0;
    return {
      reach: views,
      impressions: views,
      engagement: data.callToAction?.totalInteractions ?? 0,
      clicks: data.callToAction?.totalInteractions ?? 0,
      videoViews: 0,
      shares: 0,
      saves: 0,
      calls: 0,
      directionRequests: 0,
    };
  }
}

// ─── LinkedIn publisher (personal profile, w_member_social) ─────────────────

const LI_VERSION = "202411";

function liHeaders(token: string, json = true): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    "LinkedIn-Version": LI_VERSION,
    "X-Restli-Protocol-Version": "2.0.0",
    ...(json ? { "Content-Type": "application/json" } : {}),
  };
}

class LinkedInPublisher implements PlatformPublisher {
  platform: Platform = "linkedin";

  /** Registers an image upload, sends the bytes, and returns the image URN to attach to the post. */
  private async uploadImage(token: string, owner: string, url: string): Promise<string> {
    const init = await fetch("https://api.linkedin.com/rest/images?action=initializeUpload", {
      method: "POST",
      signal: AbortSignal.timeout(30_000),
      headers: liHeaders(token),
      body: JSON.stringify({ initializeUploadRequest: { owner } }),
    });
    const d = (await init.json().catch(() => ({}))) as { value?: { uploadUrl?: string; image?: string }; message?: string };
    if (!init.ok || !d.value?.uploadUrl || !d.value.image) {
      const message = d.message || `LinkedIn image upload could not start (HTTP ${init.status})`;
      throw new PublishError(message, classifyHttpError(init.status, message), init.status);
    }
    const src = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!src.ok) throw new PublishError(`Could not read the image to upload (HTTP ${src.status}).`, "retryable", src.status);
    const put = await fetch(d.value.uploadUrl, { method: "PUT", signal: AbortSignal.timeout(60_000), headers: { Authorization: `Bearer ${token}` }, body: Buffer.from(await src.arrayBuffer()) });
    if (!put.ok) throw new PublishError(`LinkedIn image upload failed (HTTP ${put.status})`, classifyHttpError(put.status, ""), put.status);
    return d.value.image;
  }

  async publish(input: PublishInput): Promise<PublishResult> {
    const token = tokenOf(input.connection);
    if (!token) throw new PublishError("LinkedIn token missing — reconnect needed.", "needs_attention", 401);
    const v = input.variant;
    const author = `urn:li:person:${input.connection.externalId}`;
    const tags = (v.hashtags ?? []).map((h) => (h.startsWith("#") ? h : `#${h}`)).join(" ");
    const commentary = [v.caption, tags].filter(Boolean).join("\n\n").slice(0, 3000);
    const image = input.media.find((m) => m.type === "image");
    const body: Record<string, unknown> = {
      author,
      commentary,
      visibility: "PUBLIC",
      distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
      lifecycleState: "PUBLISHED",
      isReshareDisabledByAuthor: false,
    };
    if (image) {
      const id = await this.uploadImage(token, author, mediaUrl(image, input.publicBaseUrl));
      body.content = { media: { id, altText: (image.altText || v.extra?.altText || "").slice(0, 300) } };
    }
    const res = await fetch("https://api.linkedin.com/rest/posts", {
      method: "POST",
      signal: AbortSignal.timeout(30_000),
      headers: liHeaders(token),
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      const message = data.message || `LinkedIn publish failed (HTTP ${res.status})`;
      throw new PublishError(message, classifyHttpError(res.status, message), res.status);
    }
    const urn = res.headers.get("x-restli-id") ?? "";
    return { externalId: urn, permalink: urn ? `https://www.linkedin.com/feed/update/${urn}` : "https://www.linkedin.com/feed/" };
  }

  async deletePost(connection: SocialConnection, externalId: string): Promise<void> {
    const res = await fetch(`https://api.linkedin.com/rest/posts/${encodeURIComponent(externalId)}`, {
      method: "DELETE",
      signal: AbortSignal.timeout(30_000),
      headers: liHeaders(tokenOf(connection), false),
    });
    if (!res.ok && res.status !== 404) throw new PublishError(`LinkedIn delete failed (HTTP ${res.status})`, classifyHttpError(res.status, ""), res.status);
  }

  /** LinkedIn gives no post analytics for personal profiles through this API — report zeros. */
  async fetchMetrics(): Promise<MetricsResult> {
    return { reach: 0, impressions: 0, engagement: 0, clicks: 0, videoViews: 0, shares: 0, saves: 0, calls: 0, directionRequests: 0 };
  }
}

// ─── Sandbox publisher (default) — deterministic, drill-friendly ────────────

function sandboxSeed(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
  return h >>> 0;
}

class SandboxPublisher implements PlatformPublisher {
  constructor(public platform: Platform) {}

  async publish(input: PublishInput): Promise<PublishResult> {
    const caption = input.variant.caption;
    // Failure drills (plan §16): forced 5xx / 429 / fatal markers in the caption.
    if (caption.includes("[SIMULATE-429]")) {
      throw new PublishError("Simulated rate limit (429).", "retryable", 429);
    }
    if (caption.includes("[SIMULATE-FAIL]")) {
      throw new PublishError("Simulated transient platform failure (503).", "retryable", 503);
    }
    if (caption.includes("[SIMULATE-POLICY]")) {
      throw new PublishError("Simulated policy violation.", "fatal", 400);
    }
    if (caption.includes("[SIMULATE-TOKEN]")) {
      throw new PublishError("Simulated expired token.", "needs_attention", 401);
    }
    const externalId = `sandbox_${this.platform}_${sandboxSeed(input.variant.id + input.now)}`;
    return {
      externalId,
      permalink: `https://sandbox.${this.platform}.example/${externalId}`,
    };
  }

  async deletePost(_connection: SocialConnection, _externalId: string): Promise<void> {
    /* no-op in sandbox */
  }

  async fetchMetrics(_connection: SocialConnection, externalId: string, window: "24h" | "72h" | "7d"): Promise<MetricsResult> {
    const seed = sandboxSeed(externalId + window);
    const base = 200 + (seed % 1800);
    return {
      reach: base,
      impressions: Math.round(base * 1.4),
      engagement: Math.round(base * 0.12),
      clicks: Math.round(base * 0.05),
      videoViews: this.platform === "instagram" ? Math.round(base * 2.2) : Math.round(base * 0.4),
      shares: Math.round(base * 0.02),
      saves: this.platform === "instagram" ? Math.round(base * 0.04) : Math.round(base * 0.01),
      calls: this.platform === "gbp" ? Math.round(base * 0.03) : 0,
      directionRequests: this.platform === "gbp" ? Math.round(base * 0.02) : 0,
    };
  }
}

const LIVE: Record<Platform, () => PlatformPublisher> = {
  facebook: () => new FacebookPublisher(),
  instagram: () => new InstagramPublisher(),
  gbp: () => new GbpPublisher(),
  linkedin: () => new LinkedInPublisher(),
};

/** Live only when explicitly enabled AND the connection carries a token; sandbox otherwise. */
export function getPublisher(platform: Platform, connection?: SocialConnection | null): PlatformPublisher {
  const mode = (process.env.CS_PUBLISH_MODE || "sandbox").toLowerCase();
  const hasToken = Boolean(connection?.encryptedToken);
  if (mode === "live" && hasToken) return LIVE[platform]();
  return new SandboxPublisher(platform);
}

/** Instagram per-24h publishing quota check (plan §5.1). */
export function igQuotaExceeded(publishedLast24h: number): boolean {
  return publishedLast24h >= IG_DAILY_QUOTA;
}

export { FacebookPublisher, InstagramPublisher, GbpPublisher, LinkedInPublisher, SandboxPublisher };
