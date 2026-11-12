// GET/POST /api/facebook/datasets — the "Datasets & Pixel" section's data + actions,
// all against the real Marketing API (no mocks):
//   GET               → every dataset (Meta Pixel) visible to the stored grant: owned by
//                       the user's Business portfolios and assigned to the connected ad
//                       accounts, merged and deduped by id.
//   GET ?datasetId=   → one dataset with its pixel code (the "Copy code" snippet).
//   POST {accountId, name} → create a dataset on an ad account (POST /act_<id>/adspixels).
// A listing source that fails is skipped ("unknown") — a transient error must never
// look like "no datasets". Writes run on Meta first; the client refreshes only after.

import { NextRequest, NextResponse } from "next/server";
import { connection } from "next/server";
import {
  createMetaDataset,
  fetchAccountDatasets,
  fetchBusinessDatasets,
  fetchDataset,
  mergeDatasetLists,
  type MetaDatasetSource,
  type MetaDatasetSummary,
} from "@/lib/facebook/ads";
import { FacebookApiError, fetchBusinesses } from "@/lib/facebook/graph";
import { getRecord, toPublic, revealToken, deleteToken } from "@/lib/facebook/store";
import { currentUserId } from "@/lib/facebook/user";
import { isRealOAuth } from "@/lib/facebook/config";
import { isTokenValid } from "@/lib/facebook/logic";

async function authError(): Promise<Response | { token: string; adAccountIds: string[] }> {
  const actorUserId = await currentUserId();
  if (!isRealOAuth()) {
    return NextResponse.json(
      { error: "Facebook is not configured — add FB_APP_ID, FB_APP_SECRET and FB_REDIRECT_URI to .env.local (see README).", code: "not_configured" },
      { status: 501 },
    );
  }
  const record = getRecord(actorUserId);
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
  return { token: revealToken(record!), adAccountIds: pub.adAccountIds };
}

async function graphErrorResponse(e: unknown): Promise<Response> {
  const actorUserId = await currentUserId();
  console.error("[facebook/datasets]", e);
  const info = e instanceof FacebookApiError ? e.info : null;
  if (info?.tokenDead) {
    deleteToken(actorUserId);
    return NextResponse.json({ error: info.message, code: "token_expired" }, { status: 401 });
  }
  return NextResponse.json({ error: info?.message ?? "Unexpected error talking to Facebook." }, { status: 502 });
}

export async function GET(request: NextRequest): Promise<Response> {
  await connection();
  const auth = await authError();
  if ("json" in auth) return auth;

  const token = auth.token;
  try {
    // One dataset with its pixel code (the "Copy code" button).
    const datasetId = request.nextUrl.searchParams.get("datasetId");
    if (datasetId) {
      if (!/^\d+$/.test(datasetId)) {
        return NextResponse.json({ error: "A real dataset id is required." }, { status: 400 });
      }
      return NextResponse.json({ dataset: await fetchDataset(token, datasetId) });
    }

    // Merged listing: Business portfolios + every ad account in the stored grant.
    // Each source is fetched independently — one failing source is skipped, not fatal.
    const entries: { source: MetaDatasetSource; datasets: MetaDatasetSummary[] }[] = [];
    const swallow = (e: unknown) => {
      if (e instanceof FacebookApiError && e.info.tokenDead) throw e;
    };

    const businesses = await fetchBusinesses(token).catch((e) => {
      swallow(e);
      return [];
    });
    for (const b of businesses) {
      try {
        entries.push({
          source: { kind: "business", externalId: b.id, label: b.name },
          datasets: await fetchBusinessDatasets(token, b.id),
        });
      } catch (e) {
        swallow(e);
      }
    }
    for (const externalId of auth.adAccountIds) {
      try {
        entries.push({
          source: { kind: "account", externalId, label: externalId },
          datasets: await fetchAccountDatasets(token, externalId),
        });
      } catch (e) {
        swallow(e);
      }
    }

    return NextResponse.json({ datasets: mergeDatasetLists(entries) });
  } catch (e) {
    return await graphErrorResponse(e);
  }
}

export async function POST(request: NextRequest): Promise<Response> {
  await connection();
  const auth = await authError();
  if ("json" in auth) return auth;

  let body: { accountId?: unknown; name?: unknown };
  try {
    body = (await request.json()) as { accountId?: unknown; name?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const accountId = typeof body.accountId === "string" ? body.accountId : "";
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!/^(act_)?\d+$/.test(accountId)) {
    return NextResponse.json({ error: "A real ad account id is required." }, { status: 400 });
  }
  if (!name) {
    return NextResponse.json({ error: "Dataset name is required." }, { status: 400 });
  }
  const allowed = auth.adAccountIds.map((id) => id.replace(/^act_/, ""));
  if (!allowed.includes(accountId.replace(/^act_/, ""))) {
    return NextResponse.json({ error: "This ad account is not in the stored Facebook grant." }, { status: 403 });
  }

  try {
    // Meta first — the client refreshes the list only after Facebook returns the id.
    const created = await createMetaDataset(auth.token, accountId, name);
    return NextResponse.json({ ok: true, ...created });
  } catch (e) {
    return await graphErrorResponse(e);
  }
}
