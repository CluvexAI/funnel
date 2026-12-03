// WhatsApp Automation (Tool Library) is wacrm (e:\Adoll\wacrm): a WhatsApp CRM (shared inbox, contacts, pipelines, broadcasts, automations)
// on Next.js + Supabase, run as its own app next to Cluvex and shown in a frame on /whatsapp-automation.
//   - One wacrm (Supabase) user per Cluvex workspace. wacrm's row-level security scopes every table to that user, so one account
//     holder never sees another's contacts, chats or automations, and a new account starts empty.
//   - The workspace comes from the signed-in Cluvex account, never from the request. The Company (admin) is "company".
//   - Sign-in is a one-time Supabase login link, handed to wacrm's own /auth/callback. No password is ever shown or stored: the user's
//     password is derived from a server secret, and the Supabase service key never leaves the server.
// Settings: WACRM_URL (default http://localhost:3020), WACRM_DIR (default ../wacrm), WACRM_AUTOSTART=0, WHATSAPP_ACCOUNT_SECRET,
// and the Supabase address and service key (WACRM_SUPABASE_URL / WACRM_SERVICE_ROLE_KEY, else read from WACRM_DIR/.env.local).

import { createHmac } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { safeWs } from "@/lib/workspace";
import { parseOrigin, type Origin } from "@/lib/ai-voice/dograh";

export const DEFAULT_WACRM_URL = "http://localhost:3020";
export const WACRM_PORT = 3020;
const EMAIL_DOMAIN = "wa-accounts.cluvex.app";

export const wacrmUrl = (env: NodeJS.ProcessEnv = process.env): Origin => parseOrigin((env.WACRM_URL ?? "").trim() || DEFAULT_WACRM_URL, "WACRM_URL");
export const wacrmDir = (env: NodeJS.ProcessEnv = process.env): string =>
  path.resolve(/*turbopackIgnore: true*/ (env.WACRM_DIR ?? "").trim() || path.join(/*turbopackIgnore: true*/ process.cwd(), "..", "wacrm"));

/** Reads KEY=value lines (no export, no expansion) from a .env file. */
export function parseEnvFile(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !line.trim().startsWith("#")) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
  return out;
}

export type Supabase = { ok: true; url: string; serviceKey: string } | { ok: false; error: string };

/** wacrm's Supabase project: from the environment, else from wacrm's own .env.local (the same project the app already uses). */
export function wacrmSupabase(env: NodeJS.ProcessEnv = process.env): Supabase {
  let url = (env.WACRM_SUPABASE_URL ?? "").trim();
  let key = (env.WACRM_SERVICE_ROLE_KEY ?? "").trim();
  if (!url || !key) {
    try {
      const f = path.join(/*turbopackIgnore: true*/ wacrmDir(env), ".env.local");
      if (existsSync(/*turbopackIgnore: true*/ f)) {
        const e = parseEnvFile(readFileSync(/*turbopackIgnore: true*/ f, "utf8"));
        url ||= e.NEXT_PUBLIC_SUPABASE_URL ?? "";
        key ||= e.SUPABASE_SERVICE_ROLE_KEY ?? "";
      }
    } catch { /* fall through to the error below */ }
  }
  if (!url || !key) return { ok: false, error: "WhatsApp Automation is not set up: its Supabase address and service key were not found (set WACRM_SUPABASE_URL and WACRM_SERVICE_ROLE_KEY, or fill wacrm's .env.local)." };
  const o = parseOrigin(url, "WACRM_SUPABASE_URL");
  return o.ok ? { ok: true, url: o.origin, serviceKey: key } : { ok: false, error: o.error };
}

export interface WacrmStatus { configured: boolean; url: string; up: boolean; reason: string; local: boolean }

/** Is wacrm answering? Never throws. */
export async function checkWacrm(env: NodeJS.ProcessEnv = process.env, fetchImpl: typeof fetch = fetch, timeoutMs = 3000): Promise<WacrmStatus> {
  const o = wacrmUrl(env);
  if (!o.ok) return { configured: false, url: "", up: false, reason: o.error, local: false };
  try {
    const res = await fetchImpl(`${o.origin}/login`, { cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
    const up = res.ok || (res.status >= 300 && res.status < 400);
    return { configured: true, url: o.origin, up, reason: up ? "" : `WhatsApp Automation answered ${res.status}.`, local: o.local };
  } catch {
    return { configured: true, url: o.origin, up: false, reason: o.local ? "WhatsApp Automation is not running on this computer yet." : "WhatsApp Automation did not answer. Check that it is running and that its address is right.", local: o.local };
  }
}

function secret(env: NodeJS.ProcessEnv): string {
  const s = (env.WHATSAPP_ACCOUNT_SECRET ?? env.TOKEN_ENC_KEY ?? "").trim();
  if (s) return s;
  if (env.NODE_ENV === "production") throw new Error("Missing secret: set WHATSAPP_ACCOUNT_SECRET (WhatsApp Automation accounts).");
  return "cluvex-dev-only-whatsapp-account-secret";
}

export interface WacrmAccount { email: string; password: string; name: string }

/** The wacrm login of a workspace (null = the Company). Same workspace in, same account out; different workspaces never share one. */
export function wacrmAccountFor(ws: string | null, env: NodeJS.ProcessEnv = process.env): WacrmAccount {
  const id = ws === null ? "company" : `ws-${safeWs(ws).toLowerCase()}`;
  const password = createHmac("sha256", secret(env)).update(`wacrm-account:${id}`).digest("base64url");
  return { email: `${id}@${EMAIL_DOMAIN}`, password, name: ws === null ? "Company" : "Reseller" };
}

async function admin(sb: { url: string; serviceKey: string }, p: string, body: unknown, fetchImpl: typeof fetch): Promise<{ status: number; json: Record<string, unknown> | null }> {
  const res = await fetchImpl(`${sb.url}${p}`, {
    method: "POST", cache: "no-store", signal: AbortSignal.timeout(20_000),
    headers: { "Content-Type": "application/json", apikey: sb.serviceKey, Authorization: `Bearer ${sb.serviceKey}` },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json().catch(() => null)) as Record<string, unknown> | null };
}

async function rest(sb: { url: string; serviceKey: string }, p: string, fetchImpl: typeof fetch): Promise<unknown[]> {
  const res = await fetchImpl(`${sb.url}/rest/v1/${p}`, { cache: "no-store", signal: AbortSignal.timeout(20_000), headers: { apikey: sb.serviceKey, Authorization: `Bearer ${sb.serviceKey}` } });
  if (!res.ok) throw new Error(`lookup failed (${res.status})`);
  const j = await res.json().catch(() => null);
  return Array.isArray(j) ? j : [];
}

/**
 * Has THIS workspace connected its own WhatsApp account? Looked up by the workspace's own wacrm user only (never by a number or an id from the
 * request). wacrm keeps one WhatsApp connection per user, and one user per phone number (UNIQUE on both), so a number can never belong to two accounts.
 */
export async function whatsappConnected(ws: string | null, env: NodeJS.ProcessEnv = process.env, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  const sb = wacrmSupabase(env);
  if (!sb.ok) throw new Error(sb.error);
  const acct = wacrmAccountFor(ws, env);
  const prof = (await rest(sb, `profiles?email=eq.${encodeURIComponent(acct.email)}&select=user_id&limit=1`, fetchImpl)) as { user_id?: string }[];
  const uid = prof[0]?.user_id;
  if (!uid) return false;
  const cfg = (await rest(sb, `whatsapp_config?user_id=eq.${encodeURIComponent(uid)}&select=status&limit=1`, fetchImpl)) as { status?: string }[];
  return cfg[0]?.status === "connected";
}

/** Does this workspace already have its own wacrm account? (Looked up by the workspace's own email only.) */
export async function wacrmAccountExists(ws: string | null, env: NodeJS.ProcessEnv = process.env, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  const sb = wacrmSupabase(env);
  if (!sb.ok) throw new Error(sb.error);
  const prof = (await rest(sb, `profiles?email=eq.${encodeURIComponent(wacrmAccountFor(ws, env).email)}&select=user_id&limit=1`, fetchImpl)) as { user_id?: string }[];
  return !!prof[0]?.user_id;
}

/** A display name typed by the person: one line, no control characters, at most 60 characters. Empty when nothing usable is left. */
export const cleanName = (raw: unknown): string => (typeof raw === "string" ? raw : "").replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);

export type Entry = { needsAccount: true } | { needsAccount: false; href: string; created: boolean; connected: boolean };

/**
 * The address that opens wacrm already signed in as this workspace's own account.
 *  - A new person has no account yet: nothing is created until they ask for it (`create: true`, with the name they typed). Until then this says `needsAccount`.
 *  - Every start lands on connecting the person's own WhatsApp account until it is connected, then on the inbox.
 * The one-time token is good for one sign-in only. Throws a plain-words Error on failure.
 */
export async function wacrmEntryFor(ws: string | null, env: NodeJS.ProcessEnv = process.env, fetchImpl: typeof fetch = fetch, opts: { create?: boolean; name?: string } = {}): Promise<Entry> {
  const o = wacrmUrl(env);
  if (!o.ok) throw new Error(o.error);
  const sb = wacrmSupabase(env);
  if (!sb.ok) throw new Error(sb.error);
  const acct = wacrmAccountFor(ws, env);
  const exists = await wacrmAccountExists(ws, env, fetchImpl);
  if (!exists && !opts.create) return { needsAccount: true };
  let created = false;
  if (!exists) {
    // 200 = created now (an empty account); 422 = it appeared meanwhile. Anything else is a real failure.
    const made = await admin(sb, "/auth/v1/admin/users", { email: acct.email, password: acct.password, email_confirm: true, user_metadata: { full_name: cleanName(opts.name) || acct.name } }, fetchImpl);
    if (made.status !== 200 && made.status !== 201 && made.status !== 422) throw new Error(`WhatsApp Automation could not create your account (${made.status}).`);
    created = made.status !== 422;
  }
  const connected = exists ? await whatsappConnected(ws, env, fetchImpl).catch(() => false) : false;
  const link = await admin(sb, "/auth/v1/admin/generate_link", { type: "magiclink", email: acct.email }, fetchImpl);
  const hashed = typeof link.json?.hashed_token === "string" ? link.json.hashed_token : "";
  if (link.status !== 200 || !hashed) throw new Error(`WhatsApp Automation could not sign you in (${link.status}).`);
  const u = new URL("/auth/callback", o.origin);
  u.searchParams.set("token_hash", hashed);
  u.searchParams.set("type", "magiclink");
  // wacrm's callback keeps only a plain path (it encodes a "?"), so the page switches to the WhatsApp tab itself after sign-in.
  u.searchParams.set("next", connected ? "/inbox" : "/settings");
  return { needsAccount: false, href: u.toString(), created, connected };
}
