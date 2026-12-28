// GET /api/auth/facebook/start — begins the OAuth handshake against FACEBOOK's own dialog
// (facebook.com/${FB_API_VERSION}/dialog/oauth). Facebook shows its normal "Continue as …" Login
// screen when the visitor is logged in, or its own login form inside the popup when not.
// We never render, imitate or collect anything from Facebook's screens — and we never add
// auth_type=reauthenticate. Without credentials this serves an honest configuration
// notice — never a fake Facebook page.

import { NextRequest, NextResponse } from "next/server";
import { buildDialogUrl } from "@/lib/facebook/graph";
import { randomToken } from "@/lib/facebook/crypto";
import { setSessionCookie, type SessionPayload } from "@/lib/facebook/session";
import { getConfig, isRealOAuth } from "@/lib/facebook/config";
import { resultPage } from "@/lib/facebook/result-page";
import { findPortalByPreviousSlug, findPortalBySlug, getPortalsDb } from "@/lib/client-portals/store";
import { verifyOwnerSession } from "@/lib/client-portals/sessions";
import { guardCs } from "@/lib/content-studio/guard";
import { fbSocialConfigId, fbSocialScopes } from "@/lib/content-studio/social-oauth";
import { allowSmStart } from "@/lib/social/oauth-guard";

export async function GET(request: NextRequest): Promise<Response> {
  const cfg = getConfig();

  if (!isRealOAuth()) {
    return new NextResponse(
      resultPage(
        cfg.appOrigin,
        {
          type: "fb-auth-error",
          code: "not_configured",
          reason: "Facebook is not configured — add FB_APP_ID, FB_APP_SECRET and FB_REDIRECT_URI to .env.local (see README).",
        },
        "Facebook sign-in unavailable",
      ),
      { headers: { "Content-Type": "text/html; charset=utf-8" } },
    );
  }

  // Owner-portal flow ("Connect Facebook Account" in the Owner Dashboard): the
  // session cookie records THAT the grant belongs to a portal owner, so the shared
  // /api/auth/facebook/callback stores it under the portal key instead of the
  // agency vault. The portal must exist and the visitor must be its signed-in
  // owner (code-gate session) — otherwise we refuse rather than mis-file a grant.
  const url = new URL(request.url);

  // Content Studio flow ("Connect Facebook & Instagram"): asks for the POSTING permissions and, in the
  // callback, lists the Pages / Instagram accounts to pick from. Needs the studio's connections permission.
  if (url.searchParams.get("purpose") === "social") {
    const studioPortal = url.searchParams.get("portalId") ?? "";
    const allowed = guardCs(request, studioPortal, "connections.manage");
    if (!studioPortal || !(allowed.ok || allowSmStart(request, studioPortal))) {
      return new NextResponse(
        resultPage(cfg.appOrigin, { type: "fb-auth-error", code: "forbidden", reason: "You are not allowed to connect accounts for this client." }, "Facebook sign-in unavailable"),
        { headers: { "Content-Type": "text/html; charset=utf-8" } },
      );
    }
    const social: SessionPayload = { state: randomToken(24), issuedAt: Date.now(), purpose: "social", portalId: studioPortal };
    const res = NextResponse.redirect(buildDialogUrl(social.state, fbSocialScopes(), fbSocialConfigId()));
    setSessionCookie(res, social);
    return res;
  }

  const rawPortal = url.searchParams.get("portal");
  const session: SessionPayload = { state: randomToken(24), issuedAt: Date.now() };

  if (rawPortal) {
    const db = getPortalsDb();
    const now = Date.now();
    const portal = findPortalBySlug(db, rawPortal) ?? findPortalByPreviousSlug(db, rawPortal, now);
    if (!portal) {
      return new NextResponse(
        resultPage(
          cfg.appOrigin,
          { type: "fb-auth-error", code: "portal_not_found", reason: "This dashboard link is no longer valid." },
          "Facebook sign-in unavailable",
        ),
        { headers: { "Content-Type": "text/html; charset=utf-8" } },
      );
    }
    const owner = verifyOwnerSession(db, request, portal);
    if (!owner.ok) {
      return new NextResponse(
        resultPage(
          cfg.appOrigin,
          { type: "fb-auth-error", code: "owner_session_required", reason: "Your dashboard session expired — reopen the dashboard and try connecting again." },
          "Facebook sign-in unavailable",
        ),
        { headers: { "Content-Type": "text/html; charset=utf-8" } },
      );
    }
    session.identity = "owner";
    session.portalId = portal.id;
  }

  const response = NextResponse.redirect(buildDialogUrl(session.state));
  setSessionCookie(response, session);
  return response;
}
