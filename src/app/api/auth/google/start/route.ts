// GET /api/auth/google/start — begins the OAuth handshake against GOOGLE's own sign-in
// (accounts.google.com/o/oauth2/v2/auth). Google shows its standard "Choose an account"
// screen when the visitor is signed in, or its own login form inside the popup when not.
// We never render, imitate or collect anything from Google's screens. Without credentials
// this serves an honest configuration notice — never a fake Google page.

import { NextRequest, NextResponse } from "next/server";
import { buildAuthUrl } from "@/lib/google/oauth";
import { randomToken } from "@/lib/google/crypto";
import { setSessionCookie, type SessionPayload } from "@/lib/google/session";
import { getConfig, isRealOAuth } from "@/lib/google/config";
import { resultPage } from "@/lib/google/result-page";
import { findPortalByPreviousSlug, findPortalBySlug, getPortalsDb } from "@/lib/client-portals/store";
import { verifyOwnerSession } from "@/lib/client-portals/sessions";
import { guardCs } from "@/lib/content-studio/guard";
import { GOOGLE_SOCIAL_SCOPES } from "@/lib/content-studio/social-oauth";
import { allowSmStart, smKeyProduct } from "@/lib/social/oauth-guard";
import { YOUTUBE_SCOPES } from "@/lib/social/youtube";

export async function GET(request: NextRequest): Promise<Response> {
  const cfg = getConfig();

  if (!isRealOAuth()) {
    return new NextResponse(
      resultPage(
        cfg.appOrigin,
        {
          type: "google-auth-error",
          code: "not_configured",
          reason:
            "Google is not configured — add GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI to .env.local (see README “Google sign-in”).",
        },
        "Google sign-in unavailable",
      ),
      { headers: { "Content-Type": "text/html; charset=utf-8" } },
    );
  }

  // Owner-portal flow ("Connect Google Ads Account" in the Owner Dashboard): the
  // session cookie records THAT the grant belongs to a portal owner, so the shared
  // /api/auth/google/callback stores it under the portal key instead of the agency
  // vault. The portal must exist and the visitor must be its signed-in owner
  // (code-gate session) — otherwise we refuse rather than mis-file a grant.
  const url = new URL(request.url);

  // Content Studio flow ("Connect Google Business Profile"): Business Profile scope only; the callback
  // lists the locations to pick from.
  if (url.searchParams.get("purpose") === "social") {
    const studioPortal = url.searchParams.get("portalId") ?? "";
    const allowed = guardCs(request, studioPortal, "connections.manage");
    if (!studioPortal || !(allowed.ok || allowSmStart(request, studioPortal))) {
      return new NextResponse(
        resultPage(cfg.appOrigin, { type: "google-auth-error", code: "forbidden", reason: "You are not allowed to connect accounts for this client." }, "Google sign-in unavailable"),
        { headers: { "Content-Type": "text/html; charset=utf-8" } },
      );
    }
    const social: SessionPayload = { state: randomToken(24), issuedAt: Date.now(), purpose: "social", portalId: studioPortal };
    const res = NextResponse.redirect(buildAuthUrl(social.state, smKeyProduct(studioPortal) === "youtube" ? YOUTUBE_SCOPES : GOOGLE_SOCIAL_SCOPES));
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
          { type: "google-auth-error", code: "portal_not_found", reason: "This dashboard link is no longer valid." },
          "Google sign-in unavailable",
        ),
        { headers: { "Content-Type": "text/html; charset=utf-8" } },
      );
    }
    const owner = verifyOwnerSession(db, request, portal);
    if (!owner.ok) {
      return new NextResponse(
        resultPage(
          cfg.appOrigin,
          { type: "google-auth-error", code: "owner_session_required", reason: "Your dashboard session expired — reopen the dashboard and try connecting again." },
          "Google sign-in unavailable",
        ),
        { headers: { "Content-Type": "text/html; charset=utf-8" } },
      );
    }
    session.identity = "owner";
    session.portalId = portal.id;
  }

  const response = NextResponse.redirect(buildAuthUrl(session.state));
  setSessionCookie(response, session);
  return response;
}
