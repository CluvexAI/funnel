import type { NextRequest, NextResponse } from "next/server";
import { clientIp, done, failure, readJson } from "@/lib/auth/http";
import { sessionFromRequest } from "@/lib/auth/session";
import { hashDevice, setOwnerSessionCookie, SESSION_HOURS, SESSION_REMEMBER_DAYS } from "@/lib/client-portals/sessions";
import { findPortal, mutatePortalsDb, uid } from "@/lib/client-portals/store";

// A client account opens its own portal workspace without typing the access code. The portal session minted
// here is tied to the account's sign-in: signing out, disabling the account, or a password reset ends it
// (verifyOwnerSession checks the linked account session on every request).
export async function POST(request: NextRequest): Promise<NextResponse | Response> {
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const s = sessionFromRequest(request);
  if (!s) return failure({ error: "Sign in required.", code: "unauthenticated", status: 401 });
  if (s.user.kind !== "client" || !s.user.portalId) {
    return failure({ error: "Only client accounts open a portal this way.", code: "forbidden", status: 403 });
  }
  if (s.user.mustChangePassword) return failure({ error: "Choose a new password first.", code: "password_change", status: 403 });

  const now = Date.now();
  const ip = clientIp(request);
  const userAgent = request.headers.get("user-agent") ?? "";
  const result = mutatePortalsDb((db) => {
    const portal = findPortal(db, s.user.portalId!);
    if (!portal || portal.status === "deleted" || portal.status === "archived") return { error: "Your portal isn't available." } as const;
    if (db.billing.find((b) => b.portalId === portal.id)?.state === "frozen") {
      return { error: "This portal is frozen for non-payment. Your agency can restore it instantly." } as const;
    }
    // One live linked portal session per account session: reuse the cookie target by revoking older ones.
    for (const old of db.sessions) if (old.authSessionId === s.session.id && old.revokedAt == null) old.revokedAt = now;
    const maxAgeSeconds = Math.max(60, Math.floor((s.session.expiresAt - now) / 1000));
    const cap = (s.session.expiresAt - s.session.createdAt) > SESSION_HOURS * 3600_000 ? SESSION_REMEMBER_DAYS * 86400 : SESSION_HOURS * 3600;
    const age = Math.min(maxAgeSeconds, cap);
    const session = {
      id: uid("ses"), portalId: portal.id, deviceHash: hashDevice(userAgent, ip), ip, userAgent, remember: false,
      createdAt: now, expiresAt: now + age * 1000, revokedAt: null, authUserId: s.user.id, authSessionId: s.session.id,
    };
    db.sessions.push(session);
    if (portal.ownerFirstLoginAt == null) portal.ownerFirstLoginAt = now;
    return { slug: portal.slug, session, age } as const;
  });
  if ("error" in result) return failure({ error: String(result.error), code: "unavailable", status: 409 });

  const res = done({ slug: result.slug });
  setOwnerSessionCookie(res, { portalId: result.session.portalId, sid: result.session.id, exp: result.session.expiresAt, issuedAt: now }, result.age);
  return res;
}
