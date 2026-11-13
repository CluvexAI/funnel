// POST /api/ai-ads/create-ad — the Claude AI Employee builds the whole ad (copies, headlines, descriptions, CTA, image brief)
// from the Instant Ad Builder choices. Business name / city / website / phone / testimonial links come from the signed-in
// user's saved Ad Portal account (Inserts), never from the request.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { clientIp, failure, readJson } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { accountOf, publicAccount } from "@/lib/ai-ads/accounts";
import { parseCreateAdInput } from "@/lib/ai-ads/create-ad";
import { createAd } from "@/lib/ai-ads/create-ad-server";
import { ownerRoute } from "@/lib/workspace-guard";

// Each call spends model tokens: cap how fast one person can fire them.
const recent = new Map<string, number[]>();
const MAX_PER_MINUTE = 6;

async function POST_(request: NextRequest): Promise<Response> {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });

  const now = Date.now();
  const userId = g.user?.id ?? "local";
  const key = `${clientIp(request)}:${userId}`;
  const list = (recent.get(key) ?? []).filter((t) => now - t < 60_000);
  list.push(now);
  recent.set(key, list);
  if (list.length > MAX_PER_MINUTE) return failure({ error: "Too many requests. Wait a minute and try again.", code: "throttled", status: 429 });

  const input = parseCreateAdInput(r.body);
  if (!input) return failure({ error: "Choose a niche first.", code: "invalid", status: 400 });
  if (!input.platforms.meta && !input.platforms.google) return failure({ error: "Choose at least one platform.", code: "invalid", status: 400 });

  const mine = await accountOf(userId);
  if (mine) {
    const ins = publicAccount(mine).inserts;
    input.business = {
      name: ins.businessName || undefined,
      city: mine.business.city || undefined,
      website: ins.website || undefined,
      phone: ins.phone || undefined,
      ownerName: ins.ownerName || undefined,
      testimonialLinks: ins.testimonialLinks.slice(0, 5),
    };
  }
  return NextResponse.json({ ok: true, ...(await createAd(input)) });
}

export const POST = ownerRoute(POST_);
