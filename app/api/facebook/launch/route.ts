// POST /api/facebook/launch — creates the campaign structure on the Facebook Marketing API
// (campaign → ad set → creative → ad, all PAUSED per plan §5.2 safe-by-default).
// The re-auth gate is enforced here too: the request is rejected unless the stored token is
// valid AND a re-authentication exists inside the freshness window. On 190/102 the stored
// token is cleared and the client is told to reopen the re-auth popup and resume.

import { NextRequest, NextResponse } from "next/server";
import { connection } from "next/server";
import { deriveGateStatus } from "@/lib/facebook/logic";
import { getRecord, toPublic, deleteToken, revealToken } from "@/lib/facebook/store";
import { currentUserId } from "@/lib/facebook/user";
import { getConfig, isRealOAuth } from "@/lib/facebook/config";
import { buildSpecs, createMetaLaunch, sanitizeLaunchRequest, type MetaCreatedObject } from "@/lib/facebook/ads";
import { FacebookApiError, fetchPages } from "@/lib/facebook/graph";

export async function POST(request: NextRequest): Promise<Response> {
  await connection();
  const cfg = getConfig();

  // 1. No real credentials — report it honestly (nothing is simulated).
  if (!isRealOAuth()) {
    return NextResponse.json(
      {
        error: "Facebook is not configured — add FB_APP_ID, FB_APP_SECRET and FB_REDIRECT_URI to .env.local (see README).",
        code: "not_configured",
      },
      { status: 501 },
    );
  }

  // 2. Re-auth gate — server-enforced (valid token + recent re-authentication).
  const record = getRecord((await currentUserId()));
  const gate = deriveGateStatus(record ? toPublic(record) : null, Date.now(), cfg.reauthWindowMinutes);
  if (gate.state !== "ready") {
    return NextResponse.json(
      {
        error:
          gate.state === "disconnected"
            ? "Facebook sign-in required before launching."
            : gate.state === "token_expired"
              ? "Facebook token expired — sign in again."
              : gate.reason ?? "Fresh Facebook re-authentication required before launching.",
        code: gate.state,
      },
      { status: 401 },
    );
  }

  // 3. Validate the untrusted payload.
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }
  const parsed = sanitizeLaunchRequest(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  // 4. Account allowlist — only accounts from the stored grant may be targeted.
  const requested = parsed.request.accounts?.length ? parsed.request.accounts : gate.adAccountIds;
  const accountIds = requested.filter((id) => gate.adAccountIds.includes(id));
  if (!accountIds.length) {
    return NextResponse.json({ error: "None of the requested ad accounts are in the stored Facebook grant." }, { status: 403 });
  }

  // 5. Create on the Marketing API.
  try {
    const token = revealToken(record!);
    // The creative posts as a Facebook Page; prefer one the person can ADVERTISE on.
    const pages = await fetchPages(token);
    const page = pages.find((p) => p.tasks.includes("ADVERTISE")) ?? pages[0];
    if (!page) {
      return NextResponse.json(
        { error: "No Facebook Page found on this login — Meta needs a Page to publish the ad creative.", code: "no_page" },
        { status: 400 },
      );
    }
    const specs = buildSpecs(parsed.request, accountIds).map((s) => ({ ...s, pageId: page.id }));
    const created: MetaCreatedObject[] = [];
    for (const spec of specs) created.push(await createMetaLaunch(token, spec));
    return NextResponse.json({ ok: true, created });
  } catch (e) {
    const info = e instanceof FacebookApiError ? e.info : null;
    if (info?.tokenDead) {
      // Marketing API 190/102 — expired or revoked: clear the stored token so the client
      // can reopen the re-auth popup and automatically resume the launch.
      deleteToken((await currentUserId()));
      return NextResponse.json({ error: info.message, code: "token_expired" }, { status: 401 });
    }
    return NextResponse.json(
      { error: info?.message ?? "Facebook Marketing API request failed.", code: info?.permissionLost ? "permission_missing" : "error" },
      { status: 502 },
    );
  }
}
