// Signed, HTTP-only session cookie for the identity layer. Same pattern as the portal owner cookie
// (lib/client-portals/sessions.ts): an HMAC-signed payload that is only a pointer; the real session record is
// server-side and revocable, so a cookie alone is never enough.

import { createHmac, timingSafeEqual } from "node:crypto";
import { effectiveAccountState } from "./account-state";
import type { NextRequest, NextResponse } from "next/server";
import { sessionSecret } from "@/lib/security/secrets";
import { EMAIL_VERIFICATION_REQUIRED_MESSAGE, TWO_STEP_REQUIRED_MESSAGE, needsEmailVerification, needsTwoStepSetup } from "./policy";
import { authActive, getAuthDb, type AuthDb, type AuthSession, type AuthUser, type UserKind } from "./store";

export const SESSION_COOKIE = "cluvex_session";
export const SESSION_HOURS = 12;
export const SESSION_REMEMBER_DAYS = 14;
export const MFA_TOKEN_MINUTES = 5;

/** "session" = a signed-in session; "mfa" = password accepted, authenticator code owed; "email-mfa" = admin password accepted, emailed code owed. Neither is a login. */
export interface TokenPayload { p: "session" | "mfa" | "email-mfa"; uid: string; sid?: string; exp: number }

function sign(body: string): string {
  // Domain-separated from the portal cookies, which share the same secret.
  return createHmac("sha256", sessionSecret(["SESSION_SECRET", "AUTH_ENC_KEY", "TOKEN_ENC_KEY"])).update(`auth-v1|${body}`).digest("base64url");
}

export function serializeToken(payload: TokenPayload): string {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${body}.${sign(body)}`;
}

export function parseToken(raw: string | undefined | null, purpose: TokenPayload["p"], now = Date.now()): TokenPayload | null {
  if (!raw) return null;
  const [body, sig] = raw.split(".");
  if (!body || !sig) return null;
  const a = Buffer.from(sig), b = Buffer.from(sign(body));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as TokenPayload;
    if (parsed.p !== purpose || !parsed.uid || typeof parsed.exp !== "number" || now > parsed.exp) return null;
    if (purpose === "session" && !parsed.sid) return null;
    return parsed;
  } catch { return null; }
}

export function setSessionCookie(response: NextResponse, session: AuthSession): void {
  const token = serializeToken({ p: "session", uid: session.userId, sid: session.id, exp: session.expiresAt });
  response.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: Math.max(1, Math.floor((session.expiresAt - Date.now()) / 1000)),
  });
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set(SESSION_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
}

export interface Resolved { user: AuthUser; session: AuthSession }

/** Cookie value -> live session + active user, or null (bad signature, expired, revoked, disabled). */
export function resolveSession(raw: string | undefined | null, db: AuthDb = getAuthDb(), now = Date.now()): Resolved | null {
  const t = parseToken(raw, "session", now);
  if (!t) return null;
  const session = db.sessions.find((s) => s.id === t.sid && s.userId === t.uid);
  if (!session || session.revokedAt != null || session.expiresAt <= now) return null;
  const user = db.users.find((u) => u.id === t.uid);
  if (!user || user.status !== "active") return null;
  // A reseller whose trial / paid year has run out is treated as expired from this moment (lib/auth/account-state.ts).
  const state = effectiveAccountState(user, now);
  return { user: state !== user.accountState ? { ...user, accountState: state } : user, session };
}

export function sessionFromRequest(request: NextRequest): Resolved | null {
  return resolveSession(request.cookies.get(SESSION_COOKIE)?.value);
}

export type GuardResult =
  | { ok: true; user: AuthUser | null; session: AuthSession | null; legacyOpen: boolean }
  | { ok: false; status: 401 | 403; error: string };

/**
 * Route-handler gate. `kinds` lists who may pass. Until the first admin exists the app has no accounts to
 * check, so the guard lets the request through (`legacyOpen`) rather than locking everyone out; the moment an
 * admin is created every guarded route starts enforcing.
 */
export function guard(request: NextRequest, kinds: UserKind[]): GuardResult {
  const db = getAuthDb();
  if (!authActive(db)) {
    // Production never runs open: until the first admin exists nothing guarded is reachable.
    if (process.env.NODE_ENV === "production") return { ok: false, status: 401, error: "Sign in required." };
    return { ok: true, user: null, session: null, legacyOpen: true };
  }
  const r = resolveSession(request.cookies.get(SESSION_COOKIE)?.value, db);
  if (!r) return { ok: false, status: 401, error: "Sign in required." };
  if (!kinds.includes(r.user.kind)) return { ok: false, status: 403, error: "You don't have access to this." };
  if (r.user.mustChangePassword) return { ok: false, status: 403, error: "Choose a new password first." };
  if (needsTwoStepSetup(r.user)) return { ok: false, status: 403, error: TWO_STEP_REQUIRED_MESSAGE };
  if (needsEmailVerification(r.user)) return { ok: false, status: 403, error: EMAIL_VERIFICATION_REQUIRED_MESSAGE };
  return { ok: true, user: r.user, session: r.session, legacyOpen: false };
}
