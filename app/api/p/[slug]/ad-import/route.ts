// GET /api/p/:slug/ad-import?platform=facebook|google&account=<id> — the campaigns that already exist in one of the
// owner's linked ad accounts, for "Launch Ad → Import Campaign" in Paid Ads. Read-only: nothing is created or changed.
// Uses the owner's own grant (never the agency's); the account must be one they linked from this portal.
// Behind the owner code-gate session; tokens never leave the server.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { failure } from "@/lib/auth/http";
import { guardOwner } from "@/lib/client-portals/guard";
import { makeLimiter } from "@/lib/client-portals/rate-limit";
import { fromGoogle, fromMeta, GOOGLE_CAMPAIGN_QUERY } from "@/lib/client-portals/ad-import";
import { isRealOAuth as fbConfigured } from "@/lib/facebook/config";
import { getRecord as fbRecord, deleteToken as fbDelete, revealToken as fbToken } from "@/lib/facebook/store";
import { ownerUserId as fbOwnerId } from "@/lib/facebook/owner";
import { isTokenValid } from "@/lib/facebook/logic";
import { fetchCampaigns } from "@/lib/facebook/ads";
import { FacebookApiError } from "@/lib/facebook/graph";
import { isRealOAuth as ggConfigured } from "@/lib/google/config";
import { getRecord as ggRecord, deleteToken as ggDelete } from "@/lib/google/store";
import { ownerUserId as ggOwnerId } from "@/lib/google/owner";
import { freshAccessToken } from "@/lib/google/access";
import { adsSearch, GoogleApiError } from "@/lib/google/oauth";

const limit = makeLimiter(40, 10 * 60 * 1000);

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const guard = guardOwner(request, slug);
  if (!guard.ok) return guard.response;
  const portalId = guard.portal.id;

  const gate = limit(portalId);
  if (!gate.ok) return failure({ error: "Too many requests. Try again in a few minutes.", code: "throttled", status: 429, retryInMs: gate.retryInMs });

  const platform = request.nextUrl.searchParams.get("platform");
  const account = (request.nextUrl.searchParams.get("account") ?? "").trim();

  if (platform === "facebook") {
    if (!fbConfigured()) return failure({ error: "Facebook isn't configured on this server yet.", code: "not_configured", status: 501 });
    const owner = fbOwnerId(portalId);
    const record = fbRecord(owner);
    if (!record) return failure({ error: "Link your Facebook account first (Ad Accounts tab).", code: "not_linked", status: 409 });
    if (!isTokenValid(record.expiresAt, Date.now())) return failure({ error: "Your Facebook link has expired — reconnect it in the Ad Accounts tab.", code: "token_expired", status: 401 });
    // The account must be one the owner linked — a guessed id from the browser reads nothing.
    if (!/^act_\d+$/.test(account) || !record.adAccountIds.includes(account)) return failure({ error: "That ad account isn't linked to this portal.", code: "forbidden", status: 403 });
    try {
      const campaigns = fromMeta(await fetchCampaigns(fbToken(record), account));
      return NextResponse.json({ ok: true, campaigns });
    } catch (e) {
      const info = e instanceof FacebookApiError ? e.info : null;
      if (info?.tokenDead) {
        fbDelete(owner);
        return failure({ error: "Facebook says your login expired — reconnect it in the Ad Accounts tab.", code: "token_expired", status: 401 });
      }
      return failure({ error: info?.message ?? "Couldn't read campaigns from Facebook.", code: "platform_error", status: 502 });
    }
  }

  if (platform === "google") {
    if (!ggConfigured()) return failure({ error: "Google isn't configured on this server yet.", code: "not_configured", status: 501 });
    const owner = ggOwnerId(portalId);
    const record = ggRecord(owner);
    if (!record) return failure({ error: "Link your Google account first (Ad Accounts tab).", code: "not_linked", status: 409 });
    const customerId = account.replace(/\D/g, "");
    if (!customerId || !record.customerIds.includes(customerId)) return failure({ error: "That ad account isn't linked to this portal.", code: "forbidden", status: 403 });
    const accessToken = await freshAccessToken(record);
    if (!accessToken) return failure({ error: "Your Google link has expired — reconnect it in the Ad Accounts tab.", code: "token_expired", status: 401 });
    try {
      const rows = await adsSearch(accessToken, customerId, GOOGLE_CAMPAIGN_QUERY, record.customerIds.filter((id) => id !== customerId));
      return NextResponse.json({ ok: true, campaigns: fromGoogle(rows) });
    } catch (e) {
      const info = e instanceof GoogleApiError ? e.info : null;
      if (info?.tokenDead) {
        ggDelete(owner);
        return failure({ error: "Google says your login expired — reconnect it in the Ad Accounts tab.", code: "token_expired", status: 401 });
      }
      return failure({ error: e instanceof Error ? e.message.slice(0, 300) : "Couldn't read campaigns from Google Ads.", code: "platform_error", status: 502 });
    }
  }

  return failure({ error: "Choose Facebook or Google.", code: "bad_request", status: 400 });
}
