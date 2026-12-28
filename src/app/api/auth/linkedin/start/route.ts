// GET /api/auth/linkedin/start?portalId=… — Content Studio "Log in with LinkedIn". Redirects the popup to
// LINKEDIN's own consent screen. We never render, imitate or collect anything from LinkedIn's screens.

import { NextRequest, NextResponse } from "next/server";
import { randomToken } from "@/lib/facebook/crypto";
import { resultPage } from "@/lib/facebook/result-page";
import { setSessionCookie, type SessionPayload } from "@/lib/facebook/session";
import { buildLinkedInAuthUrl, linkedinConfig, linkedinConfigured } from "@/lib/content-studio/linkedin-login";
import { guardCs } from "@/lib/content-studio/guard";
import { allowSmStart } from "@/lib/social/oauth-guard";

function page(origin: string, code: string, reason: string): Response {
  return new NextResponse(resultPage(origin, { type: "li-auth-error", code, reason }, "LinkedIn sign-in unavailable"), { headers: { "Content-Type": "text/html; charset=utf-8" } });
}

export async function GET(request: NextRequest): Promise<Response> {
  const cfg = linkedinConfig();
  if (!linkedinConfigured()) {
    return page(
      cfg.appOrigin,
      "not_configured",
      `LinkedIn login needs a LinkedIn app. At linkedin.com/developers create an app, add the products "Sign In with LinkedIn using OpenID Connect" and "Share on LinkedIn", add ${cfg.redirectUri} under Authorized redirect URLs, then put the Client ID and Client Secret in LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET in .env.local and restart the server.`,
    );
  }
  const portalId = new URL(request.url).searchParams.get("portalId") ?? "";
  const allowed = guardCs(request, portalId, "connections.manage");
  if (!portalId || !(allowed.ok || allowSmStart(request, portalId))) return page(cfg.appOrigin, "forbidden", "You are not allowed to connect accounts for this client.");
  const session: SessionPayload = { state: randomToken(24), issuedAt: Date.now(), purpose: "social", portalId };
  const res = NextResponse.redirect(buildLinkedInAuthUrl(session.state));
  setSessionCookie(res, session);
  return res;
}
