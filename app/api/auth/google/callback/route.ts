// GET /api/auth/google/callback — Google redirects the popup here. We validate the
// CSRF state, exchange the code for tokens server-side, fetch the Gmail identity and
// the accessible Google Ads customers, store the tokens encrypted at rest, then answer
// with a tiny HTML page that posts the result to the opener (exact app origin only) and
// closes the popup. On any error we post {type:'google-auth-error', reason} the same way.
// Nothing is simulated: without configured credentials we report a configuration error.

import { NextRequest, NextResponse } from "next/server";
import { validateCallbackState } from "@/lib/google/logic";
import { clearSessionCookie, readSession } from "@/lib/google/session";
import { deleteToken, saveToken } from "@/lib/google/store";
import { currentUserId } from "@/lib/google/user";
import { ownerUserId } from "@/lib/google/owner";
import {
  exchangeCode,
  fetchAccessibleCustomers,
  fetchCustomer,
  fetchUserInfo,
  GoogleApiError,
  type GoogleAdsCustomer,
} from "@/lib/google/oauth";
import { getConfig, isRealOAuth } from "@/lib/google/config";
import { resultPage } from "@/lib/google/result-page";
import { createGrant } from "@/lib/content-studio/social-grants";
import { gbpCandidates } from "@/lib/content-studio/social-oauth";
import { smKeyProduct } from "@/lib/social/oauth-guard";
import { youtubeCandidates } from "@/lib/social/youtube";

const MAX_CUSTOMERS = 12;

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
        type: "google-auth-error",
        code: "not_configured",
        reason:
          "Google is not configured — add GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI to .env.local (see README “Google sign-in”).",
      },
      "Google sign-in unavailable",
    );
  }

  const check = validateCallbackState(session, query);
  if (!check.ok) {
    // On denial, tell the opener exactly which permissions were requested so the UI can
    // explain each one — Google's dialog itself stays entirely on accounts.google.com.
    const denied = query.error === "access_denied";
    return done(
      {
        type: "google-auth-error",
        reason: check.error,
        code: denied ? "permission_denied" : "state_invalid",
        requestedScopes: denied ? cfg.scopes : undefined,
      },
      "Google sign-in failed",
    );
  }

  // Content Studio flow: keep the tokens server-side, hand the browser only the location pick list.
  if (session?.purpose === "social" && session.portalId) {
    try {
      const tokens = await exchangeCode(query.code as string, cfg.redirectUri);
      const me = await fetchUserInfo(tokens.accessToken);
      const found = smKeyProduct(session.portalId) === "youtube"
        ? await youtubeCandidates(tokens.accessToken, tokens.refreshToken, tokens.expiresAt)
        : await gbpCandidates(tokens.accessToken, tokens.refreshToken, tokens.expiresAt);
      const { grantId, options } = createGrant(session.portalId, "google", found.candidates);
      return done(
        {
          type: "google-auth-success",
          social: true,
          grantId,
          options,
          googleUser: { id: me.id, email: me.email, name: me.name },
          note: found.error ?? (found.candidates.length === 0 ? (smKeyProduct(session.portalId) === "youtube" ? "No YouTube channel was found for this Google account. Create a channel on YouTube first." : "No Business Profile locations were found for this Google account.") : undefined),
        },
        "Google sign-in complete",
      );
    } catch (e) {
      const info = e instanceof GoogleApiError ? e.info : null;
      return done({ type: "google-auth-error", reason: info?.message ?? "Unexpected error during Google sign-in.", code: info?.permissionLost ? "permission_missing" : "error" }, "Google sign-in failed");
    }
  }

  try {
    // Owner-portal flow: the start route tagged the session cookie with the portal id
    // (verified there) — the grant is filed under the PORTAL's key so the agency vault
    // grant ("u_admin") is never touched. Otherwise this is the agency flow.
    const isOwnerFlow = session?.identity === "owner" && !!session.portalId;
    const userId = isOwnerFlow ? ownerUserId(session!.portalId!) : (await currentUserId());

    const tokens = await exchangeCode(query.code as string, cfg.redirectUri);
    const me = await fetchUserInfo(tokens.accessToken);

    // Google Ads account discovery — best effort: the Gmail account itself is
    // connected either way; an empty list is reported honestly to the opener.
    let customers: GoogleAdsCustomer[] = [];
    let customersError: string | undefined;
    try {
      const ids = (await fetchAccessibleCustomers(tokens.accessToken)).slice(0, MAX_CUSTOMERS);
      const details = await Promise.allSettled(
        ids.map((id) => fetchCustomer(tokens.accessToken, id, ids.filter((x) => x !== id))),
      );
      customers = details.map((r, i) =>
        r.status === "fulfilled"
          ? r.value
          : { customerId: ids[i], descriptiveName: "", currencyCode: "", timeZone: "" },
      );
    } catch (e) {
      customersError =
        e instanceof GoogleApiError
          ? e.info.message
          : "Could not list the Google Ads accounts for this Google account.";
    }

    saveToken({
      userId,
      googleUserId: me.id,
      email: me.email,
      name: me.name,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresAt: tokens.expiresAt,
      scopes: tokens.scope ? tokens.scope.split(/\s+/).filter(Boolean) : cfg.scopes,
      customerIds: customers.map((c) => c.customerId),
    });

    return done(
      {
        type: "google-auth-success",
        googleUser: { id: me.id, email: me.email, name: me.name, pictureUrl: me.pictureUrl },
        customers,
        customersError,
      },
      "Google sign-in complete",
    );
  } catch (e) {
    const info = e instanceof GoogleApiError ? e.info : null;
    if (info?.tokenDead) {
      // Expired or revoked grant — clear the stored token so the client can immediately
      // reopen the popup for a fresh authentication.
      const isOwnerFlow = session?.identity === "owner" && !!session.portalId;
      deleteToken(isOwnerFlow ? ownerUserId(session!.portalId!) : (await currentUserId()));
    }
    return done(
      {
        type: "google-auth-error",
        reason: info?.message ?? "Unexpected error during Google sign-in.",
        code: info?.tokenDead ? "token_expired" : info?.permissionLost ? "permission_missing" : "error",
      },
      "Google sign-in failed",
    );
  }
}
