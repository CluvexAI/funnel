// GET /api/google/diagnose — per-customer access probes (read + validateOnly
// write, nothing is ever created) that tell a read-only-role apart from a Basic
// access level. Both surface as "The caller does not have permission" — this
// names the exact switch to flip.

import { NextResponse } from "next/server";
import { connection } from "next/server";
import { isRealOAuth } from "@/lib/google/config";
import { GoogleApiError } from "@/lib/google/oauth";
import { freshAccessToken, storedRecord } from "@/lib/google/access";
import { describeProbe, probeCustomerAccess, type CustomerAccessProbe } from "@/lib/google/diagnose";

export async function GET(): Promise<Response> {
  await connection();

  if (!isRealOAuth()) {
    return NextResponse.json(
      { error: "Google is not configured — add GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET to .env.local.", code: "not_configured" },
      { status: 501 },
    );
  }
  const record = await storedRecord();
  if (!record) {
    return NextResponse.json({ error: "Google sign-in required.", code: "disconnected" }, { status: 401 });
  }
  const accessToken = await freshAccessToken(record);
  if (!accessToken) {
    return NextResponse.json({ error: "Google token expired — sign in again.", code: "token_expired" }, { status: 401 });
  }

  try {
    const probes: (CustomerAccessProbe & { verdict: string })[] = [];
    for (const customerId of record.customerIds) {
      const probe = await probeCustomerAccess(
        accessToken,
        customerId,
        record.customerIds.filter((id) => id !== customerId),
      );
      probes.push({ ...probe, verdict: describeProbe(probe) });
    }
    return NextResponse.json({ ok: true, email: record.email, probes });
  } catch (e) {
    const info = e instanceof GoogleApiError ? e.info : null;
    console.error("[api/google/diagnose]", e instanceof Error ? e.message : e);
    return NextResponse.json(
      {
        error: e instanceof Error ? e.message : "Diagnosis failed.",
        code: info?.tokenDead ? "token_expired" : "error",
      },
      { status: info?.tokenDead ? 401 : 502 },
    );
  }
}
