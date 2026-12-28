// Signing in to GMB Everywhere's MCP server (https://mcp.gmbeverywhere.com/mcp). It accepts no API key: a person signs in at GMB Everywhere and the app
// receives a token (OAuth authorization code with PKCE; the app registers itself first). Pure functions with an injectable fetch, so they are testable.
// Every address the server's metadata names must be on GMB Everywhere's own host; a token is never sent anywhere else.

import { createHash, randomBytes } from "node:crypto";

export const GMBE_MCP_URL = "https://mcp.gmbeverywhere.com/mcp";
export const GMBE_ISSUER = "https://mcp.gmbeverywhere.com";
type F = typeof fetch;

export interface Meta { authorization_endpoint: string; token_endpoint: string; registration_endpoint: string }
export interface Tokens { access: string; refresh: string | null; expiresAt: number }

const HOST = new URL(GMBE_ISSUER).hostname;
export const onGmbeHost = (u: unknown): u is string => { try { const x = new URL(String(u)); return x.protocol === "https:" && x.hostname === HOST; } catch { return false; } };

const call = (f: F, url: string, init: RequestInit) => f(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(15_000) });

export async function discover(f: F = fetch): Promise<Meta> {
  const r = await call(f, `${GMBE_ISSUER}/.well-known/oauth-authorization-server`, { headers: { accept: "application/json" } });
  if (!r.ok) throw new Error(`GMB Everywhere's sign-in settings could not be read (${r.status}).`);
  const j = (await r.json().catch(() => ({}))) as Partial<Meta>;
  if (!onGmbeHost(j.authorization_endpoint) || !onGmbeHost(j.token_endpoint) || !onGmbeHost(j.registration_endpoint)) throw new Error("GMB Everywhere's sign-in settings pointed to another host, so they were not used.");
  return { authorization_endpoint: j.authorization_endpoint, token_endpoint: j.token_endpoint, registration_endpoint: j.registration_endpoint };
}

/** The app introduces itself once per redirect address (dynamic client registration) and gets a public client id back. */
export async function registerClient(meta: Meta, redirectUri: string, f: F = fetch): Promise<string> {
  const r = await call(f, meta.registration_endpoint, {
    method: "POST", headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ client_name: "Cluvex Funnel AI Audit", redirect_uris: [redirectUri], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" }),
  });
  const j = (await r.json().catch(() => ({}))) as { client_id?: string };
  if (!r.ok || !j.client_id) throw new Error(`GMB Everywhere did not accept the connection request (${r.status}).`);
  return j.client_id;
}

const b64u = (b: Buffer) => b.toString("base64url");
export function pkce(): { verifier: string; challenge: string } {
  const verifier = b64u(randomBytes(48));
  return { verifier, challenge: b64u(createHash("sha256").update(verifier).digest()) };
}
export const newState = (): string => b64u(randomBytes(24));

export function authorizeUrl(meta: Meta, clientId: string, redirectUri: string, state: string, challenge: string): string {
  const u = new URL(meta.authorization_endpoint);
  for (const [k, v] of Object.entries({ response_type: "code", client_id: clientId, redirect_uri: redirectUri, state, code_challenge: challenge, code_challenge_method: "S256", resource: GMBE_MCP_URL })) u.searchParams.set(k, v);
  return u.toString();
}

async function token(meta: Meta, body: Record<string, string>, f: F, now: number): Promise<Tokens> {
  const r = await call(f, meta.token_endpoint, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" }, body: new URLSearchParams(body).toString() });
  const j = (await r.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; error?: string };
  if (!r.ok || !j.access_token) throw Object.assign(new Error(j.error === "invalid_grant" ? "The GMB Everywhere sign-in expired. Connect again." : `GMB Everywhere did not give a token (${r.status}).`), { code: j.error ?? "token_failed" });
  return { access: j.access_token, refresh: j.refresh_token ?? null, expiresAt: now + Math.max(60, Number(j.expires_in) || 3600) * 1000 };
}

export const exchangeCode = (meta: Meta, clientId: string, redirectUri: string, code: string, verifier: string, f: F = fetch, now = Date.now()) =>
  token(meta, { grant_type: "authorization_code", code, client_id: clientId, redirect_uri: redirectUri, code_verifier: verifier, resource: GMBE_MCP_URL }, f, now);

export const refreshTokens = (meta: Meta, clientId: string, refresh: string, f: F = fetch, now = Date.now()) =>
  token(meta, { grant_type: "refresh_token", refresh_token: refresh, client_id: clientId, resource: GMBE_MCP_URL }, f, now).then((t) => ({ ...t, refresh: t.refresh ?? refresh }));
