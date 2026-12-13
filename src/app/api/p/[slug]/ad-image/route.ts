// POST /api/p/:slug/ad-image — the picture for the Instant Ad Builder's ad preview.
//   { niche, offer } → { ok: true, url, engine: "openai" | "art" }
// Grounded on the same business analysis as the copy (never shows what the business doesn't offer).
// Kie AI when KIE_API_KEY is set (then ElevenLabs, Gemini, gpt-image-1), designed in-app art otherwise. Behind the owner session; rate limited.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { readJsonBody } from "@/lib/client-portals/api-helpers";
import { failure } from "@/lib/auth/http";
import { guardOwner } from "@/lib/client-portals/guard";
import { generateStoreImage } from "@/lib/client-portals/ai-content";
import { adBusinessFrom, analyzeForAds, imageScene } from "@/lib/client-portals/ad-brief";
import { sanitizeInserts } from "@/lib/client-portals/ad-inserts";
import { makeLimiter } from "@/lib/client-portals/rate-limit";

const limit = makeLimiter(8, 5 * 60 * 1000);

interface Body {
  niche?: string;
  offer?: string;
  /** The Ad Portal account's own business (name, city) — the ad is for this business. */
  business?: unknown;
  inserts?: unknown;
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
    return failure({ error: "Too many images requested. Try again in a few minutes.", code: "throttled", status: 429, retryInMs: gate.retryInMs });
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
  const result = await generateStoreImage({
    kind: "cover",
    name: offer,
    businessName: biz.businessName,
    niche,
    scene: imageScene(profile, offer, niche),
  });
  return NextResponse.json({ ok: true, url: result.url, engine: result.engine });
}
