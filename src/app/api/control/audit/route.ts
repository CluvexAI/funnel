import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done } from "@/lib/auth/http";
import { auditToCsv, listAudit } from "@/lib/admin/audit";
import { adminRoute } from "@/lib/admin/route";

// GET ?q=&action=&target=&limit=  ; add &format=csv to download.
export const GET = adminRoute(async (request: NextRequest) => {
  await connection();
  const p = request.nextUrl.searchParams;
  const limit = Math.min(5000, Math.max(1, Number(p.get("limit")) || 200));
  const entries = listAudit({ q: p.get("q") ?? undefined, action: p.get("action") ?? undefined, target: p.get("target") ?? undefined, limit });
  if (p.get("format") === "csv") {
    return new Response(auditToCsv(entries), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": "attachment; filename=\"admin-audit.csv\"", "cache-control": "no-store" } });
  }
  return done({ entries });
});
