// Google sign-in — OAuth client (code → tokens, userinfo, Google Ads account discovery,
// token refresh and revocation). The client secret is only ever sent to
// oauth2.googleapis.com; every screen of the sign-in itself is hosted by Google.

import { getConfig } from "./config";
import { classifyGoogleError, type GoogleErrorInfo } from "./logic";

const AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const REVOKE_ENDPOINT = "https://oauth2.googleapis.com/revoke";
const USERINFO_ENDPOINT = "https://openidconnect.googleapis.com/v1/userinfo";

export class GoogleApiError extends Error {
  info: GoogleErrorInfo;
  constructor(info: GoogleErrorInfo) {
    super(info.message);
    this.info = info;
  }
}

/** Versioned Google Ads API base — every Ads call is built from this so the API
 *  version lives in exactly one place: GOOGLE_ADS_API_VERSION (default v26 —
 *  sunset versions are disabled entirely and answer HTTP 404). */
export function adsApiBase(): string {
  return `https://googleads.googleapis.com/${getConfig().apiVersion}`;
}

/** "The caller does not have permission" needs a checklist, not a bare error. */
export function permissionHelp(message: string): string {
  return (
    `${message} — Fix Google Ads API access: enabling the API only grants "Test" access ` +
    `(test accounts only — exactly this error on real accounts). On the Google Ads API page ` +
    `(console.cloud.google.com/google/ads-apis/overview) open "Access levels" → Manage, complete ` +
    `brand verification, then apply for Basic access in "Upgrade access level" — Basic covers ` +
    `production accounts and is approved automatically. Then refocus this page to re-check.`
  );
}

/** Ads-call failures: a body-less 404 almost always means a dead API version. */
function adsApiError(res: Response, body: unknown): GoogleApiError {
  const info = classifyGoogleError(res.status, body);
  const generic = !body || typeof body !== "object" || !("error" in (body as object));
  if (res.status === 404 && generic) {
    return new GoogleApiError({
      ...info,
      message:
        `Google Ads API ${getConfig().apiVersion} returned HTTP 404 — the endpoint or the API ` +
        `version is unavailable (sunset versions fail exactly like this). Set GOOGLE_ADS_API_VERSION ` +
        `to a supported version (current release: v26).`,
    });
  }
  return new GoogleApiError({
    ...info,
    message: info.permissionLost ? permissionHelp(info.message) : info.message,
  });
}

/** Google Ads API headers. The developer token is optional — newer access levels
 *  attach to the Cloud project that owns the OAuth client (plan §4.3). */
export function adsHeaders(accessToken: string, loginCustomerId?: string | null): Record<string, string> {
  const cfg = getConfig();
  const headers: Record<string, string> = { Authorization: `Bearer ${accessToken}` };
  if (cfg.developerToken) headers["developer-token"] = cfg.developerToken;
  // Manager-mediated access: customer-scoped calls require the manager's id.
  if (loginCustomerId) headers["login-customer-id"] = loginCustomerId;
  return headers;
}

/**
 * The Google sign-in dialog URL (accounts.google.com) exactly as specified:
 * client_id, redirect_uri, response_type=code, scope, state, access_type=offline
 * (refresh token) and prompt=select_account — so the standard "Choose an account"
 * screen (…/v3/signin/accountchooser) always opens. Google hosts every screen
 * itself; we never render, imitate or collect anything from Google's pages.
 */
export function buildAuthUrl(state: string, scopes?: string[]): string {
  const cfg = getConfig();
  const url = new URL(AUTH_ENDPOINT);
  url.searchParams.set("client_id", cfg.clientId ?? "");
  url.searchParams.set("redirect_uri", cfg.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", (scopes ?? cfg.scopes).join(" "));
  url.searchParams.set("state", state);
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("include_granted_scopes", "true");
  // A posting grant must come with a refresh token every time, or scheduled GBP posts stop after an hour.
  url.searchParams.set("prompt", scopes ? "select_account consent" : "select_account");
  return url.toString();
}

export interface GoogleTokenSet {
  accessToken: string;
  /** Offline access — present only when access_type=offline was granted. */
  refreshToken: string | null;
  /** Access-token expiry, epoch ms. */
  expiresAt: number;
  scope: string;
}

interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  error?: unknown;
  error_description?: string;
}

function toTokenSet(body: TokenResponse, fallbackRefresh: string | null): GoogleTokenSet {
  if (!body.access_token) {
    throw new GoogleApiError({ tokenDead: true, permissionLost: false, message: "No access token returned" });
  }
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token ?? fallbackRefresh,
    expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000,
    scope: body.scope ?? "",
  };
}

async function tokenRequest(params: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params).toString(),
  });
  const body = (await res.json().catch(() => ({}))) as TokenResponse;
  if (!res.ok) throw new GoogleApiError(classifyGoogleError(res.status, body));
  return body;
}

/** Exchange the authorization code for tokens (app secret server-side only). */
export async function exchangeCode(code: string, redirectUri: string): Promise<GoogleTokenSet> {
  const cfg = getConfig();
  const body = await tokenRequest({
    code,
    client_id: cfg.clientId ?? "",
    client_secret: cfg.clientSecret ?? "",
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
  });
  return toTokenSet(body, null);
}

/** Refresh an expired access token with the stored refresh token (offline access). */
export async function refreshAccessToken(refreshToken: string): Promise<GoogleTokenSet> {
  const cfg = getConfig();
  const body = await tokenRequest({
    refresh_token: refreshToken,
    client_id: cfg.clientId ?? "",
    client_secret: cfg.clientSecret ?? "",
    grant_type: "refresh_token",
  });
  return toTokenSet(body, refreshToken);
}

export interface GoogleProfile {
  /** OIDC `sub` — stable per Google account per app. */
  id: string;
  email: string;
  name: string;
  pictureUrl: string;
}

/** The connected Gmail identity (openid email profile). */
export async function fetchUserInfo(accessToken: string): Promise<GoogleProfile> {
  const res = await fetch(USERINFO_ENDPOINT, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const body = (await res.json().catch(() => ({}))) as {
    sub?: string;
    email?: string;
    name?: string;
    picture?: string;
  };
  if (!res.ok) throw new GoogleApiError(classifyGoogleError(res.status, body));
  return {
    id: body.sub ?? "",
    email: body.email ?? "",
    name: body.name || body.email || "",
    pictureUrl: body.picture ?? "",
  };
}

/** ListAccessibleCustomers — the Google Ads customer ids this Google account can
 *  access. googleads.googleapis.com routes this custom method as GET (a POST
 *  answers the front-end's HTML 404). */
export async function fetchAccessibleCustomers(accessToken: string): Promise<string[]> {
  const res = await fetch(`${adsApiBase()}/customers:listAccessibleCustomers`, {
    headers: adsHeaders(accessToken),
  });
  const body = (await res.json().catch(() => ({}))) as { resourceNames?: string[]; error?: unknown };
  if (!res.ok) throw adsApiError(res, body);
  return (body.resourceNames ?? []).map((n) => n.replace(/^customers\//, "")).filter(Boolean);
}

export interface GoogleAdsCustomer {
  customerId: string;
  descriptiveName: string;
  currencyCode: string;
  timeZone: string;
}

/**
 * googleAds:search — the routed way to read resources; rows come back as
 * `results[]`. Customer-scoped calls retry with `login-customer-id` when the
 * caller's access is manager-mediated (listing works bare, customer-scoped
 * calls 403 with "The caller does not have permission").
 */
export async function adsSearch(
  accessToken: string,
  customerId: string,
  query: string,
  loginCandidates: string[] = [],
): Promise<unknown[]> {
  let lastRes: Response | null = null;
  let lastBody: { results?: unknown[]; error?: unknown } = {};
  for (const login of [null as string | null, ...loginCandidates]) {
    const res = await fetch(`${adsApiBase()}/customers/${customerId}/googleAds:search`, {
      method: "POST",
      headers: { ...adsHeaders(accessToken, login), "Content-Type": "application/json" },
      body: JSON.stringify({ query }),
    });
    const body = (await res.json().catch(() => ({}))) as { results?: unknown[]; error?: unknown };
    if (res.ok) return body.results ?? [];
    lastRes = res;
    lastBody = body;
    if (!classifyGoogleError(res.status, body).permissionLost) break;
  }
  throw adsApiError(lastRes as Response, lastBody);
}

/** One Google Ads customer (descriptive name, currency, time zone) — read via a
 *  tiny googleAds:search query, the routed way to fetch customer resources (the
 *  bare GET /customers/{id} path is not routed). Best effort: callers fall back
 *  to the raw customer id when this fails. */
export async function fetchCustomer(
  accessToken: string,
  customerId: string,
  loginCandidates: string[] = [],
): Promise<GoogleAdsCustomer> {
  const rows = (await adsSearch(
    accessToken,
    customerId,
    "SELECT customer.descriptive_name, customer.currency_code, customer.time_zone FROM customer",
    loginCandidates,
  )) as { customer?: { descriptiveName?: string; currencyCode?: string; timeZone?: string } }[];
  const customer = rows[0]?.customer ?? {};
  return {
    customerId,
    descriptiveName: customer.descriptiveName ?? "",
    currencyCode: customer.currencyCode ?? "",
    timeZone: customer.timeZone ?? "",
  };
}

/** POST oauth2.googleapis.com/revoke — revoke our grant on Google's side (Disconnect). */
export async function revokeToken(token: string): Promise<void> {
  const res = await fetch(REVOKE_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token }).toString(),
  });
  if (!res.ok) {
    const body: unknown = await res.json().catch(() => ({}));
    throw new GoogleApiError(classifyGoogleError(res.status, body));
  }
}
