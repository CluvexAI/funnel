// GET /api/auth/instagram/start?portalId=… — Content Studio "Log in with Instagram". Redirects the popup to
// INSTAGRAM's own consent screen (instagram.com/oauth/authorize) that lists the permissions being asked for.
// We never render, imitate or collect anything from Instagram's screens.

import { NextRequest, NextResponse } from "next/server";
import { randomToken } from "@/lib/facebook/crypto";
import { resultPage } from "@/lib/facebook/result-page";
import { setSessionCookie, type SessionPayload } from "@/lib/facebook/session";
import { buildInstagramAuthUrl, instagramConfig, instagramConfigured } from "@/lib/content-studio/instagram-login";
import { fbSocialConfigId } from "@/lib/content-studio/social-oauth";
import { guardCs } from "@/lib/content-studio/guard";
import { allowSmStart } from "@/lib/social/oauth-guard";

function page(origin: string, code: string, reason: string): Response {
  return new NextResponse(resultPage(origin, { type: "ig-auth-error", code, reason }, "Instagram sign-in unavailable"), { headers: { "Content-Type": "text/html; charset=utf-8" } });
}

export async function GET(request: NextRequest): Promise<Response> {
  const cfg = instagramConfig();
  if (!instagramConfigured() && fbSocialConfigId()) {
    // Same Facebook dialog as the Facebook button: its permission list already includes the Instagram
    // permissions (profile and posts, publish media, comments, insights); the picker lists linked accounts.
    const target = new URL("/api/auth/facebook/start", request.url);
    target.search = new URL(request.url).search;
    return NextResponse.redirect(target);
  }
  if (!instagramConfigured()) {
    // The Facebook dialog cannot grant Instagram permissions until the Meta app has them ("Invalid Scopes"),
    // so rather than open a dialog that is certain to fail, say exactly what to set up.
    return page(
      cfg.appOrigin,
      "not_configured",
      `Instagram's login dialog needs your Meta app's Instagram keys. In developers.facebook.com → your app → Instagram → "API setup with Instagram login": (1) add ${cfg.redirectUri} under Valid OAuth redirect URIs, (2) copy the Instagram app ID and secret into IG_APP_ID and IG_APP_SECRET in .env.local, (3) restart the server and click Log in with Instagram again.`,
    );
  }
  const portalId = new URL(request.url).searchParams.get("portalId") ?? "";
  const allowed = guardCs(request, portalId, "connections.manage");
  if (!portalId || !(allowed.ok || allowSmStart(request, portalId))) return page(cfg.appOrigin, "forbidden", "You are not allowed to connect accounts for this client.");
  const session: SessionPayload = { state: randomToken(24), issuedAt: Date.now(), purpose: "social", portalId };
  const res = NextResponse.redirect(buildInstagramAuthUrl(session.state));
  setSessionCookie(res, session);
  return res;
}
