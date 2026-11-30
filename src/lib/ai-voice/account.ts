// AI Voice Assistant: one Dograh account (and so one Dograh organization, which owns the agents, telephony and keys) per Cluvex workspace.
//   - Dograh's own signup gives every new account its own empty organization, so one account holder's agents are never visible to another's.
//   - The workspace comes from the signed-in Cluvex account (never from the request); the Company (admin) workspace is "company".
//   - The Dograh password is derived from a server secret and the workspace id, so nothing is stored and it can never be chosen or read by a user.
//   - The first visit signs the workspace up (a fresh, empty account); later visits sign it in.

import { createHmac } from "node:crypto";
import { safeWs } from "@/lib/workspace";
import { dograhApi } from "./dograh";

export const COOKIE_TOKEN = "dograh_auth_token";
export const COOKIE_USER = "dograh_auth_user";
const EMAIL_DOMAIN = "voice-accounts.cluvex.app";

export interface VoiceAccount { email: string; password: string; name: string }
export interface VoiceSession { token: string; user: unknown; created: boolean }

function secret(env: NodeJS.ProcessEnv): string {
  const s = (env.VOICE_ACCOUNT_SECRET ?? env.TOKEN_ENC_KEY ?? "").trim();
  if (s) return s;
  if (env.NODE_ENV === "production") throw new Error("Missing secret: set VOICE_ACCOUNT_SECRET (AI Voice Assistant accounts).");
  return "cluvex-dev-only-voice-account-secret";
}

/** The Dograh login of a workspace (null = the Company). Same workspace in, same account out; different workspaces never share one. */
export function voiceAccountFor(ws: string | null, env: NodeJS.ProcessEnv = process.env): VoiceAccount {
  const id = ws === null ? "company" : `ws-${safeWs(ws).toLowerCase()}`;
  const password = createHmac("sha256", secret(env)).update(`dograh-voice-account:${id}`).digest("base64url");
  return { email: `${id}@${EMAIL_DOMAIN}`, password, name: ws === null ? "Company" : "Reseller" };
}

type AuthAnswer = { token?: string; user?: unknown; detail?: unknown };

async function post(url: string, body: unknown, fetchImpl: typeof fetch): Promise<{ status: number; json: AuthAnswer | null }> {
  const res = await fetchImpl(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store", signal: AbortSignal.timeout(20_000) });
  return { status: res.status, json: (await res.json().catch(() => null)) as AuthAnswer | null };
}

/** Signs this workspace in to Dograh, creating its fresh account first when it has none. Throws a plain-words Error on failure. */
export async function voiceSessionFor(ws: string | null, env: NodeJS.ProcessEnv = process.env, fetchImpl: typeof fetch = fetch): Promise<VoiceSession> {
  const api = dograhApi(env);
  if (!api.ok) throw new Error(api.error);
  const acct = voiceAccountFor(ws, env);
  const login = await post(`${api.origin}/api/v1/auth/login`, { email: acct.email, password: acct.password }, fetchImpl);
  if (login.status === 200 && login.json?.token) return { token: login.json.token, user: login.json.user, created: false };
  if (login.status !== 401) throw new Error(`The voice assistant could not sign you in (${login.status}).`);
  const signup = await post(`${api.origin}/api/v1/auth/signup`, { email: acct.email, password: acct.password, name: acct.name }, fetchImpl);
  if (signup.status === 200 && signup.json?.token) return { token: signup.json.token, user: signup.json.user, created: true };
  // 409: the account exists but the password differs (the secret changed). Never fall back to someone else's account.
  throw new Error(signup.status === 409 ? "This account's voice assistant login no longer matches. Ask your admin." : `The voice assistant could not create your account (${signup.status}).`);
}
