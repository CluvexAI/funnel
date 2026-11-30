// POST /api/ai-ads/promote — the Claude AI Employee for the Instant Ad Builder's "What Will This Ad Promote?" step.
//   {action:"suggest", niche, discount, prompt, round}  -> {suggestions: string[5], engine: "claude"|"builtin"}
//   {action:"improve", niche, discount, offer}           -> {offer, engine}
// Business name / city / website come from the signed-in user's saved Ad Portal account (Inserts), never from the request.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { clientIp, failure, readJson, str } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { accountOf, publicAccount } from "@/lib/ai-ads/accounts";
import type { PromoteContext } from "@/lib/ai-ads/promote";
import { improveOffer, suggestOffers } from "@/lib/ai-ads/promote-server";
import { ownerRoute } from "@/lib/workspace-guard";

// Each call may spend model tokens, so cap how fast one person can fire them.
const recent = new Map<string, number[]>();
const MAX_PER_MINUTE = 12;

function throttled(key: string, now: number): boolean {
  const list = (recent.get(key) ?? []).filter((t) => now - t < 60_000);
  list.push(now);
  recent.set(key, list);
  return list.length > MAX_PER_MINUTE;
}

async function POST_(request: NextRequest): Promise<Response> {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });

  const now = Date.now();
  const userId = g.user?.id ?? "local";
  if (throttled(`${clientIp(request)}:${userId}`, now)) {
    return failure({ error: "Too many requests. Wait a minute and try again.", code: "throttled", status: 429 });
  }

  const niche = str(r.body.niche).trim().slice(0, 120);
  if (!niche) return failure({ error: "Choose a niche first.", code: "invalid", status: 400 });
  const mine = await accountOf(userId);
  const ins = mine ? publicAccount(mine).inserts : null;
  const ctx: PromoteContext = {
    niche,
    discount: str(r.body.discount).trim().slice(0, 60),
    businessName: ins?.businessName || undefined,
    city: mine?.business.city || undefined,
    website: ins?.website || undefined,
  };

  if (r.body.action === "suggest") {
    const round = Math.min(50, Math.max(0, Math.floor(Number(r.body.round) || 0)));
    return NextResponse.json({ ok: true, ...(await suggestOffers(ctx, str(r.body.prompt), round)) });
  }
  if (r.body.action === "improve") {
    const offer = str(r.body.offer).trim();
    if (!offer) return failure({ error: "Write your offer first.", code: "invalid", status: 400 });
    return NextResponse.json({ ok: true, ...(await improveOffer(ctx, offer)) });
  }
  return failure({ error: "Unknown action.", code: "bad_request", status: 400 });
}

export const POST = ownerRoute(POST_);
