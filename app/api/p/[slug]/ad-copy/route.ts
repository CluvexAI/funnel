// POST /api/p/:slug/ad-copy — final stage of the Instant Ad Builder: three ad-copy drafts for the chosen offer.
//   { niche, offer, discount? } → { ok: true, copies: string[3], source: "ai" | "builtin", analysis }
// The business is analysed first (Google listing + website + web, cached) so the copy only promotes what it really offers.
// Behind the owner code-gate session; rate limited per portal because it can hit a paid upstream.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { readJsonBody } from "@/lib/client-portals/api-helpers";
import { failure } from "@/lib/auth/http";
import { guardOwner } from "@/lib/client-portals/guard";
import { generateAdCopies } from "@/lib/client-portals/ad-offers";
import { makeLimiter } from "@/lib/client-portals/rate-limit";
import { adBusinessFrom, analyzeForAds, publicAnalysis } from "@/lib/client-portals/ad-brief";
import { ownerFacts, sanitizeInserts } from "@/lib/client-portals/ad-inserts";

const limit = makeLimiter(12, 5 * 60 * 1000);

interface Body {
  niche?: string;
  offer?: string;
  /** The Ad Portal account's own business (name, city) — the ad is for this business. */
  business?: unknown;
  /** The Paid Ads → Inserts values (business defaults + custom inserts). */
  inserts?: unknown;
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
    return failure({ error: "Too many ads generated. Try again in a few minutes.", code: "throttled", status: 429, retryInMs: gate.retryInMs });
  }

  const parsed = await readJsonBody<Body>(request);
  if (!parsed.ok) return parsed.response;
  const niche = String(parsed.body.niche ?? "").trim().slice(0, 80);
  const offer = String(parsed.body.offer ?? "").trim().slice(0, 200);
  if (!niche || !offer) return failure({ error: "Pick a niche and an offer first.", code: "bad_request", status: 400 });

  const ins = sanitizeInserts(parsed.body.inserts);
  const given = parsed.body.business && typeof parsed.body.business === "object" ? (parsed.body.business as Record<string, unknown>) : {};
  const biz = adBusinessFrom(guard.portal, { ...given, ...(ins.businessName ? { name: ins.businessName } : {}) });
  const profile = await analyzeForAds({ id: guard.portal.id, niche: guard.portal.niche, ...biz }, niche);
  const result = await generateAdCopies(
    { niche, offer, businessName: biz.businessName, discount: parsed.body.discount === true, phone: ins.phone },
    profile,
    ownerFacts(ins),
  );
  return NextResponse.json({ ok: true, copies: result.copies, source: result.source, analysis: publicAnalysis(profile) });
}
