// Facebook re-auth — Marketing API client (code → token → long-lived token, /me,
// /me/adaccounts, permission revoke). The app secret is only ever sent to graph.facebook.com.

import { getConfig } from "./config";
import { classifyGraphError, type GraphErrorInfo } from "./logic";

const GRAPH_HOST = "https://graph.facebook.com";

/**
 * Versioned Graph API base — every call (token exchange, /me, /me/adaccounts,
 * permission revoke, Marketing API) is built from this so the API version lives in
 * exactly one place: FB_API_VERSION (default v26.0). Unversioned calls hit whatever
 * retired version Meta serves by default (error #2635).
 */
export function graphBase(): string {
  return `${GRAPH_HOST}/${getConfig().graphVersion}`;
}

export class FacebookApiError extends Error {
  info: GraphErrorInfo;
  constructor(info: GraphErrorInfo) {
    super(info.message);
    this.info = info;
  }
}

export async function graphGet(pathname: string, params: Record<string, string>): Promise<unknown> {
  const url = new URL(`${graphBase()}${pathname}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url.toString(), { method: "GET" });
  const body: unknown = await res.json().catch(() => ({}));
  if (!res.ok) throw new FacebookApiError(classifyGraphError(res.status, body));
  return body;
}

export interface AdAccountSummary {
  id: string;
  name: string;
  accountId: string;
  currency: string;
  timezoneName: string;
}

export interface BusinessSummary {
  id: string;
  name: string;
}

export interface FbProfile {
  id: string;
  name: string;
  pictureUrl: string;
}

export interface FbPageSummary {
  id: string;
  name: string;
  category: string;
  pictureUrl: string;
  /** The tasks the person has on the Page (ADVERTISE, MANAGE, …). */
  tasks: string[];
}

/** /me + profile picture — the identity row of the connect panel. */
export async function fetchProfile(accessToken: string): Promise<FbProfile> {
  const body = (await graphGet("/me", {
    access_token: accessToken,
    fields: "id,name,picture.width(96).height(96)",
  })) as { id: string; name: string; picture?: { data?: { url?: string } } };
  return { id: body.id, name: body.name, pictureUrl: body.picture?.data?.url ?? "" };
}

/** /me/accounts — the Facebook Pages the person can act on (real Graph data). */
export async function fetchPages(accessToken: string): Promise<FbPageSummary[]> {
  const body = (await graphGet("/me/accounts", {
    access_token: accessToken,
    fields: "id,name,category,picture.width(96).height(96),tasks",
    limit: "100",
  })) as {
    data?: {
      id: string;
      name: string;
      category?: string;
      tasks?: string[];
      picture?: { data?: { url?: string } };
    }[];
  };
  return (body.data ?? []).map((p) => ({
    id: p.id,
    name: p.name,
    category: p.category ?? "",
    pictureUrl: p.picture?.data?.url ?? "",
    tasks: p.tasks ?? [],
  }));
}

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: unknown;
}

/** Exchange the authorization code for a short-lived token (app secret server-side only). */
export async function exchangeCode(code: string, redirectUri: string): Promise<{ token: string; expiresAt: number }> {
  const cfg = getConfig();
  const body = await graphGet("/oauth/access_token", {
    client_id: cfg.appId ?? "",
    client_secret: cfg.appSecret ?? "",
    redirect_uri: redirectUri,
    code,
  });
  const t = body as TokenResponse;
  if (!t.access_token) throw new FacebookApiError({ tokenDead: true, permissionLost: false, message: "No access token returned" });
  return { token: t.access_token, expiresAt: Date.now() + (t.expires_in ?? 3600) * 1000 };
}

/** Exchange for a long-lived token (~60 days). */
export async function exchangeLongLived(shortToken: string): Promise<{ token: string; expiresAt: number }> {
  const cfg = getConfig();
  const body = await graphGet("/oauth/access_token", {
    grant_type: "fb_exchange_token",
    client_id: cfg.appId ?? "",
    client_secret: cfg.appSecret ?? "",
    fb_exchange_token: shortToken,
  });
  const t = body as TokenResponse;
  if (!t.access_token) throw new FacebookApiError({ tokenDead: true, permissionLost: false, message: "No long-lived token returned" });
  return { token: t.access_token, expiresAt: Date.now() + (t.expires_in ?? 60 * 86_400) * 1000 };
}

export async function fetchMe(accessToken: string): Promise<{ id: string; name: string }> {
  const body = (await graphGet("/me", { access_token: accessToken, fields: "id,name" })) as { id: string; name: string };
  return { id: body.id, name: body.name };
}

export async function fetchAdAccounts(accessToken: string): Promise<AdAccountSummary[]> {
  // Raw Graph fields are snake_case; map them onto the camelCase summary shape.
  const body = (await graphGet("/me/adaccounts", {
    access_token: accessToken,
    fields: "id,name,account_id,currency,timezone_name",
  })) as { data?: { id: string; name: string; account_id?: string; currency?: string; timezone_name?: string }[] };
  return (body.data ?? []).map((a) => ({
    id: a.id,
    name: a.name,
    accountId: a.account_id ?? a.id,
    currency: a.currency ?? "",
    timezoneName: a.timezone_name ?? "",
  }));
}

/** /me/businesses — the Business portfolios that own assets (datasets live here). */
export async function fetchBusinesses(accessToken: string): Promise<BusinessSummary[]> {
  const body = (await graphGet("/me/businesses", {
    access_token: accessToken,
    fields: "id,name",
    limit: "100",
  })) as { data?: { id?: string; name?: string }[] };
  return (body.data ?? [])
    .map((b) => ({ id: String(b.id ?? ""), name: String(b.name ?? "") }))
    .filter((b) => b.id);
}

/** DELETE /me/permissions — revoke our grant on Facebook's side (Disconnect Facebook). */
export async function revokePermissions(accessToken: string): Promise<void> {
  const url = new URL(`${graphBase()}/me/permissions`);
  url.searchParams.set("access_token", accessToken);
  const res = await fetch(url.toString(), { method: "DELETE" });
  if (!res.ok) {
    const body: unknown = await res.json().catch(() => ({}));
    const info = classifyGraphError(res.status, body);
    // Revocation of an already-dead token is fine — only surface real failures.
    if (!info.tokenDead) throw new FacebookApiError(info);
  }
}

/**
 * The Facebook Login dialog URL (facebook.com/…/dialog/oauth) exactly as specified:
 * client_id, redirect_uri, response_type=code, display=popup, state, scope.
 * With FB_CONFIG_ID set (Facebook Login for Business) the business configuration supplies
 * the permissions and asset access, so `config_id` replaces the `scope` parameter.
 * Facebook hosts the page itself — its normal "Continue as …" screen when the visitor is
 * logged in, Facebook's own login form inside the popup when not. We never add
 * auth_type=reauthenticate and never render or collect anything from Facebook's screens.
 */
export function buildDialogUrl(state: string, scopes?: string[], configId?: string | null): string {
  const cfg = getConfig();
  const url = new URL(`https://www.facebook.com/${cfg.graphVersion}/dialog/oauth`);
  url.searchParams.set("client_id", cfg.appId ?? "");
  url.searchParams.set("redirect_uri", cfg.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("display", "popup");
  url.searchParams.set("state", state);
  if (configId) {
    // Facebook Login for Business: the configuration (made in the Meta dashboard) carries the permissions.
    url.searchParams.set("config_id", configId);
  } else if (scopes) {
    // Explicit scopes (Content Studio posting) always win over the ads-only business configuration.
    url.searchParams.set("scope", scopes.join(","));
  } else if (cfg.configId) {
    url.searchParams.set("config_id", cfg.configId);
  } else {
    url.searchParams.set("scope", cfg.scopes.join(","));
  }
  return url.toString();
}
