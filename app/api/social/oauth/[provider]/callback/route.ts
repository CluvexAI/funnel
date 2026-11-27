// GET /api/social/oauth/[provider]/callback - the platform sends the popup back here. The state is checked against the cookie made at the start, the code is traded for tokens ON THE
// SERVER, and a short-lived grant is left (tokens stay here). The popup then tells the opener only the grant id and the labels to pick from.
import { NextRequest, NextResponse } from "next/server";
import { clearSessionCookie, readSession } from "@/lib/facebook/session";
import { resultPage } from "@/lib/facebook/result-page";
import { createGrant } from "@/lib/content-studio/social-grants";
import { isSmKey } from "@/lib/social/oauth-guard";
import { appOrigin, candidates, exchange, isSimpleProvider, providerConfigured } from "@/lib/social/oauth-more";

export async function GET(request: NextRequest, ctx: { params: Promise<{ provider: string }> }): Promise<Response> {
  const { provider } = await ctx.params;
  if (!isSimpleProvider(provider)) return new NextResponse("Not found", { status: 404 });
  const session = readSession(request);
  const url = new URL(request.url);
  const state = url.searchParams.get("state");
  const code = url.searchParams.get("code");
  const error = url.searchParams.get("error");

  const done = (payload: Record<string, unknown>, label: string): Response => {
    const res = new NextResponse(resultPage(appOrigin(), payload, label), { headers: { "Content-Type": "text/html; charset=utf-8" } });
    clearSessionCookie(res);
    return res;
  };
  const fail = (c: string, reason: string) => done({ type: `${provider}-auth-error`, code: c, reason }, "Sign-in failed");

  if (!providerConfigured(provider)) return fail("not_configured", "This platform is not set up on this server yet.");
  if (error) return fail(error === "access_denied" ? "permission_denied" : "error", error === "access_denied" ? "You cancelled the sign-in." : "The platform refused the sign-in.");
  if (!session || session.purpose !== "social" || !session.portalId || !isSmKey(session.portalId) || !state || state !== session.state || !code) {
    return fail("state_invalid", "The sign-in session expired. Please start again.");
  }
  try {
    const tokens = await exchange(provider, code);
    const found = await candidates(provider, tokens);
    const { grantId, options } = createGrant(session.portalId, provider, found);
    return done({ type: `${provider}-auth-success`, social: true, grantId, options, note: found.length === 0 ? "Nothing to connect was found for this account." : undefined }, "Sign-in complete");
  } catch (e) {
    return fail("error", e instanceof Error ? e.message : "Unexpected error during sign-in.");
  }
}
