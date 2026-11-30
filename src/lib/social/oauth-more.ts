// Social Media app: the sign-in for TikTok, Pinterest and Threads. Same shape as the LinkedIn flow: the popup opens the platform's own consent screen, the callback trades the code for tokens
// on the SERVER, and leaves a short-lived grant (tokens stay here, the browser gets only labels). The app credentials are the admin's, set in the server environment:
//   TIKTOK_CLIENT_KEY / TIKTOK_CLIENT_SECRET, PINTEREST_APP_ID / PINTEREST_APP_SECRET, THREADS_APP_ID / THREADS_APP_SECRET.
// The redirect address to register with each platform is APP_ORIGIN + /api/social/oauth/<platform>/callback.

import type { GrantCandidate } from "@/lib/content-studio/social-grants";

import { appKey, type AppKeyName } from "./app-keys";
export type SimpleProvider = "tiktok" | "pinterest" | "threads";
export const SIMPLE_PROVIDERS: readonly SimpleProvider[] = ["tiktok", "pinterest", "threads"];
export const isSimpleProvider = (p: string): p is SimpleProvider => (SIMPLE_PROVIDERS as readonly string[]).includes(p);

type Fetcher = typeof fetch;
export interface ProviderTokens { accessToken: string; refreshToken: string | null; expiresAt: number | null; userId: string }

export class OAuthError extends Error {}

const origin = () => (process.env.APP_ORIGIN || "http://localhost:3000").replace(/\/$/, "");
export const callbackUrl = (p: SimpleProvider) => `${origin()}/api/social/oauth/${p}/callback`;
export const appOrigin = origin;

const creds = (p: SimpleProvider): { id: string; secret: string } | null => {
  const [i, s] = { tiktok: ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"], pinterest: ["PINTEREST_APP_ID", "PINTEREST_APP_SECRET"], threads: ["THREADS_APP_ID", "THREADS_APP_SECRET"] }[p];
  const id = appKey(i as AppKeyName), secret = appKey(s as AppKeyName);
  return id && secret ? { id, secret } : null;
};
export const providerConfigured = (p: SimpleProvider): boolean => creds(p) !== null;

export const SCOPES: Record<SimpleProvider, string> = {
  tiktok: "user.info.basic,video.publish,video.upload,video.list",
  pinterest: "user_accounts:read,boards:read,pins:read,pins:write",
  threads: "threads_basic,threads_content_publish,threads_manage_replies,threads_read_replies,threads_manage_insights",
};

export function buildAuthUrl(p: SimpleProvider, state: string): string {
  const c = creds(p);
  if (!c) throw new OAuthError(`${p} is not configured.`);
  const u = new URL({ tiktok: "https://www.tiktok.com/v2/auth/authorize/", pinterest: "https://www.pinterest.com/oauth/", threads: "https://threads.net/oauth/authorize" }[p]);
  u.searchParams.set(p === "tiktok" ? "client_key" : "client_id", c.id);
  u.searchParams.set("redirect_uri", callbackUrl(p));
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", SCOPES[p]);
  u.searchParams.set("state", state);
  return u.toString();
}

async function json<T>(res: Response, what: string): Promise<T> {
  const j = (await res.json().catch(() => ({}))) as T & { error?: unknown; error_description?: string; message?: string };
  if (!res.ok) throw new OAuthError(`${what} answered HTTP ${res.status}${j.error_description ? `: ${j.error_description}` : j.message ? `: ${j.message}` : ""}`.slice(0, 220));
  return j;
}
const form = (o: Record<string, string>) => new URLSearchParams(o).toString();
const post = (url: string, body: string, headers: Record<string, string> = {}, f: Fetcher) =>
  f(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", ...headers }, body, signal: AbortSignal.timeout(20_000) });

/** Trades the code for tokens (server side). `f` is only replaced in tests. */
export async function exchange(p: SimpleProvider, code: string, now = Date.now(), f: Fetcher = fetch): Promise<ProviderTokens> {
  const c = creds(p);
  if (!c) throw new OAuthError(`${p} is not configured.`);
  if (p === "tiktok") {
    const j = await json<{ access_token?: string; refresh_token?: string; expires_in?: number; open_id?: string }>(
      await post("https://open.tiktokapis.com/v2/oauth/token/", form({ client_key: c.id, client_secret: c.secret, code, grant_type: "authorization_code", redirect_uri: callbackUrl(p) }), {}, f), "TikTok");
    if (!j.access_token || !j.open_id) throw new OAuthError("TikTok did not return a sign-in.");
    return { accessToken: j.access_token, refreshToken: j.refresh_token ?? null, expiresAt: j.expires_in ? now + j.expires_in * 1000 : null, userId: j.open_id };
  }
  if (p === "pinterest") {
    const basic = Buffer.from(`${c.id}:${c.secret}`).toString("base64");
    const j = await json<{ access_token?: string; refresh_token?: string; expires_in?: number }>(
      await post("https://api.pinterest.com/v5/oauth/token", form({ grant_type: "authorization_code", code, redirect_uri: callbackUrl(p) }), { Authorization: `Basic ${basic}` }, f), "Pinterest");
    if (!j.access_token) throw new OAuthError("Pinterest did not return a sign-in.");
    return { accessToken: j.access_token, refreshToken: j.refresh_token ?? null, expiresAt: j.expires_in ? now + j.expires_in * 1000 : null, userId: "" };
  }
  // Threads: a short-lived token, then a long-lived one (about 60 days).
  const short = await json<{ access_token?: string; user_id?: string | number }>(
    await post("https://graph.threads.net/oauth/access_token", form({ client_id: c.id, client_secret: c.secret, grant_type: "authorization_code", redirect_uri: callbackUrl(p), code }), {}, f), "Threads");
  if (!short.access_token) throw new OAuthError("Threads did not return a sign-in.");
  const long = await json<{ access_token?: string; expires_in?: number }>(
    await f(`https://graph.threads.net/access_token?${form({ grant_type: "th_exchange_token", client_secret: c.secret, access_token: short.access_token })}`, { signal: AbortSignal.timeout(20_000) }), "Threads");
  return { accessToken: long.access_token ?? short.access_token, refreshToken: null, expiresAt: long.expires_in ? now + long.expires_in * 1000 : null, userId: String(short.user_id ?? "") };
}

const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

/** What the signed-in person can connect: their TikTok profile, their Threads profile, or their Pinterest boards. */
export async function candidates(p: SimpleProvider, t: ProviderTokens, f: Fetcher = fetch): Promise<GrantCandidate[]> {
  const base = { token: t.accessToken, expiresAt: t.expiresAt, refreshToken: t.refreshToken ?? undefined };
  if (p === "tiktok") {
    const j = await json<{ data?: { user?: { open_id?: string; display_name?: string } } }>(await f("https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name", { headers: auth(t.accessToken), signal: AbortSignal.timeout(20_000) }), "TikTok");
    const u = j.data?.user;
    return [{ kind: "tiktok", id: u?.open_id || t.userId, label: u?.display_name || "TikTok account", sub: "TikTok profile", ...base }];
  }
  if (p === "threads") {
    const j = await json<{ id?: string; username?: string; name?: string }>(await f("https://graph.threads.net/v1.0/me?fields=id,username,name", { headers: auth(t.accessToken), signal: AbortSignal.timeout(20_000) }), "Threads");
    return [{ kind: "threads", id: j.id || t.userId, label: j.username ? `@${j.username}` : j.name || "Threads account", sub: "Threads profile", ...base }];
  }
  const me = await json<{ username?: string }>(await f("https://api.pinterest.com/v5/user_account", { headers: auth(t.accessToken), signal: AbortSignal.timeout(20_000) }), "Pinterest");
  const boards = await json<{ items?: { id: string; name?: string }[] }>(await f("https://api.pinterest.com/v5/boards?page_size=100", { headers: auth(t.accessToken), signal: AbortSignal.timeout(20_000) }), "Pinterest");
  return (boards.items ?? []).map((b): GrantCandidate => ({ kind: "pinterest", id: b.id, label: b.name || b.id, sub: `Pinterest board${me.username ? ` · @${me.username}` : ""}`, ...base, extra: { boardId: b.id, username: me.username ?? "" } }));
}
