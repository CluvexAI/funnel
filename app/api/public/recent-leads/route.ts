// GET /api/public/recent-leads?key=<page slug> — masked first names of recent real signups for a landing page.
// Public by design (it powers the "Asha K. just signed up" toasts); returns only masked names and times.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { listRecent } from "@/lib/crm/recent";

export async function GET(request: NextRequest): Promise<Response> {
  await connection();
  const key = (request.nextUrl.searchParams.get("key") ?? "").slice(0, 120);
  return NextResponse.json({ ok: true, leads: key ? listRecent(key) : [] }, { headers: { "Cache-Control": "public, max-age=30, stale-while-revalidate=120" } });
}
