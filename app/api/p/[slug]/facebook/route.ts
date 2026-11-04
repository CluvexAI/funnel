// GET/POST /api/p/:slug/facebook — the OWNER's own Facebook ad-account connection
// (Owner Dashboard → Paid Ads → Ad Accounts). Grants are stored per portal
// ("portal:<portalId>" in lib/facebook/store.ts) and NEVER touch the agency vault
// grant ("u_admin"). Everything behind the code-gate session: tokens live only on
// the server, encrypted at rest; only names/ids/expiry are ever returned.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { readJsonBody } from "@/lib/client-portals/api-helpers";
import { guardOwner } from "@/lib/client-portals/guard";
import { getConfig, isRealOAuth } from "@/lib/facebook/config";
import { FacebookApiError, fetchAdAccounts, fetchProfile, revokePermissions } from "@/lib/facebook/graph";
import { deleteToken, getRecord, revealToken, saveToken, toPublic } from "@/lib/facebook/store";
import { ownerUserId } from "@/lib/facebook/owner";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  // Always reflect the live token state — never prerendered (cacheComponents).
  await connection();
  const { slug } = await params;
  const guard = guardOwner(request, slug);
  if (!guard.ok) return guard.response;

  const cfg = getConfig();
  const record = getRecord(ownerUserId(guard.portal.id));

  if (!isRealOAuth()) {
    return NextResponse.json({
      ok: true,
      configured: false,
      status: "disconnected",
      adAccounts: [],
      profile: null,
    });
  }

  if (!record) {
    return NextResponse.json({ ok: true, configured: true, status: "disconnected", adAccounts: [], profile: null });
  }

  const tokenValid = record.expiresAt > Date.now();
  if (!tokenValid) {
    // Marketing API 190/102 usually beats us here (routes clear it), but a stale
    // record means the connection is unusable — report it and let the client
    // relaunch the popup for a fresh sign-in.
    return NextResponse.json({ ok: true, configured: true, status: "token_expired", adAccounts: [], profile: null });
  }

  try {
    const token = revealToken(record);
    const [profile, adAccounts] = await Promise.all([fetchProfile(token), fetchAdAccounts(token)]);
    return NextResponse.json({
      ok: true,
      configured: true,
      status: "connected",
      profile,
      adAccounts,
      record: { ...toPublic(record), userId: undefined },
    });
  } catch (e) {
    const info = e instanceof FacebookApiError ? e.info : null;
    if (info?.tokenDead) {
      deleteToken(ownerUserId(guard.portal.id));
      return NextResponse.json({ ok: true, configured: true, status: "token_expired", adAccounts: [], profile: null });
    }
    console.error("[p/facebook]", e);
    // Account list is best-effort — the connection itself is still valid.
    return NextResponse.json({
      ok: true,
      configured: true,
      status: "connected",
      profile: null,
      adAccounts: [],
      warning: info?.message ?? "Could not refresh ad accounts from Facebook.",
    });
  }
}

interface PostBody {
  action?: string;
  adAccountIds?: string[];
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const guard = guardOwner(request, slug);
  if (!guard.ok) return guard.response;

  const body = await readJsonBody<PostBody>(request);
  if (!body.ok) return body.response;
  const userId = ownerUserId(guard.portal.id);

  if (body.body.action === "select") {
    // Commit the chosen ad account(s). Must be a subset of what this grant can
    // actually see (re-checked against the grant's own listing, fresh from Graph
    // when possible) — a guessed/foreign act_ id is never filed.
    const record = getRecord(userId);
    if (!record) {
      return NextResponse.json({ error: "Facebook sign-in required.", code: "disconnected" }, { status: 401 });
    }
    const requested = Array.isArray(body.body.adAccountIds) ? body.body.adAccountIds.filter((s) => typeof s === "string") : [];
    if (requested.length === 0) {
      return NextResponse.json({ error: "Pick at least one ad account." }, { status: 400 });
    }

    let grantedIds = record.adAccountIds;
    try {
      grantedIds = (await fetchAdAccounts(revealToken(record))).map((a) => a.id);
    } catch (e) {
      const info = e instanceof FacebookApiError ? e.info : null;
      if (info?.tokenDead) {
        deleteToken(userId);
        return NextResponse.json({ error: info.message, code: "token_expired" }, { status: 401 });
      }
      // Graph hiccup: fall back to the ids stored at connect time.
    }
    const allowed = new Set(grantedIds);
    const selected = requested.filter((id) => allowed.has(id));
    if (selected.length === 0) {
      return NextResponse.json({ error: "None of the selected accounts belong to your Facebook sign-in." }, { status: 400 });
    }

    saveToken({
      userId,
      fbUserId: record.fbUserId,
      accessToken: revealToken(record),
      expiresAt: record.expiresAt,
      scopes: record.scopes,
      adAccountIds: selected,
    });
    return NextResponse.json({
      ok: true,
      message: "Facebook ad account connected.",
      record: { ...toPublic(getRecord(userId)!), userId: undefined },
    });
  }

  if (body.body.action === "disconnect") {
    const record = getRecord(userId);
    let revokedAtProvider = false;
    let warning: string | undefined;
    if (record) {
      try {
        await revokePermissions(revealToken(record));
        revokedAtProvider = true;
      } catch (e) {
        warning =
          e instanceof FacebookApiError && e.info.tokenDead
            ? "Token was already invalid at Facebook — local copy deleted."
            : "Could not revoke at Facebook (local copy deleted anyway).";
      }
    }
    deleteToken(userId);
    return NextResponse.json({ ok: true, revokedAtProvider, warning });
  }

  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}
