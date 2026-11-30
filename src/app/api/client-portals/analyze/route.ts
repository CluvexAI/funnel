// POST /api/client-portals/analyze — starts the 360° business analysis the wizard shows BEFORE launching a portal
// and returns { jobId } at once; poll GET /api/client-portals/analyze/:jobId for the step-by-step results.
// Signed-in admin or reseller, rate limited (every analysis spends Google / AI quota).

import { NextResponse, after, connection } from "next/server";
import type { NextRequest } from "next/server";
import { failure } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { jsonError, readJsonBody } from "@/lib/client-portals/api-helpers";
import { runAnalysis, startAnalysis } from "@/lib/client-portals/analysis-job";
import { currentAgencyId } from "@/lib/client-portals/user";

const recent: number[] = [];
const MAX_PER_MINUTE = 20;

interface Body {
  businessName?: string;
  city?: string;
  niche?: string;
  category?: string;
  idempotencyKey?: string;
}

export async function POST(request: NextRequest): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const now = Date.now();
  while (recent.length && now - recent[0] > 60_000) recent.shift();
  if (recent.length >= MAX_PER_MINUTE) return jsonError("Too many analyses. Wait a minute.", "rate_limited", 429);
  recent.push(now);

  const body = await readJsonBody<Body>(request);
  if (!body.ok) return body.response;
  const b = body.body;
  const businessName = String(b.businessName ?? "").trim().slice(0, 160);
  if (!businessName) return jsonError("Business name is required.", "bad_request", 400);

  const input = {
    businessName,
    city: String(b.city ?? "").trim().slice(0, 80),
    niche: String(b.niche ?? "").trim().slice(0, 80),
    category: typeof b.category === "string" && b.category ? b.category : undefined,
    idempotencyKey: String(b.idempotencyKey ?? ""),
    agencyId: await currentAgencyId(),
  };
  const job = startAnalysis(input);
  after(() => runAnalysis(job.id, input));
  return NextResponse.json({ ok: true, jobId: job.id }, { status: 202 });
}
