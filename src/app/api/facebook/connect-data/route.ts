// GET /api/facebook/connect-data — EVERYTHING the post-connect setup panel needs, in a
// single request: the logged-in profile (name + picture), the Facebook Pages the person
// can act on, the Meta ad accounts, and the existing campaigns per ad account. Uses the
// stored encrypted token; never returns it. No fixtures, no mocks.

import { NextResponse } from "next/server";
import { connection } from "next/server";
import { FacebookApiError, fetchAdAccounts, fetchPages, fetchProfile } from "@/lib/facebook/graph";
import { fetchCampaigns, type MetaCampaignSummary } from "@/lib/facebook/ads";
import { deleteToken, getRecord, revealToken } from "@/lib/facebook/store";
import { currentUserId } from "@/lib/facebook/user";
import { isRealOAuth } from "@/lib/facebook/config";

export async function GET(): Promise<Response> {
  // Always live Graph data — never prerendered (cacheComponents).
  await connection();

  if (!isRealOAuth()) {
    return NextResponse.json(
      { error: "Facebook is not configured — add FB_APP_ID, FB_APP_SECRET and FB_REDIRECT_URI to .env.local (see README).", code: "not_configured" },
      { status: 501 },
    );
  }

  const record = getRecord((await currentUserId()));
  if (!record) {
    return NextResponse.json({ error: "Facebook sign-in required.", code: "disconnected" }, { status: 401 });
  }

  try {
    const token = revealToken(record);
    const [profile, pages, adAccounts] = await Promise.all([
      fetchProfile(token),
      fetchPages(token),
      fetchAdAccounts(token),
    ]);

    // Existing campaigns per ad account — one connect fetches all details.
    // A single account failing must not hide the rest of the panel. On failure the key
    // is left ABSENT ("unknown") — never [] — because the client treats a present
    // listing as authoritative and would drop campaigns that still exist on Meta.
    const campaigns: Record<string, MetaCampaignSummary[]> = {};
    await Promise.all(
      adAccounts.map(async (a) => {
        try {
          campaigns[a.id] = await fetchCampaigns(token, a.accountId);
        } catch (e) {
          if (e instanceof FacebookApiError && e.info.tokenDead) throw e;
        }
      }),
    );

    return NextResponse.json({ profile, pages, adAccounts, campaigns });
  } catch (e) {
    const info = e instanceof FacebookApiError ? e.info : null;
    if (info?.tokenDead) {
      // Marketing API 190/102 — expired or revoked: clear the token so the client can
      // reopen the sign-in popup.
      deleteToken((await currentUserId()));
      return NextResponse.json({ error: info.message, code: "token_expired" }, { status: 401 });
    }
    console.error("[facebook/connect-data]", e);
    return NextResponse.json({ error: info?.message ?? "Unexpected error loading Facebook data." }, { status: 502 });
  }
}
