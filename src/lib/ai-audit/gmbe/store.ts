// The GMB Everywhere connection: ONE for the whole platform. The admin signs in once; it is saved (encrypted) and every reseller's audits use it, so a reseller never signs in
// (only the admin can connect or disconnect, see the route). It lives in the agency's document whatever workspace is asking. Tokens are encrypted at rest and never leave the server;
// `status()` is the only shape the browser sees.

import { workspaceDoc } from "@/lib/workspace-doc";
import { makeCipher } from "@/lib/security/secrets";
import { authorizeUrl, discover, exchangeCode, newState, pkce, refreshTokens, registerClient, type Meta, type Tokens } from "./oauth";
import type { ToolInfo } from "./client";

const cipher = makeCipher("cluvex-gmbe-tokens-v1", ["AGENT_KEYS_ENC_KEY", "PORTAL_ENC_KEY", "TOKEN_ENC_KEY"]);
type F = typeof fetch;

interface Doc {
  version: 1;
  client?: { id: string; redirectUri: string };
  tokens?: { enc: string; expiresAt: number; connectedAt: number };
  pending: { state: string; verifier: string; redirectUri: string; at: number }[];
  tools?: ToolInfo[];
  toolsAt?: number;
  /** The browser's sign-in to the GMB Everywhere web app (cookies and local storage, encrypted), so "Find more" works for every workspace without signing in again. */
  app?: { enc: string; at: number };
}
/** The agency's document, for every workspace: a reseller reads and uses what the admin saved. */
const io = { read: () => workspaceDoc("gmb-everywhere", "GMB_EVERYWHERE_STORE_PATH", "gmb-everywhere-store.json", null).read(), write: (v: unknown) => workspaceDoc("gmb-everywhere", "GMB_EVERYWHERE_STORE_PATH", "gmb-everywhere-store.json", null).write(v) };
const load = (): Doc => { const r = io.read() as Partial<Doc> | null; return { version: 1, client: r?.client, tokens: r?.tokens, pending: Array.isArray(r?.pending) ? r!.pending : [], tools: r?.tools, toolsAt: r?.toolsAt, app: r?.app }; };
const PENDING_MS = 10 * 60_000;

export interface Status { connected: boolean; /** The browser's sign-in to the GMB Everywhere web app is saved. */ appSignedIn: boolean; connectedAt: number | null; tools: { name: string; description: string; readOnly: boolean; required: string[] }[]; toolsAt: number | null }
export function status(): Status {
  const d = load();
  return { connected: !!d.tokens, appSignedIn: !!d.app, connectedAt: d.tokens?.connectedAt ?? null, tools: (d.tools ?? []).map((t) => ({ name: t.name, description: t.description, readOnly: t.readOnly, required: t.required })), toolsAt: d.toolsAt ?? null };
}
export const cachedTools = (): ToolInfo[] => load().tools ?? [];

const seal = (t: Tokens) => ({ enc: cipher.encrypt(JSON.stringify({ a: t.access, r: t.refresh })), expiresAt: t.expiresAt });
const open = (enc: string): { a: string; r: string | null } | null => { try { return JSON.parse(cipher.decrypt(enc)) as { a: string; r: string | null }; } catch { return null; } };

/** Step 1: where to send the person to sign in. Registers the app with GMB Everywhere the first time (and again if the address changed). */
export async function beginConnect(redirectUri: string, f: F = fetch, now = Date.now()): Promise<string> {
  const meta = await discover(f);
  const d = load();
  const clientId = d.client && d.client.redirectUri === redirectUri ? d.client.id : await registerClient(meta, redirectUri, f);
  const { verifier, challenge } = pkce();
  const state = newState();
  d.client = { id: clientId, redirectUri };
  d.pending = [...d.pending.filter((p) => now - p.at < PENDING_MS), { state, verifier, redirectUri, at: now }].slice(-5);
  io.write(d);
  return authorizeUrl(meta, clientId, redirectUri, state, challenge);
}

/** Step 2: GMB Everywhere sent the person back with a code. The state must be one this workspace started, and works once. */
export async function finishConnect(state: string, code: string, f: F = fetch, now = Date.now()): Promise<{ ok: true } | { ok: false; error: string }> {
  const d = load();
  const p = d.pending.find((x) => x.state === state && now - x.at < PENDING_MS);
  if (!p || !d.client) return { ok: false, error: "This sign-in link has expired or was not started here. Press Connect again." };
  d.pending = d.pending.filter((x) => x !== p);
  try {
    const meta = await discover(f);
    const t = await exchangeCode(meta, d.client.id, p.redirectUri, code, p.verifier, f, now);
    d.tokens = { ...seal(t), connectedAt: now };
    io.write(d);
    return { ok: true };
  } catch (e) { io.write(d); return { ok: false, error: e instanceof Error ? e.message : "The sign-in failed." }; }
}

export function disconnect(): void {
  const d = load();
  io.write({ version: 1, client: d.client, pending: [], tools: undefined, toolsAt: undefined, tokens: undefined, app: undefined } satisfies Doc);
}

/** The browser's sign-in to the GMB Everywhere web app, as Playwright's storage state (cookies and local storage). */
export interface AppSession {
  cookies: { name: string; value: string; domain: string; path: string; expires: number; httpOnly: boolean; secure: boolean; sameSite: "Strict" | "Lax" | "None" }[];
  origins: { origin: string; localStorage: { name: string; value: string }[] }[];
}
export function saveAppSession(state: AppSession, now = Date.now()): void { const d = load(); d.app = { enc: cipher.encrypt(JSON.stringify(state)), at: now }; io.write(d); }
export function loadAppSession(): AppSession | null {
  const d = load();
  if (!d.app) return null;
  try { const j = JSON.parse(cipher.decrypt(d.app.enc)) as AppSession; return Array.isArray(j.cookies) && Array.isArray(j.origins) ? j : null; } catch { return null; }
}

/** A token that works now (refreshed when it is about to run out), or null when not connected or the sign-in ended. */
export async function accessToken(f: F = fetch, now = Date.now()): Promise<string | null> {
  const d = load();
  if (!d.tokens || !d.client) return null;
  const t = open(d.tokens.enc);
  if (!t) return null;
  if (d.tokens.expiresAt - 60_000 > now) return t.a;
  if (!t.r) { io.write({ ...d, tokens: undefined }); return null; }
  try {
    const next = await refreshTokens(await discover(f) as Meta, d.client.id, t.r, f, now);
    io.write({ ...d, tokens: { ...seal(next), connectedAt: d.tokens.connectedAt } });
    return next.access;
  } catch (e) {
    // The refresh was refused for good (revoked or expired): forget it so the page asks to connect again. A network error keeps the connection.
    if ((e as { code?: string }).code === "invalid_grant") io.write({ ...d, tokens: undefined });
    return null;
  }
}

/** The connection is no longer accepted by GMB Everywhere (401 on a call). */
export function markSignedOut(): void { const d = load(); io.write({ ...d, tokens: undefined }); }
export function saveTools(tools: ToolInfo[], now = Date.now()): void { const d = load(); io.write({ ...d, tools: tools.slice(0, 80), toolsAt: now }); }

/** Right after connecting, ask GMB Everywhere what its tools are so the AI Audit page can show them. */
export async function listToolsAfterConnect(f: F = fetch): Promise<void> {
  const token = await accessToken(f);
  if (!token) return;
  const { listTools } = await import("./client");
  saveTools(await listTools(token, f));
}
