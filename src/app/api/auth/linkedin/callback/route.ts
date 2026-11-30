// GET /api/auth/linkedin/callback — LinkedIn redirects the popup here. Validates the CSRF state, trades the code
// for a token SERVER-SIDE and leaves a short-lived grant (the token never reaches the browser).

import { NextRequest, NextResponse } from "next/server";
import { clearSessionCookie, readSession } from "@/lib/facebook/session";
import { resultPage } from "@/lib/facebook/result-page";
import { exchangeLinkedInCode, fetchLinkedInProfile, linkedinConfig, linkedinConfigured } from "@/lib/content-studio/linkedin-login";
import { createGrant } from "@/lib/content-studio/social-grants";

export async function GET(request: NextRequest): Promise<Response> {
  const cfg = linkedinConfig();
  const session = readSession(request);
  const url = new URL(request.url);
  const state = url.searchParams.get("state");
  const code = url.searchParams.get("code");
  const error = url.searchParams.get("error");

  const done = (payload: Record<string, unknown>, label: string): Response => {
    const res = new NextResponse(resultPage(cfg.appOrigin, payload, label), { headers: { "Content-Type": "text/html; charset=utf-8" } });
    clearSessionCookie(res);
    return res;
  };
  const fail = (c: string, reason: string) => done({ type: "li-auth-error", code: c, reason }, "LinkedIn sign-in failed");

  if (!linkedinConfigured()) return fail("not_configured", "LinkedIn login is not configured — add LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET to .env.local.");
  if (error) return fail(error === "user_cancelled_authorize" || error === "access_denied" ? "permission_denied" : "error", error === "user_cancelled_authorize" || error === "access_denied" ? "LinkedIn permission was not granted." : `LinkedIn returned an error: ${error}`);
  if (!session || session.purpose !== "social" || !session.portalId || !state || state !== session.state || !code) {
    return fail("state_invalid", "The sign-in session expired — please start again.");
  }
  try {
    const t = await exchangeLinkedInCode(code);
    const me = await fetchLinkedInProfile(t.token);
    const { grantId, options } = createGrant(session.portalId, "linkedin", [
      { kind: "linkedin", id: me.id, label: me.name, sub: "LinkedIn profile", token: t.token, expiresAt: t.expiresAt, refreshToken: t.refreshToken },
    ]);
    return done({ type: "li-auth-success", social: true, grantId, options }, "LinkedIn sign-in complete");
  } catch (e) {
    return fail("error", e instanceof Error ? e.message : "Unexpected error during LinkedIn sign-in.");
  }
}
