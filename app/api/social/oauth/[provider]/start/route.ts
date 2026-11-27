// GET /api/social/oauth/[provider]/start?purpose=social&portalId=sm|… - TikTok, Pinterest and Threads sign-in. Opens the platform's own consent screen in the popup
// (we never draw or collect anything from it). Only a signed-in admin or reseller who owns the brand in the key can start it.
import { NextRequest, NextResponse } from "next/server";
import { randomToken } from "@/lib/facebook/crypto";
import { resultPage } from "@/lib/facebook/result-page";
import { setSessionCookie, type SessionPayload } from "@/lib/facebook/session";
import { allowSmStart } from "@/lib/social/oauth-guard";
import { appOrigin, buildAuthUrl, isSimpleProvider, providerConfigured } from "@/lib/social/oauth-more";

const page = (provider: string, code: string, reason: string) =>
  new NextResponse(resultPage(appOrigin(), { type: `${provider}-auth-error`, code, reason }, "Sign-in unavailable"), { headers: { "Content-Type": "text/html; charset=utf-8" } });

export async function GET(request: NextRequest, ctx: { params: Promise<{ provider: string }> }): Promise<Response> {
  const { provider } = await ctx.params;
  if (!isSimpleProvider(provider)) return new NextResponse("Not found", { status: 404 });
  if (!providerConfigured(provider)) return page(provider, "not_configured", "This platform is not set up on this server yet. Ask your admin to add its app credentials.");
  const key = new URL(request.url).searchParams.get("portalId") ?? "";
  if (!allowSmStart(request, key)) return page(provider, "forbidden", "You are not allowed to connect accounts for this brand.");
  const session: SessionPayload = { state: randomToken(24), issuedAt: Date.now(), purpose: "social", portalId: key };
  const res = NextResponse.redirect(buildAuthUrl(provider, session.state));
  setSessionCookie(res, session);
  return res;
}
