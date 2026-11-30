// Social Media app: YouTube sign-in (Google). It uses the same Google app as Business Profile, with the YouTube scopes. After sign-in the channels of the Google account are listed to pick from.
// Only identity and YouTube scopes are asked for (no Ads, Drive or Gmail).

import type { GrantCandidate } from "@/lib/content-studio/social-grants";

export const YOUTUBE_SCOPES = [
  "openid", "email", "profile",
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/youtube.force-ssl",
  "https://www.googleapis.com/auth/yt-analytics.readonly",
];

interface ChannelsResponse { items?: { id: string; snippet?: { title?: string; customUrl?: string } }[]; error?: { message?: string } }

/** The channels the signed-in Google account owns. `fetcher` is only replaced in tests. */
export async function youtubeCandidates(accessToken: string, refreshToken: string | null, expiresAt: number, fetcher: typeof fetch = fetch): Promise<{ candidates: GrantCandidate[]; error?: string }> {
  try {
    const res = await fetcher("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true&maxResults=50", { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(20_000) });
    const body = (await res.json().catch(() => ({}))) as ChannelsResponse;
    if (!res.ok) return { candidates: [], error: body.error?.message || `YouTube answered HTTP ${res.status}.` };
    return {
      candidates: (body.items ?? []).map((c): GrantCandidate => ({
        kind: "youtube", id: c.id, label: c.snippet?.title || c.id, sub: c.snippet?.customUrl ? `YouTube channel · ${c.snippet.customUrl}` : "YouTube channel",
        token: accessToken, expiresAt, refreshToken: refreshToken ?? undefined,
      })),
    };
  } catch (e) {
    return { candidates: [], error: e instanceof Error ? e.message : "Could not list YouTube channels." };
  }
}
