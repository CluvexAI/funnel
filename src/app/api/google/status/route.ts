// GET /api/google/status — the connect gate probe. Reports whether a Google account is
// connected and which Gmail address / Google Ads customers it carries. Never returns
// the tokens themselves.

import { NextResponse } from "next/server";
import { connection } from "next/server";
import { deriveGoogleStatus } from "@/lib/google/logic";
import { getRecord, toPublic } from "@/lib/google/store";
import { currentUserId } from "@/lib/google/user";
import { getConfig, isRealOAuth, REQUIRED_SCOPES } from "@/lib/google/config";

export async function GET(): Promise<Response> {
  // Always reflect the current token state — never prerendered (cacheComponents).
  await connection();
  const cfg = getConfig();
  const record = getRecord((await currentUserId()));
  const gate = deriveGoogleStatus(record ? toPublic(record) : null, Date.now());

  const granted = record?.scopes ?? [];
  const missingPermissions = REQUIRED_SCOPES.filter((s) => !granted.includes(s));

  return NextResponse.json({
    status: gate.state,
    reason: gate.state === "token_expired" ? "The stored Google sign-in has expired — please connect again." : undefined,
    // False when GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are missing — the UI shows a setup notice.
    configured: isRealOAuth(),
    email: record?.email ?? null,
    customerIds: record?.customerIds ?? [],
    missingPermissions,
    reauthWindowMinutes: cfg.reauthWindowMinutes,
  });
}
