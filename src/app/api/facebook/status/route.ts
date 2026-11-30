// GET /api/facebook/status — the launch gate probe. Reports whether the stored Facebook
// token is valid AND recently re-authenticated. Never returns the token itself.

import { NextResponse } from "next/server";
import { connection } from "next/server";
import { deriveGateStatus } from "@/lib/facebook/logic";
import { getRecord, toPublic } from "@/lib/facebook/store";
import { currentUserId } from "@/lib/facebook/user";
import { getConfig, isRealOAuth } from "@/lib/facebook/config";

export async function GET(): Promise<Response> {
  // Always reflect the current token state — never prerendered (cacheComponents).
  await connection();
  const cfg = getConfig();
  const record = getRecord((await currentUserId()));
  const gate = deriveGateStatus(record ? toPublic(record) : null, Date.now(), cfg.reauthWindowMinutes);

  const required = ["ads_management", "ads_read"];
  const granted = record?.scopes ?? [];
  const missingPermissions = required.filter((s) => !granted.includes(s));

  return NextResponse.json({
    status: gate.state,
    reason: gate.state === "needs_reauth" ? gate.reason : undefined,
    adAccountIds: gate.state === "ready" ? gate.adAccountIds : [],
    missingPermissions,
    reauthWindowMinutes: cfg.reauthWindowMinutes,
    // False when FB_APP_ID / FB_APP_SECRET are missing — the UI shows a setup notice.
    configured: isRealOAuth(),
  });
}
