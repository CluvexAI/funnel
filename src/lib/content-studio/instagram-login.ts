// Content Studio — "Instagram API with Instagram Login". This is Instagram's OWN consent screen
// (instagram.com/oauth/authorize) listing exactly what the app may do:
//   • View profile and access media (required)   instagram_business_basic
//   • Access and manage comments                 instagram_business_manage_comments
//   • Access and publish content                 instagram_business_content_publish
//   • Access and manage insights                 instagram_business_manage_insights
// It works for Instagram Professional (Business / Creator) accounts WITHOUT a linked Facebook Page.
// Config (.env.local): IG_APP_ID, IG_APP_SECRET (Meta app → Instagram → API setup with Instagram login),
// IG_REDIRECT_URI (default ${APP_ORIGIN}/api/auth/instagram/callback — add it to the app's valid redirect URIs).

import { appKey } from "@/lib/social/app-keys";

export const IG_SCOPES = [
  "instagram_business_basic",
  "instagram_business_manage_comments",
  "instagram_business_content_publish",
  "instagram_business_manage_insights",
];

export const IG_GRAPH = "https://graph.instagram.com/v22.0";

export interface InstagramConfig {
  appId: string | null;
  appSecret: string | null;
  redirectUri: string;
  appOrigin: string;
}

export function instagramConfig(): InstagramConfig {
  const appOrigin = (process.env.APP_ORIGIN || "http://localhost:3000").replace(/\/$/, "");
  return {
    appId: appKey("IG_APP_ID") || null,
    appSecret: appKey("IG_APP_SECRET") || null,
    redirectUri: process.env.IG_REDIRECT_URI?.trim() || `${appOrigin}/api/auth/instagram/callback`,
    appOrigin,
  };
}

export function instagramConfigured(): boolean {
  const c = instagramConfig();
  return Boolean(c.appId && c.appSecret);
}

export function buildInstagramAuthUrl(state: string): string {
  const c = instagramConfig();
  const url = new URL("https://www.instagram.com/oauth/authorize");
  url.searchParams.set("client_id", c.appId ?? "");
  url.searchParams.set("redirect_uri", c.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", IG_SCOPES.join(","));
  url.searchParams.set("state", state);
  url.searchParams.set("force_reauth", "true");
  return url.toString();
}

async function igJson<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => ({}))) as T & { error_message?: string; error?: { message?: string }; error_type?: string };
  if (!res.ok) {
    throw new Error(body.error_message || body.error?.message || `Instagram returned HTTP ${res.status}`);
  }
  return body;
}

/** Authorization code → short-lived token (1 h) → long-lived token (60 days). */
export async function exchangeInstagramCode(code: string): Promise<{ token: string; expiresAt: number; userId: string }> {
  const c = instagramConfig();
  const short = await igJson<{ access_token?: string; user_id?: number | string; data?: { access_token: string; user_id: number | string }[] }>(
    await fetch("https://api.instagram.com/oauth/access_token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: c.appId ?? "",
        client_secret: c.appSecret ?? "",
        grant_type: "authorization_code",
        redirect_uri: c.redirectUri,
        code,
      }),
      signal: AbortSignal.timeout(20_000),
    }),
  );
  const shortToken = short.access_token ?? short.data?.[0]?.access_token;
  const userId = String(short.user_id ?? short.data?.[0]?.user_id ?? "");
  if (!shortToken) throw new Error("Instagram returned no access token.");
  const longUrl = new URL("https://graph.instagram.com/access_token");
  longUrl.searchParams.set("grant_type", "ig_exchange_token");
  longUrl.searchParams.set("client_secret", c.appSecret ?? "");
  longUrl.searchParams.set("access_token", shortToken);
  const long = await igJson<{ access_token: string; expires_in?: number }>(await fetch(longUrl, { signal: AbortSignal.timeout(20_000) }));
  return { token: long.access_token, expiresAt: Date.now() + (long.expires_in ?? 60 * 86_400) * 1000, userId };
}

/** Long-lived tokens can be renewed once they are 24 h old and not yet expired. */
export async function refreshInstagramToken(token: string): Promise<{ token: string; expiresAt: number }> {
  const url = new URL("https://graph.instagram.com/refresh_access_token");
  url.searchParams.set("grant_type", "ig_refresh_token");
  url.searchParams.set("access_token", token);
  const r = await igJson<{ access_token: string; expires_in?: number }>(await fetch(url, { signal: AbortSignal.timeout(20_000) }));
  return { token: r.access_token, expiresAt: Date.now() + (r.expires_in ?? 60 * 86_400) * 1000 };
}

export async function fetchInstagramProfile(token: string): Promise<{ id: string; username: string; accountType: string; name: string }> {
  const url = new URL(`${IG_GRAPH}/me`);
  url.searchParams.set("fields", "user_id,username,account_type,name");
  url.searchParams.set("access_token", token);
  const p = await igJson<{ user_id?: string; id?: string; username?: string; account_type?: string; name?: string }>(await fetch(url, { signal: AbortSignal.timeout(20_000) }));
  return { id: String(p.user_id ?? p.id ?? ""), username: p.username ?? "", accountType: p.account_type ?? "", name: p.name ?? "" };
}
