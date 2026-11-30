// POST /api/facebook/campaign-action — real Marketing API mutations for the Campaigns
// tab: pause/resume, edit, delete, clone. Every action runs on Meta FIRST; the caller
// updates the local store only after Meta accepts, so the portal never drifts from
// Ads Manager. Read/write uses the stored encrypted token; the account allowlist is the
// stored grant. Nothing here mocks a result.

import { NextRequest, NextResponse } from "next/server";
import { connection } from "next/server";
import {
  cloneMetaCampaign,
  deleteMetaCampaign,
  setMetaCampaignStatus,
  updateMetaCampaign,
} from "@/lib/facebook/ads";
import { FacebookApiError } from "@/lib/facebook/graph";
import { getRecord, toPublic, revealToken, deleteToken } from "@/lib/facebook/store";
import { currentUserId } from "@/lib/facebook/user";
import { isRealOAuth } from "@/lib/facebook/config";
import { isTokenValid } from "@/lib/facebook/logic";

interface ActionBody {
  action?: unknown;
  campaignId?: unknown;
  accountId?: unknown;
  status?: unknown;
  name?: unknown;
  dailyBudgetMinor?: unknown;
}

export async function POST(request: NextRequest): Promise<Response> {
  await connection();

  if (!isRealOAuth()) {
    return NextResponse.json(
      { error: "Facebook is not configured — add FB_APP_ID, FB_APP_SECRET and FB_REDIRECT_URI to .env.local (see README).", code: "not_configured" },
      { status: 501 },
    );
  }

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

  let body: ActionBody;
  try {
    body = (await request.json()) as ActionBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const { action, campaignId, accountId } = body;
  if (typeof campaignId !== "string" || !/^\d+$/.test(campaignId)) {
    return NextResponse.json({ error: "A real Meta campaign id is required." }, { status: 400 });
  }
  if (typeof accountId !== "string") {
    return NextResponse.json({ error: "accountId is required." }, { status: 400 });
  }

  // Account allowlist — only accounts inside the stored grant may be written to.
  const allowed = pub.adAccountIds.map((id) => id.replace(/^act_/, ""));
  const bareAccount = accountId.replace(/^act_/, "");
  if (!allowed.includes(bareAccount)) {
    return NextResponse.json({ error: "This ad account is not in the stored Facebook grant." }, { status: 403 });
  }

  const token = revealToken(record!);
  try {
    switch (action) {
      case "status": {
        const status = body.status === "ACTIVE" ? "ACTIVE" : "PAUSED";
        await setMetaCampaignStatus(token, campaignId, status);
        return NextResponse.json({ ok: true, action, campaignId, status });
      }
      case "update": {
        const patch: { name?: string; dailyBudgetMinor?: number } = {};
        if (typeof body.name === "string" && body.name.trim()) patch.name = body.name.trim();
        if (typeof body.dailyBudgetMinor === "number" && Number.isFinite(body.dailyBudgetMinor) && body.dailyBudgetMinor > 0) {
          patch.dailyBudgetMinor = Math.round(body.dailyBudgetMinor);
        }
        if (!Object.keys(patch).length) {
          return NextResponse.json({ error: "Nothing to update." }, { status: 400 });
        }
        await updateMetaCampaign(token, campaignId, patch);
        return NextResponse.json({ ok: true, action, campaignId, patch });
      }
      case "delete": {
        await deleteMetaCampaign(token, campaignId);
        return NextResponse.json({ ok: true, action, campaignId });
      }
      case "clone": {
        const result = await cloneMetaCampaign(token, bareAccount, campaignId);
        return NextResponse.json({ ok: true, action, ...result });
      }
      default:
        return NextResponse.json({ error: `Unknown action: ${String(action)}` }, { status: 400 });
    }
  } catch (e) {
    const info = e instanceof FacebookApiError ? e.info : null;
    if (info?.tokenDead) {
      deleteToken((await currentUserId()));
      return NextResponse.json({ error: info.message, code: "token_expired" }, { status: 401 });
    }
    return NextResponse.json(
      { error: info?.message ?? "Unexpected error during the Facebook action." },
      { status: 502 },
    );
  }
}
