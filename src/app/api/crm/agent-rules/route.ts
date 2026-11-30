// GET /api/crm/agent-rules — the AI Sales Agent's rules from the Agent Configuration Center (today's defaults until a version is
// published): banned terms, the platform send window, the tier for sending, the kill switch, and the defaults a new pipeline starts
// with. Plain values only: no prompts, notes or secrets. The Policy Gate in the browser applies them on top of its own checks.

import { connection } from "next/server";
import { NextResponse } from "next/server";
import { liveSalesRules } from "@/lib/agents/sales-live";
import { ownerRoute } from "@/lib/workspace-guard";

async function GET_(): Promise<Response> {
  await connection();
  return NextResponse.json({ ok: true, rules: liveSalesRules() }, { headers: { "Cache-Control": "no-store" } });
}

export const GET = ownerRoute(GET_);
