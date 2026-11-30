// Google sign-in popup — minimal signed session cookie (httpOnly + secure + SameSite) that
// carries only the CSRF `state`. No tokens are ever stored in cookies.

import { sessionSecret } from "@/lib/security/secrets";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";

export const SESSION_COOKIE = "cluvex_google_session";
const MAX_AGE_SECONDS = 15 * 60; // the OAuth handshake must finish within this window

export interface SessionPayload {
  state: string;
  issuedAt: number;
  /** "owner" = owner-portal flow (connect a business owner's OWN Google Ads account);
   *  undefined/"agency" = agency-level vault grant (AI Ads console + launch gate). */
  identity?: "agency" | "owner";
  /** Only set with identity "owner" — the portal id the grant belongs to (never the slug). */
  portalId?: string;
  /** "social" = Content Studio: list the Business Profile locations the user manages so they can pick what to post to. */
  purpose?: "social";
}

function secret(): string {
  return sessionSecret(["SESSION_SECRET", "TOKEN_ENC_KEY"]);
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

export function serializeSession(payload: SessionPayload): string {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${body}.${sign(body)}`;
}

export function parseSession(raw: string | undefined | null): SessionPayload | null {
  if (!raw) return null;
  const [body, sig] = raw.split(".");
  if (!body || !sig) return null;
  const expected = sign(body);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SessionPayload;
    if (!parsed.state) return null;
    if (parsed.identity === "owner" && !parsed.portalId) return null;
    if (parsed.purpose === "social" && !parsed.portalId) return null;
    if (Date.now() - parsed.issuedAt > MAX_AGE_SECONDS * 1000) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function setSessionCookie(response: NextResponse, payload: SessionPayload): void {
  response.cookies.set(SESSION_COOKIE, serializeSession(payload), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax", // top-level OAuth redirect back needs lax
    path: "/",
    maxAge: MAX_AGE_SECONDS,
  });
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set(SESSION_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
}

export function readSession(request: NextRequest): SessionPayload | null {
  return parseSession(request.cookies.get(SESSION_COOKIE)?.value);
}
