// GET /api/ai-ads/agent-rules — the rules the Ads agents run on, from their published versions in the Agent Configuration Center
// (today's defaults until a version is published): the Sales / ROAS employee's judging rules, the ad image's look, and the niche rules
// behind the Instant Ad Builder's default offer and draft. Plain numbers, colours and short texts only: no prompts, notes or secrets.

import { connection } from "next/server";
import { NextResponse } from "next/server";
import { liveAdRules } from "@/lib/agents/rules-live";
import { ownerRoute } from "@/lib/workspace-guard";

async function GET_(): Promise<Response> {
  await connection();
  return NextResponse.json({ ok: true, rules: liveAdRules() }, { headers: { "Cache-Control": "no-store" } });
}

export const GET = ownerRoute(GET_);
