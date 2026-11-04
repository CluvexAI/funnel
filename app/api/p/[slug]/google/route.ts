// GET/POST /api/p/:slug/google — the OWNER's own Google Ads account connection
// (Owner Dashboard → Paid Ads → Ad Accounts). Grants are stored per portal
// ("portal:<portalId>" in lib/google/store.ts) and NEVER touch the agency vault
// grant ("u_admin"). Everything behind the code-gate session: tokens live only on
// the server, encrypted at rest; only names/ids/expiry are ever returned.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { readJsonBody } from "@/lib/client-portals/api-helpers";
import { guardOwner } from "@/lib/client-portals/guard";
import { isRealOAuth } from "@/lib/google/config";
import {
  fetchAccessibleCustomers,
  fetchCustomer,
  GoogleApiError,
  revokeToken,
  type GoogleAdsCustomer,
} from "@/lib/google/oauth";
import {
  deleteToken,
  getRecord,
  revealAccessToken,
  revealRefreshToken,
  saveToken,
  toPublic,
} from "@/lib/google/store";
import { freshAccessToken } from "@/lib/google/access";
import { ownerUserId } from "@/lib/google/owner";

const MAX_CUSTOMERS = 12;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  // Always reflect the live token state — never prerendered (cacheComponents).
  await connection();
  const { slug } = await params;
  const guard = guardOwner(request, slug);
  if (!guard.ok) return guard.response;

  const record = getRecord(ownerUserId(guard.portal.id));

  if (!isRealOAuth()) {
    return NextResponse.json({
      ok: true,
      configured: false,
      status: "disconnected",
      customers: [],
      profile: null,
    });
  }

  if (!record) {
    return NextResponse.json({ ok: true, configured: true, status: "disconnected", customers: [], profile: null });
  }

  const accessToken = await freshAccessToken(record);
  if (!accessToken) {
    // The refresh died (record cleared) — the owner must sign in again.
    return NextResponse.json({ ok: true, configured: true, status: "token_expired", customers: [], profile: null });
  }

  try {
    // Live account discovery, same best-effort pattern as /api/google/accounts.
    const ids = (await fetchAccessibleCustomers(accessToken)).slice(0, MAX_CUSTOMERS);
    const details = await Promise.allSettled(
      ids.map((id) => fetchCustomer(accessToken, id, ids.filter((x) => x !== id))),
    );
    const customers: GoogleAdsCustomer[] = details.map((r, i) =>
      r.status === "fulfilled"
        ? r.value
        : { customerId: ids[i], descriptiveName: "", currencyCode: "", timeZone: "" },
    );
    return NextResponse.json({
      ok: true,
      configured: true,
      status: "connected",
      profile: { id: record.googleUserId, name: record.name, email: record.email, pictureUrl: "" },
      customers,
      record: { ...toPublic(record), userId: undefined },
    });
  } catch (e) {
    const info = e instanceof GoogleApiError ? e.info : null;
    if (info?.tokenDead) {
      deleteToken(ownerUserId(guard.portal.id));
      return NextResponse.json({ ok: true, configured: true, status: "token_expired", customers: [], profile: null });
    }
    console.error("[p/google]", e);
    // Account list is best-effort — the connection itself is still valid.
    return NextResponse.json({
      ok: true,
      configured: true,
      status: "connected",
      profile: { id: record.googleUserId, name: record.name, email: record.email, pictureUrl: "" },
      customers: [],
      record: { ...toPublic(record), userId: undefined },
      warning: info?.message ?? "Could not refresh Google Ads accounts.",
    });
  }
}

interface PostBody {
  action?: string;
  customerIds?: string[];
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
    // Commit the chosen Google Ads customer(s). Must be a subset of what this
    // grant can actually see (re-checked fresh when possible) — a guessed or
    // foreign customer id is never filed.
    const record = getRecord(userId);
    if (!record) {
      return NextResponse.json({ error: "Google sign-in required.", code: "disconnected" }, { status: 401 });
    }
    const requested = Array.isArray(body.body.customerIds) ? body.body.customerIds.filter((s) => typeof s === "string") : [];
    if (requested.length === 0) {
      return NextResponse.json({ error: "Pick at least one Google Ads account." }, { status: 400 });
    }

    let grantedIds: string[] = record.customerIds;
    try {
      const accessToken = await freshAccessToken(record);
      if (!accessToken) {
        return NextResponse.json({ error: "Google token expired — sign in again.", code: "token_expired" }, { status: 401 });
      }
      grantedIds = await fetchAccessibleCustomers(accessToken);
    } catch (e) {
      const info = e instanceof GoogleApiError ? e.info : null;
      if (info?.tokenDead) {
        deleteToken(userId);
        return NextResponse.json({ error: info.message, code: "token_expired" }, { status: 401 });
      }
      // Google API hiccup: fall back to the ids stored at connect time.
    }
    const allowed = new Set(grantedIds);
    const selected = requested.filter((id) => allowed.has(id));
    if (selected.length === 0) {
      return NextResponse.json({ error: "None of the selected accounts belong to your Google sign-in." }, { status: 400 });
    }

    // Re-save keeps the same grant (tokens/re-auth time) and narrows customerIds
    // to the owner's selection — identical to the Facebook owner select flow.
    saveToken({
      userId,
      googleUserId: record.googleUserId,
      email: record.email,
      name: record.name,
      accessToken: revealAccessToken(record),
      refreshToken: record.encryptedRefreshToken ? revealRefreshToken(record) : null,
      expiresAt: record.expiresAt,
      scopes: record.scopes,
      customerIds: selected,
    });
    const fresh = getRecord(userId);
    return NextResponse.json({
      ok: true,
      message: "Google Ads account connected.",
      record: fresh ? { ...toPublic(fresh), userId: undefined } : null,
    });
  }

  if (body.body.action === "disconnect") {
    const record = getRecord(userId);
    let revokedAtProvider = false;
    let warning: string | undefined;
    if (record) {
      try {
        // Revoking the refresh token kills the whole grant; fall back to the access token.
        const token = record.encryptedRefreshToken ? revealRefreshToken(record) : revealAccessToken(record);
        await revokeToken(token);
        revokedAtProvider = true;
      } catch (e) {
        warning =
          e instanceof GoogleApiError && e.info.tokenDead
            ? "Token was already invalid at Google — local copy deleted."
            : "Could not revoke at Google (local copy deleted anyway).";
      }
    }
    deleteToken(userId);
    return NextResponse.json({ ok: true, revokedAtProvider, warning });
  }

  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}
