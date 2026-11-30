// GET /api/google/accounts — the Google Ads accounts behind the stored grant,
// with live details (ListAccessibleCustomers + customer search). This is the
// cross-browser source of truth: the console store is local to each browser,
// so clients reconcile their local account rows against this list on load.

import { NextResponse } from "next/server";
import { connection } from "next/server";
import { isRealOAuth } from "@/lib/google/config";
import {
  fetchAccessibleCustomers,
  fetchCustomer,
  GoogleApiError,
  type GoogleAdsCustomer,
} from "@/lib/google/oauth";
import { freshAccessToken, storedRecord } from "@/lib/google/access";

const MAX_CUSTOMERS = 12;

export async function GET(): Promise<Response> {
  await connection();

  if (!isRealOAuth()) {
    return NextResponse.json(
      {
        error:
          "Google is not configured — add GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI to .env.local (see README).",
        code: "not_configured",
        customers: [],
      },
      { status: 501 },
    );
  }

  const record = await storedRecord();
  if (!record) {
    return NextResponse.json(
      { error: "Google sign-in required.", code: "disconnected", customers: [] },
      { status: 401 },
    );
  }

  const accessToken = await freshAccessToken(record);
  if (!accessToken) {
    return NextResponse.json(
      { error: "Google token expired — sign in again.", code: "token_expired", customers: [] },
      { status: 401 },
    );
  }

  try {
    const ids = (await fetchAccessibleCustomers(accessToken)).slice(0, MAX_CUSTOMERS);
    const details = await Promise.allSettled(
      ids.map((id) => fetchCustomer(accessToken, id, ids.filter((x) => x !== id))),
    );
    const customers: GoogleAdsCustomer[] = details.map((r, i) =>
      r.status === "fulfilled"
        ? r.value
        : { customerId: ids[i], descriptiveName: "", currencyCode: "", timeZone: "" },
    );
    return NextResponse.json({ ok: true, customers });
  } catch (e) {
    const info = e instanceof GoogleApiError ? e.info : null;
    console.error("[api/google/accounts]", e instanceof Error ? e.message : e);
    return NextResponse.json(
      {
        error: e instanceof Error ? e.message : "Could not list the Google Ads accounts.",
        code: info?.tokenDead ? "token_expired" : "error",
        customers: [],
      },
      { status: info?.tokenDead ? 401 : 502 },
    );
  }
}
