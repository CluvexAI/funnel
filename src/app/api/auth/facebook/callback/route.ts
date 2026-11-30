// GET /api/auth/facebook/callback — Facebook redirects the popup here. We validate the
// CSRF state, exchange the code for a long-lived token server-side, fetch the profile and
// ad accounts, store the token encrypted at rest, then answer with a tiny HTML page that
// posts the result to the opener (exact app origin only) and closes the popup.
// On any error we post {type:'fb-auth-error', reason} the same way. Nothing is simulated:
// without configured credentials we report a configuration error instead.

import { NextRequest, NextResponse } from "next/server";
import { validateCallbackState } from "@/lib/facebook/logic";
import { clearSessionCookie, readSession } from "@/lib/facebook/session";
import { deleteToken, saveToken } from "@/lib/facebook/store";
import { currentUserId } from "@/lib/facebook/user";
import { ownerUserId } from "@/lib/facebook/owner";
import { exchangeCode, exchangeLongLived, FacebookApiError, fetchAdAccounts, fetchMe } from "@/lib/facebook/graph";
import { getConfig, isRealOAuth } from "@/lib/facebook/config";
import { resultPage } from "@/lib/facebook/result-page";
import { createGrant } from "@/lib/content-studio/social-grants";
import { facebookCandidates } from "@/lib/content-studio/social-oauth";

export async function GET(request: NextRequest): Promise<Response> {
  const cfg = getConfig();
  const session = readSession(request);
  const url = new URL(request.url);
  const query = {
    state: url.searchParams.get("state"),
    error: url.searchParams.get("error"),
    code: url.searchParams.get("code"),
  };

  const done = (payload: Record<string, unknown>, label: string): Response => {
    const response = new NextResponse(resultPage(cfg.appOrigin, payload, label), {
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
    clearSessionCookie(response);
    return response;
  };

  if (!isRealOAuth()) {
    return done(
      {
        type: "fb-auth-error",
        code: "not_configured",
        reason: "Facebook is not configured — add FB_APP_ID, FB_APP_SECRET and FB_REDIRECT_URI to .env.local (see README).",
      },
      "Facebook sign-in unavailable",
    );
  }

  const check = validateCallbackState(session, query);
  if (!check.ok) {
    // On denial, tell the opener exactly which permissions were requested so the UI can
    // explain each one — Facebook's dialog itself stays entirely on facebook.com.
    const denied = query.error === "access_denied";
    return done(
      {
        type: "fb-auth-error",
        reason: check.error,
        code: denied ? "permission_denied" : "state_invalid",
        requestedScopes: denied ? cfg.scopes : undefined,
      },
      "Facebook sign-in failed",
    );
  }

  // Content Studio flow: keep the Page / Instagram tokens server-side, hand the browser only the pick list.
  if (session?.purpose === "social" && session.portalId) {
    try {
      const short = await exchangeCode(query.code as string, cfg.redirectUri);
      const long = await exchangeLongLived(short.token);
      const me = await fetchMe(long.token);
      const candidates = await facebookCandidates(long.token);
      const { grantId, options } = createGrant(session.portalId, "facebook", candidates);
      return done(
        {
          type: "fb-auth-success",
          social: true,
          grantId,
          options,
          fbUser: { id: me.id, name: me.name },
          note: candidates.length === 0 ? "This Facebook account manages no Pages it can post to. Make sure you are an admin of the Page and tick the Page when Facebook asks." : undefined,
        },
        "Facebook sign-in complete",
      );
    } catch (e) {
      const info = e instanceof FacebookApiError ? e.info : null;
      return done({ type: "fb-auth-error", reason: info?.message ?? "Unexpected error during Facebook sign-in.", code: info?.permissionLost ? "permission_missing" : "error" }, "Facebook sign-in failed");
    }
  }

  try {
    // Owner-portal flow: the start route tagged the session cookie with the portal id
    // (verified there) — the grant is filed under the PORTAL's key so the agency vault
    // grant ("u_admin") is never touched. Otherwise this is the agency flow.
    const isOwnerFlow = session?.identity === "owner" && !!session.portalId;
    const userId = isOwnerFlow ? ownerUserId(session!.portalId!) : (await currentUserId());

    const short = await exchangeCode(query.code as string, cfg.redirectUri);
    const long = await exchangeLongLived(short.token);
    const me = await fetchMe(long.token);
    const adAccounts = await fetchAdAccounts(long.token);

    saveToken({
      userId,
      fbUserId: me.id,
      accessToken: long.token,
      expiresAt: long.expiresAt,
      scopes: cfg.scopes,
      adAccountIds: adAccounts.map((a) => a.id),
    });

    return done(
      {
        type: "fb-auth-success",
        adAccounts,
        fbUser: { id: me.id, name: me.name },
      },
      "Facebook sign-in complete",
    );
  } catch (e) {
    const info = e instanceof FacebookApiError ? e.info : null;
    if (info?.tokenDead) {
      // Marketing API 190/102: expired or revoked — clear the stored token so the client
      // can immediately reopen the popup for a fresh authentication.
      const isOwnerFlow = session?.identity === "owner" && !!session.portalId;
      deleteToken(isOwnerFlow ? ownerUserId(session!.portalId!) : (await currentUserId()));
    }
    return done(
      {
        type: "fb-auth-error",
        reason: info?.message ?? "Unexpected error during Facebook sign-in.",
        code: info?.tokenDead ? "token_expired" : info?.permissionLost ? "permission_missing" : "error",
      },
      "Facebook sign-in failed",
    );
  }
}
