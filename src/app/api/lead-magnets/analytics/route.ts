// GET /api/lead-magnets/analytics: this workspace's own Lead Magnet page traffic (views today, last 7 and 30 days, live now, 14-day trend).
// Signed-in owner only; counts only, nothing about visitors.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { summary } from "@/lib/lead-magnets/analytics";
import { ownerRoute } from "@/lib/workspace-guard";

async function GET_(_request: NextRequest): Promise<Response> {
  await connection();
  const now = Date.now();
  return NextResponse.json({ ok: true, now, pages: summary(now) }, { headers: { "cache-control": "no-store" } });
}

export const GET = ownerRoute(GET_);
