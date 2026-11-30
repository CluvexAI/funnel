// GET /api/auth/instagram/callback — Instagram redirects the popup here. Validates the CSRF state, trades the
// code for a long-lived token SERVER-SIDE, and leaves a short-lived grant (the token never reaches the browser).
// The popup then tells the opener which Instagram account signed in so the user can confirm and connect it.

import { NextRequest, NextResponse } from "next/server";
import { clearSessionCookie, readSession } from "@/lib/facebook/session";
import { resultPage } from "@/lib/facebook/result-page";
import { exchangeInstagramCode, fetchInstagramProfile, instagramConfig, instagramConfigured } from "@/lib/content-studio/instagram-login";
import { createGrant } from "@/lib/content-studio/social-grants";

export async function GET(request: NextRequest): Promise<Response> {
  const cfg = instagramConfig();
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
  const fail = (code2: string, reason: string) => done({ type: "ig-auth-error", code: code2, reason }, "Instagram sign-in failed");

  if (!instagramConfigured()) return fail("not_configured", "Instagram login is not configured — add IG_APP_ID and IG_APP_SECRET to .env.local.");
  if (error) return fail(error === "access_denied" ? "permission_denied" : "error", error === "access_denied" ? "Instagram permission denied — the requested permissions were not granted." : `Instagram returned an error: ${error}`);
  if (!session || session.purpose !== "social" || !session.portalId || !state || state !== session.state || !code) {
    return fail("state_invalid", "The sign-in session expired — please start again.");
  }

  try {
    // Instagram appends "#_" to the code; strip it defensively.
    const t = await exchangeInstagramCode(code.replace(/#_$/, ""));
    const me = await fetchInstagramProfile(t.token);
    const id = me.id || t.userId;
    const { grantId, options } = createGrant(session.portalId, "instagram", [
      { kind: "instagram", id, label: me.username ? `@${me.username}` : me.name || id, sub: `Instagram ${me.accountType ? me.accountType.toLowerCase().replace(/_/g, " ") : "account"}`, token: t.token, expiresAt: t.expiresAt, extra: { login: "instagram", username: me.username } },
    ]);
    const professional = !me.accountType || /business|media_creator|creator/i.test(me.accountType);
    return done(
      {
        type: "ig-auth-success",
        social: true,
        grantId,
        options,
        igUser: { id, username: me.username },
        note: professional ? undefined : "This looks like a personal Instagram account. Posting needs a Professional (Business or Creator) account — switch it in Instagram: Settings → Account type and tools.",
      },
      "Instagram sign-in complete",
    );
  } catch (e) {
    return fail("error", e instanceof Error ? e.message : "Unexpected error during Instagram sign-in.");
  }
}
