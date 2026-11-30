// GET /api/outreach/export?list=<id> — the prospects as a CSV (spreadsheet formulas neutralised).
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { exportCsv } from "@/lib/outreach/linkedin";
import { exportList } from "@/lib/outreach/service";
import { ownerRoute } from "@/lib/workspace-guard";

export const GET = ownerRoute(async (request: NextRequest) => {
  await connection();
  const q = request.nextUrl.searchParams;
  if (q.get("source") === "linkedin") {
    let filters: unknown = {};
    try { filters = JSON.parse(q.get("filters") ?? "{}"); } catch { /* bad filters: export everything of that kind */ }
    const csv = await exportCsv(q.get("kind"), filters);
    return new Response(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="linkedin-database.csv"', "cache-control": "no-store" } });
  }
  const csv = exportList(q.get("list") || undefined);
  return new Response(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="prospects.csv"', "cache-control": "no-store" } });
});
