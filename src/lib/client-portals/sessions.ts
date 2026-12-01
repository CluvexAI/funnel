// Client Portals — owner code gate and sessions (CP-5, CP-6, §9).
//
// The gate: code entry → signed HTTP-only cookie session (12 h, or 30 days with
// "remember this device"). 5 failures lock the gate for 15 minutes (per portal), a
// CAPTCHA challenge is demanded after 3 failures, and code change/reset revokes every
// session immediately.

import { liveBillingState } from "./billing-state";
import { sessionSecret } from "@/lib/security/secrets";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import {
  isLocked,
  needsCaptcha,
  recordFailure,
  recordSuccess,
  verifyCode,
  type CaptchaChallenge,
} from "./codes";
import { getAuthDb } from "@/lib/auth/store";
import { findPortalBySlug, findSettings, mutatePortalsDb, uid } from "./store";
import type { ClientPortal, PortalsDb, PortalSession } from "./types";

export const OWNER_SESSION_COOKIE = "cluvex_portal_session";
export const SESSION_HOURS = 12;
export const SESSION_REMEMBER_DAYS = 30;

function secret(): string {
  return sessionSecret(["SESSION_SECRET", "PORTAL_ENC_KEY", "TOKEN_ENC_KEY"]);
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

export interface OwnerSessionPayload {
  portalId: string;
  sid: string;
  exp: number;
  issuedAt: number;
}

export function serializeOwnerSession(payload: OwnerSessionPayload): string {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${body}.${sign(body)}`;
}

export function parseOwnerSession(raw: string | undefined | null): OwnerSessionPayload | null {
  if (!raw) return null;
  const [body, sig] = raw.split(".");
  if (!body || !sig) return null;
  const expected = sign(body);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as OwnerSessionPayload;
    if (!parsed.portalId || !parsed.sid || typeof parsed.exp !== "number") return null;
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function setOwnerSessionCookie(response: NextResponse, payload: OwnerSessionPayload, maxAgeSeconds: number): void {
  response.cookies.set(OWNER_SESSION_COOKIE, serializeOwnerSession(payload), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: maxAgeSeconds,
  });
}

export function clearOwnerSessionCookie(response: NextResponse): void {
  response.cookies.set(OWNER_SESSION_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
}

export function hashDevice(userAgent: string, ip: string): string {
  return createHash("sha256").update(`${userAgent}|${ip}`).digest("hex").slice(0, 16);
}

/**
 * Deterministic CAPTCHA derived from the portal + current failure window: the client
 * receives it with `captcha_required` and the answer can be verified on the follow-up
 * POST without server-side challenge storage.
 */
export function captchaFor(portalId: string, attemptWindow: number): CaptchaChallenge {
  const h = createHash("sha256").update(`${portalId}|${attemptWindow}|captcha`).digest();
  const a = 2 + (h[0] % 7);
  const b = 2 + (h[1] % 7);
  return { question: `What is ${a} × ${b}?`, answer: a * b };
}

// ─── Login attempts ─────────────────────────────────────────────────────────

export type LoginResult =
  | { ok: true; session: PortalSession; cookie: OwnerSessionPayload; maxAgeSeconds: number; firstLogin: boolean }
  | { ok: false; error: string; code: "locked" | "bad_code" | "captcha_required" | "captcha_wrong" | "unavailable"; retryInMs?: number; captcha?: CaptchaChallenge };

export interface LoginInput {
  code: string;
  captchaAnswer?: number | null;
  remember: boolean;
  ip: string;
  userAgent: string;
  now: number;
}

/** Verify the code with lockout/CAPTCHA bookkeeping; opens a session on success. */
export function attemptOwnerLogin(db: PortalsDb, slug: string, input: LoginInput): LoginResult {
  const portal = db.portals.find((p) => p.slug === slug && p.status !== "deleted");
  if (!portal) return { ok: false, error: "Portal not found.", code: "unavailable" };
  if (portal.status === "archived" || portal.status === "deleted") {
    return { ok: false, error: "This portal is archived.", code: "unavailable" };
  }
  const settings = findSettings(db, portal.id);
  // Frozen portals stop owner access too (§8) — Pay restores it instantly.
  const billing = db.billing.find((b) => b.portalId === portal.id);
  if (liveBillingState(billing, input.now) === "frozen") {
    return { ok: false, error: "This portal is frozen for non-payment. Your agency can restore it instantly.", code: "unavailable" };
  }

  if (isLocked(portal, input.now)) {
    return {
      ok: false,
      error: "Too many attempts. The gate is locked for 15 minutes.",
      code: "locked",
      retryInMs: (portal.codeLockedUntil ?? input.now) - input.now,
    };
  }

  // Wrong codes always count toward the lockout (CP-6: 5 failures → 15-minute lock),
  // and the CAPTCHA is demanded before a login can SUCCEED once 3 failures accumulated.
  if (!verifyCode(portal.accessCodeHash, input.code)) {
    const failed = recordFailure(portal, input.now);
    portal.codeFailedAttempts = failed.codeFailedAttempts;
    portal.codeLockedUntil = failed.codeLockedUntil;
    if (failed.codeLockedUntil != null) {
      return {
        ok: false,
        error: "Too many attempts. The gate is locked for 15 minutes.",
        code: "locked",
        retryInMs: failed.codeLockedUntil - input.now,
      };
    }
    return { ok: false, error: "That code doesn't match.", code: "bad_code" };
  }

  if (needsCaptcha(portal)) {
    const challenge = captchaFor(portal.id, portal.codeFailedAttempts);
    if (input.captchaAnswer == null) {
      return { ok: false, error: "Please solve the CAPTCHA.", code: "captcha_required", captcha: challenge };
    }
    if (input.captchaAnswer !== challenge.answer) {
      const failed = recordFailure(portal, input.now);
      portal.codeFailedAttempts = failed.codeFailedAttempts;
      portal.codeLockedUntil = failed.codeLockedUntil;
      return { ok: false, error: "CAPTCHA answer is wrong.", code: "captcha_wrong", captcha: challenge };
    }
  }

  const ok = recordSuccess();
  portal.codeFailedAttempts = ok.codeFailedAttempts;
  portal.codeLockedUntil = ok.codeLockedUntil;

  const remember = input.remember && !(settings?.exclusiveOwnerControl ?? false) ? true : input.remember;
  const maxAgeSeconds = (remember ? SESSION_REMEMBER_DAYS * 24 : SESSION_HOURS) * 3600;
  const session: PortalSession = {
    id: uid("ses"),
    portalId: portal.id,
    deviceHash: hashDevice(input.userAgent, input.ip),
    ip: input.ip,
    userAgent: input.userAgent,
    remember,
    createdAt: input.now,
    expiresAt: input.now + maxAgeSeconds * 1000,
    revokedAt: null,
  };
  db.sessions.push(session);

  const firstLogin = portal.ownerFirstLoginAt == null;
  if (firstLogin) portal.ownerFirstLoginAt = input.now;
  portal.updatedAt = input.now;

  return {
    ok: true,
    session,
    cookie: { portalId: portal.id, sid: session.id, exp: session.expiresAt, issuedAt: input.now },
    maxAgeSeconds,
    firstLogin,
  };
}

/** Cookie + session-record check used by every /api/p/* workspace route. */
export function verifyOwnerSession(db: PortalsDb, request: NextRequest, portal: ClientPortal): { ok: true; session: PortalSession } | { ok: false; error: string } {
  const payload = parseOwnerSession(request.cookies.get(OWNER_SESSION_COOKIE)?.value);
  if (!payload || payload.portalId !== portal.id) return { ok: false, error: "Owner session required." };
  const session = db.sessions.find((s) => s.id === payload.sid && s.portalId === portal.id);
  if (!session) return { ok: false, error: "Owner session required." };
  if (session.revokedAt != null) return { ok: false, error: "Session expired — please sign in again." };
  if (session.expiresAt <= Date.now()) return { ok: false, error: "Session expired — please sign in again." };
  if (session.authSessionId) {
    // Opened from a client account: only valid while that account is active, still points at this portal, and
    // its own sign-in is live (sign-out, disable and password reset all end it).
    const auth = getAuthDb();
    const linked = auth.sessions.find((s) => s.id === session.authSessionId && s.userId === session.authUserId);
    const user = auth.users.find((u) => u.id === session.authUserId);
    const live = linked && linked.revokedAt == null && linked.expiresAt > Date.now();
    if (!live || !user || user.status !== "active" || user.kind !== "client" || user.portalId !== portal.id || user.mustChangePassword) {
      return { ok: false, error: "Session expired — please sign in again." };
    }
  }
  return { ok: true, session };
}

/** Code change/reset/pause invalidates every open session (CP-5). */
export function revokePortalSessions(db: PortalsDb, portalId: string, now: number): number {
  let revoked = 0;
  for (const s of db.sessions) {
    if (s.portalId === portalId && s.revokedAt == null) {
      s.revokedAt = now;
      revoked++;
    }
  }
  return revoked;
}

export function logoutOwner(db: PortalsDb, request: NextRequest, portalId: string, now: number): void {
  const payload = parseOwnerSession(request.cookies.get(OWNER_SESSION_COOKIE)?.value);
  if (!payload) return;
  const session = db.sessions.find((s) => s.id === payload.sid && s.portalId === portalId);
  if (session && session.revokedAt == null) session.revokedAt = now;
}

/** Standalone login used by the auth route (wraps the mutation). */
export function loginOwner(slug: string, input: LoginInput): LoginResult {
  let result!: LoginResult;
  mutatePortalsDb((db) => {
    result = attemptOwnerLogin(db, slug, input);
  });
  return result;
}

export function portalForRequest(db: PortalsDb, slug: string): ClientPortal | null {
  return findPortalBySlug(db, slug);
}
