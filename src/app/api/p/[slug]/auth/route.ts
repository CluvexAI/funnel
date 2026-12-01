// /api/p/:slug/auth — the owner code gate (CP-5, CP-6):
// GET session status + gate state, POST code entry (rate limited, CAPTCHA after 3
// failures), DELETE logout. The cookie is signed, HTTP-only and session-revocable.

import { liveBillingState } from "@/lib/client-portals/billing-state";
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { clientIp, jsonError, readJsonBody } from "@/lib/client-portals/api-helpers";
import { needsCaptcha, isLocked, LOCKOUT_MINUTES, CAPTCHA_AFTER_FAILURES, MAX_CODE_ATTEMPTS } from "@/lib/client-portals/codes";
import { pushAudit } from "@/lib/client-portals/audit";
import { captchaFor, clearOwnerSessionCookie, loginOwner, logoutOwner, setOwnerSessionCookie, verifyOwnerSession } from "@/lib/client-portals/sessions";
import { findPortalByPreviousSlug, findPortalBySlug, getPortalsDb, mutatePortalsDb, portalLinks } from "@/lib/client-portals/store";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const now = Date.now();
  const db = getPortalsDb();
  const portal = findPortalBySlug(db, slug);
  if (!portal) {
    const moved = findPortalByPreviousSlug(db, slug, now);
    if (moved) {
      return NextResponse.json(
        { ok: false, error: "This link has moved.", code: "moved_permanently", redirectTo: moved.slug },
        { status: 404 },
      );
    }
    return jsonError("Portal not found.", "not_found", 404);
  }

  const session = verifyOwnerSession(db, request, portal);
  const billing = db.billing.find((b) => b.portalId === portal.id);
  return NextResponse.json({
    ok: true,
    authed: session.ok,
    businessName: portal.businessName,
    links: portalLinks(portal.slug),
    status: portal.status,
    billingState: liveBillingState(billing),
    locked: isLocked(portal, now),
    lockMinutes: LOCKOUT_MINUTES,
    needsCaptcha: needsCaptcha(portal),
    captcha: needsCaptcha(portal) ? captchaFor(portal.id, portal.codeFailedAttempts) : null,
    codeDigits: portal.codeDigits,
    policy: {
      maxAttempts: MAX_CODE_ATTEMPTS,
      captchaAfter: CAPTCHA_AFTER_FAILURES,
    },
  });
}

interface AuthBody {
  code?: string;
  remember?: boolean;
  captchaAnswer?: number;
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const body = await readJsonBody<AuthBody>(request);
  if (!body.ok) return body.response;
  const code = String(body.body.code ?? "");
  if (!code) return jsonError("Enter your access code.", "bad_request", 400);

  const ip = clientIp(request);
  const userAgent = request.headers.get("user-agent") ?? "";
  const result = loginOwner(slug, {
    code,
    captchaAnswer: typeof body.body.captchaAnswer === "number" ? body.body.captchaAnswer : null,
    remember: Boolean(body.body.remember),
    ip,
    userAgent,
    now: Date.now(),
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: result.error,
        code: result.code,
        retryInMs: result.retryInMs,
        captcha: result.captcha ?? null,
      },
      { status: result.code === "locked" ? 429 : result.code === "unavailable" ? 403 : 401 },
    );
  }

  mutatePortalsDb((db) => {
    const portal = db.portals.find((p) => p.id === result.session.portalId);
    pushAudit(db, {
      portalId: result.session.portalId,
      agencyId: portal?.agencyId ?? "",
      actorType: "owner",
      actorId: result.session.id,
      action: result.firstLogin ? "owner.first_login" : "owner.login",
      details: { remember: result.session.remember },
      ip,
      now: Date.now(),
    });
  });

  const response = NextResponse.json({
    ok: true,
    firstLogin: result.firstLogin,
    expiresAt: result.session.expiresAt,
    redirectTo: slug,
  });
  setOwnerSessionCookie(response, result.cookie, result.maxAgeSeconds);
  return response;
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const now = Date.now();
  mutatePortalsDb((db) => {
    const portal = findPortalBySlug(db, slug);
    if (!portal) return;
    logoutOwner(db, request, portal.id, now);
    pushAudit(db, {
      portalId: portal.id,
      agencyId: portal.agencyId,
      actorType: "owner",
      actorId: "owner",
      action: "owner.logout",
      details: {},
      now,
    });
  });
  const response = NextResponse.json({ ok: true });
  clearOwnerSessionCookie(response);
  return response;
}
