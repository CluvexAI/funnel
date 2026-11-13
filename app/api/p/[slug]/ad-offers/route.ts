// POST /api/p/:slug/ad-offers — "Generate" in the Instant Ad Builder: five ad-offer suggestions for a niche.
//   { niche, prompt?, discount? } → { ok: true, offers: string[], source: "ai" | "builtin" }
// Behind the owner code-gate session; rate limited per portal because it can hit a paid upstream.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { readJsonBody } from "@/lib/client-portals/api-helpers";
import { failure } from "@/lib/auth/http";
import { guardOwner } from "@/lib/client-portals/guard";
import { generateAdOffers } from "@/lib/client-portals/ad-offers";
import { makeLimiter } from "@/lib/client-portals/rate-limit";

const limit = makeLimiter(12, 5 * 60 * 1000);

interface Body {
  niche?: string;
  prompt?: string;
  discount?: boolean;
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const guard = guardOwner(request, slug);
  if (!guard.ok) return guard.response;

  const gate = limit(guard.portal.id);
  if (!gate.ok) {
    return failure({ error: "Too many suggestions requested. Try again in a few minutes.", code: "throttled", status: 429, retryInMs: gate.retryInMs });
  }

  const parsed = await readJsonBody<Body>(request);
  if (!parsed.ok) return parsed.response;
  const niche = String(parsed.body.niche ?? "").trim().slice(0, 80);
  if (!niche) return failure({ error: "Pick a niche first.", code: "bad_request", status: 400 });
  const prompt = String(parsed.body.prompt ?? "").trim().slice(0, 500);

  const result = await generateAdOffers({
    niche,
    businessName: guard.portal.businessName,
    prompt: prompt || `Give me the top 5 high converting ad offers for the ${niche} business niche.`,
    discount: parsed.body.discount === true,
  });
  return NextResponse.json({ ok: true, offers: result.offers, source: result.source });
}
