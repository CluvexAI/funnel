// POST /api/google/launch — creates the Google Ads launch structure for a connected
// customer: first the conversion action ("campaign conversion <ts>" — Converted lead,
// Many per click, value 1, 90-day click-through window), then the search campaign
// (budget → campaign → geo/age criteria → ad group → keywords → responsive search ad),
// PAUSED unless the plan explicitly asks for active. Mirrors the Facebook launch route:
// real OAuth only, the stored grant is the allowlist, tokens are refreshed here and
// never leave the server.

import { NextRequest, NextResponse } from "next/server";
import { connection } from "next/server";
import { isRealOAuth } from "@/lib/google/config";
import { GoogleApiError } from "@/lib/google/oauth";
import { createGoogleLaunch, type GoogleKeywordSpec, type GoogleLaunchSpec } from "@/lib/google/ads-write";
import { deleteToken } from "@/lib/google/store";
import { freshAccessToken, storedRecord } from "@/lib/google/access";
import { describeProbe, probeCustomerAccess } from "@/lib/google/diagnose";

interface LaunchBody {
  customerId?: unknown;
  name?: unknown;
  dailyBudget?: unknown;
  destinationUrl?: unknown;
  headlines?: unknown;
  descriptions?: unknown;
  locations?: unknown;
  ageRange?: unknown;
  keywords?: unknown;
  launchMode?: unknown;
}

function sanitize(body: LaunchBody): { ok: true; spec: GoogleLaunchSpec } | { ok: false; error: string } {
  const customerId = typeof body.customerId === "string" ? body.customerId.replace(/\D/g, "") : "";
  if (!customerId) return { ok: false, error: "customerId is required." };
  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 120) : "";
  if (!name) return { ok: false, error: "Campaign name is required." };
  const dailyBudget = Number(body.dailyBudget);
  if (!Number.isFinite(dailyBudget) || dailyBudget <= 0) {
    return { ok: false, error: "dailyBudget must be a positive number." };
  }
  const destinationUrl = typeof body.destinationUrl === "string" ? body.destinationUrl : "";
  if (!/^https:\/\//i.test(destinationUrl)) {
    return { ok: false, error: "destinationUrl must start with https://." };
  }
  const headlines = (Array.isArray(body.headlines) ? body.headlines : [])
    .filter((h): h is string => typeof h === "string")
    .slice(0, 15);
  const descriptions = (Array.isArray(body.descriptions) ? body.descriptions : [])
    .filter((d): d is string => typeof d === "string")
    .slice(0, 4);
  const locations = (Array.isArray(body.locations) ? body.locations : [])
    .filter((l): l is string => typeof l === "string")
    .slice(0, 10);
  const [min, max] = Array.isArray(body.ageRange) ? body.ageRange : [18, 65];
  const ageMin = Math.min(Math.max(Number(min) || 18, 18), 65);
  const ageMax = Math.max(Math.min(Number(max) || 65, 65), ageMin);
  const keywords: GoogleKeywordSpec[] = (Array.isArray(body.keywords) ? body.keywords : [])
    .map((k) => ({
      text: typeof (k as { text?: unknown })?.text === "string" ? ((k as { text: string }).text.trim().slice(0, 80)) : "",
      matchType: (["exact", "phrase", "broad"] as const).includes(
        (k as { matchType?: unknown })?.matchType as "exact",
      )
        ? ((k as { matchType: "exact" | "phrase" | "broad" }).matchType)
        : ("broad" as const),
    }))
    .filter((k) => k.text)
    .slice(0, 10);

  return {
    ok: true,
    spec: {
      customerId,
      campaignName: name,
      dailyBudget,
      destinationUrl,
      headlines,
      descriptions,
      locations,
      ageRange: [ageMin, ageMax],
      keywords,
      // Safe by default: only an explicit "active" launch enables delivery.
      status: body.launchMode === "active" ? "ENABLED" : "PAUSED",
    },
  };
}

export async function POST(request: NextRequest): Promise<Response> {
  await connection();

  // 1. No real credentials — report it honestly (nothing is simulated).
  if (!isRealOAuth()) {
    return NextResponse.json(
      {
        error:
          "Google is not configured — add GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI to .env.local (see README).",
        code: "not_configured",
      },
      { status: 501 },
    );
  }

  // 2. The stored Google grant is the gate and the allowlist.
  const record = await storedRecord();
  if (!record) {
    return NextResponse.json(
      { error: "Google sign-in required before launching.", code: "disconnected" },
      { status: 401 },
    );
  }

  // 3. Validate the untrusted payload before touching any token.
  let body: LaunchBody;
  try {
    body = (await request.json()) as LaunchBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }
  const parsed = sanitize(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  if (!record.customerIds.includes(parsed.spec.customerId)) {
    return NextResponse.json(
      { error: "That Google Ads account is not in the stored Google grant — reconnect and pick it." },
      { status: 403 },
    );
  }

  // 4. Fresh access token — refreshed in place when expired (lib/google/access).
  const accessToken = await freshAccessToken(record);
  if (!accessToken) {
    return NextResponse.json(
      { error: "Google token expired — sign in again.", code: "token_expired" },
      { status: 401 },
    );
  }

  // 5. Create on the Google Ads API: conversion action first, then the campaign.
  try {
    // Other accessible customers double as login-customer-id candidates for
    // manager-mediated access.
    const loginCandidates = record.customerIds.filter((id) => id !== parsed.spec.customerId);
    const created = await createGoogleLaunch(accessToken, parsed.spec, Date.now(), loginCandidates);
    return NextResponse.json({ ok: true, created });
  } catch (e) {
    const info = e instanceof GoogleApiError ? e.info : null;
    // Surface the Google rejection server-side too (the toast shows it in-app).
    console.error("[api/google/launch]", e instanceof Error ? e.message : e);
    if (info?.tokenDead) {
      deleteToken(record.userId);
      return NextResponse.json({ error: info.message, code: "token_expired" }, { status: 401 });
    }
    let message = e instanceof Error ? e.message : "Google Ads API request failed.";
    // Permission errors: run the dry-run probe so the report names the exact
    // switch to flip (read-only role vs Basic access level).
    if (info?.permissionLost) {
      try {
        const probe = await probeCustomerAccess(
          accessToken,
          parsed.spec.customerId,
          record.customerIds.filter((id) => id !== parsed.spec.customerId),
        );
        message += ` — Diagnosis: ${describeProbe(probe)}`;
      } catch {
        /* keep the original message */
      }
    }
    return NextResponse.json(
      { error: message, code: info?.permissionLost ? "permission_missing" : "error" },
      { status: 502 },
    );
  }
}
