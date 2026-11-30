// Set a thumbnail on a video of the reseller's own connected YouTube channel (Data API thumbnails.set, 50 quota units a call), and list the channel's recent
// videos to pick from. Only the channel's own videos are ever read or changed, and only when the user clicks. `fetcher` is replaced only in tests.

export type YouTubeFail = "unverified" | "reconnect" | "quota" | "not_found" | "failed";
export class YouTubeError extends Error {
  constructor(message: string, public kind: YouTubeFail, public status = 0) { super(message); }
}

interface ApiError { error?: { message?: string; errors?: { reason?: string }[] } }

/** Maps what YouTube answered to a message a person can act on. */
export function mapYouTubeError(status: number, body: ApiError | null): YouTubeError {
  const reason = body?.error?.errors?.[0]?.reason ?? "";
  if (status === 401) return new YouTubeError("The YouTube sign-in has expired. Reconnect the channel in Social Media.", "reconnect", 401);
  if (status === 403 && (reason === "quotaExceeded" || reason === "rateLimitExceeded" || reason === "dailyLimitExceeded")) return new YouTubeError("YouTube's daily limit for this connection is used up. Try again tomorrow.", "quota", 403);
  if (status === 403 && /forbidden|thumbnail/i.test(`${reason} ${body?.error?.message ?? ""}`)) return new YouTubeError("Your channel must be verified to use custom thumbnails. Verify it at youtube.com/verify, then try again.", "unverified", 403);
  if (status === 403) return new YouTubeError("YouTube did not allow this change. Check that the video belongs to the connected channel and that the channel is verified.", "unverified", 403);
  if (status === 404) return new YouTubeError("That video was not found on the connected channel.", "not_found", 404);
  return new YouTubeError(`YouTube answered with an error (HTTP ${status}).`, "failed", status);
}

/** YouTube video thumbnails are 16:9. Another shape would be cropped by YouTube, so only 16:9 designs are sent. */
export const isYouTubeShape = (spec: { aspect?: string }): boolean => (spec.aspect ?? "16:9") === "16:9";

export const isVideoId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{6,20}$/.test(v);

/** Uploads a JPG/PNG (under 2 MB) as the thumbnail of one video. */
export async function setThumbnail(args: { token: string; videoId: string; bytes: Uint8Array; contentType: "image/jpeg" | "image/png" }, fetcher: typeof fetch = fetch): Promise<void> {
  if (!isVideoId(args.videoId)) throw new YouTubeError("That is not a YouTube video ID.", "not_found", 400);
  if (args.bytes.length > 2 * 1024 * 1024) throw new YouTubeError("The thumbnail is over YouTube's 2 MB limit.", "failed", 413);
  const res = await fetcher(`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(args.videoId)}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${args.token}`, "Content-Type": args.contentType, "Content-Length": String(args.bytes.length) },
    body: args.bytes as BodyInit,
    signal: AbortSignal.timeout(60_000),
  });
  if (res.ok) return;
  throw mapYouTubeError(res.status, (await res.json().catch(() => null)) as ApiError | null);
}

export interface ChannelVideo { id: string; title: string; thumb: string; publishedAt: string }

/** The channel's recent uploads (newest first). */
export async function listVideos(token: string, fetcher: typeof fetch = fetch): Promise<ChannelVideo[]> {
  const get = async (url: string) => {
    const res = await fetcher(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000) });
    const body = (await res.json().catch(() => null)) as (ApiError & Record<string, unknown>) | null;
    if (!res.ok) throw mapYouTubeError(res.status, body);
    return body ?? {};
  };
  const ch = (await get("https://www.googleapis.com/youtube/v3/channels?part=contentDetails&mine=true")) as { items?: { contentDetails?: { relatedPlaylists?: { uploads?: string } } }[] };
  const uploads = ch.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
  if (!uploads) return [];
  const pl = (await get(`https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&maxResults=20&playlistId=${encodeURIComponent(uploads)}`)) as { items?: { snippet?: { title?: string; publishedAt?: string; resourceId?: { videoId?: string }; thumbnails?: Record<string, { url?: string }> } }[] };
  return (pl.items ?? []).flatMap((i): ChannelVideo[] => {
    const id = i.snippet?.resourceId?.videoId;
    if (!isVideoId(id)) return [];
    return [{ id, title: (i.snippet?.title ?? "").slice(0, 120), thumb: i.snippet?.thumbnails?.medium?.url ?? i.snippet?.thumbnails?.default?.url ?? "", publishedAt: i.snippet?.publishedAt ?? "" }];
  });
}
