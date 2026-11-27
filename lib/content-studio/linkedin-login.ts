// Content Studio — "Log in with LinkedIn" (Sign In with LinkedIn using OpenID Connect + Share on LinkedIn).
// Server-only. Tokens never reach the browser. Posting to a PERSONAL profile uses w_member_social.
// (Company pages need w_organization_social from LinkedIn's Community Management API — not requested here.)

export const LINKEDIN_SCOPES = ["openid", "profile", "email", "w_member_social"];

export interface LinkedInConfig {
  clientId: string | null;
  clientSecret: string | null;
  redirectUri: string;
  appOrigin: string;
}

import { appKey } from "@/lib/social/app-keys";

export function linkedinConfig(): LinkedInConfig {
  const appOrigin = (process.env.APP_ORIGIN || "http://localhost:3000").replace(/\/$/, "");
  return {
    clientId: appKey("LINKEDIN_CLIENT_ID") || null,
    clientSecret: appKey("LINKEDIN_CLIENT_SECRET") || null,
    redirectUri: process.env.LINKEDIN_REDIRECT_URI?.trim() || `${appOrigin}/api/auth/linkedin/callback`,
    appOrigin,
  };
}

export function linkedinConfigured(): boolean {
  const c = linkedinConfig();
  return Boolean(c.clientId && c.clientSecret);
}

/** LinkedIn's own consent screen (lists the permissions, Allow / Cancel). */
export function buildLinkedInAuthUrl(state: string): string {
  const c = linkedinConfig();
  const url = new URL("https://www.linkedin.com/oauth/v2/authorization");
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", c.clientId ?? "");
  url.searchParams.set("redirect_uri", c.redirectUri);
  url.searchParams.set("state", state);
  url.searchParams.set("scope", LINKEDIN_SCOPES.join(" "));
  return url.toString();
}

export interface LinkedInTokens {
  token: string;
  expiresAt: number | null;
  refreshToken?: string;
}

export async function exchangeLinkedInCode(code: string, now = Date.now()): Promise<LinkedInTokens> {
  const c = linkedinConfig();
  const res = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
    method: "POST",
    signal: AbortSignal.timeout(20_000),
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: c.clientId ?? "",
      client_secret: c.clientSecret ?? "",
      redirect_uri: c.redirectUri,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; refresh_token?: string; error_description?: string; error?: string };
  if (!res.ok || !data.access_token) throw new Error(data.error_description || data.error || `LinkedIn sign-in failed (HTTP ${res.status}).`);
  return { token: data.access_token, expiresAt: data.expires_in ? now + data.expires_in * 1000 : null, refreshToken: data.refresh_token };
}

export interface LinkedInProfile {
  id: string;
  name: string;
  email?: string;
}

/** OpenID Connect userinfo: `sub` is the member id used in the author URN (urn:li:person:<sub>). */
export async function fetchLinkedInProfile(token: string): Promise<LinkedInProfile> {
  const res = await fetch("https://api.linkedin.com/v2/userinfo", { signal: AbortSignal.timeout(20_000), headers: { Authorization: `Bearer ${token}` } });
  const d = (await res.json().catch(() => ({}))) as { sub?: string; name?: string; given_name?: string; family_name?: string; email?: string };
  if (!res.ok || !d.sub) throw new Error(`Could not read your LinkedIn profile (HTTP ${res.status}).`);
  return { id: d.sub, name: d.name || [d.given_name, d.family_name].filter(Boolean).join(" ") || d.sub, email: d.email };
}
