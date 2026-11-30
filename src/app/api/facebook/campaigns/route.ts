// GET /api/facebook/campaigns?account=act_<id> — the existing campaigns of one stored
// Meta ad account (the "which campaigns to sync" picker). Read-only Marketing API call,
// restricted to ad accounts inside the stored grant.

import { NextRequest, NextResponse } from "next/server";
import { connection } from "next/server";
import { fetchCampaigns } from "@/lib/facebook/ads";
import { FacebookApiError } from "@/lib/facebook/graph";
import { getRecord, toPublic, revealToken, deleteToken } from "@/lib/facebook/store";
import { currentUserId } from "@/lib/facebook/user";
import { isRealOAuth } from "@/lib/facebook/config";
import { isTokenValid } from "@/lib/facebook/logic";

export async function GET(request: NextRequest): Promise<Response> {
  await connection();

  if (!isRealOAuth()) {
    return NextResponse.json(
      { error: "Facebook is not configured — add FB_APP_ID, FB_APP_SECRET and FB_REDIRECT_URI to .env.local (see README).", code: "not_configured" },
      { status: 501 },
    );
  }

  // Listing campaigns is read-only: a valid token is enough. The fresh-sign-in gate
  // belongs to the launch flow (POST /api/facebook/launch), not to reads — otherwise
  // the "which campaigns to sync" picker goes empty every 15 minutes.
  const record = getRecord((await currentUserId()));
  const pub = record ? toPublic(record) : null;
  if (!pub || !isTokenValid(pub.expiresAt, Date.now())) {
    return NextResponse.json(
      {
        error: pub ? "Facebook token expired — sign in again." : "Facebook sign-in required.",
        code: pub ? "token_expired" : "disconnected",
      },
      { status: 401 },
    );
  }

  // Account allowlist — only accounts inside the stored grant may be queried.
  const requested = new URL(request.url).searchParams.get("account") ?? "";
  const account = requested.replace(/^act_/, "");
  const allowed = pub.adAccountIds.map((id) => id.replace(/^act_/, ""));
  if (!account || !allowed.includes(account)) {
    return NextResponse.json({ error: "This ad account is not in the stored Facebook grant." }, { status: 403 });
  }

  try {
    const campaigns = await fetchCampaigns(revealToken(record!), account);
    return NextResponse.json({ campaigns });
  } catch (e) {
    const info = e instanceof FacebookApiError ? e.info : null;
    if (info?.tokenDead) {
      deleteToken((await currentUserId()));
      return NextResponse.json({ error: info.message, code: "token_expired" }, { status: 401 });
    }
    return NextResponse.json({ error: info?.message ?? "Unexpected error loading campaigns." }, { status: 502 });
  }
}
