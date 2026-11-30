// POST /api/private-files/<id>/link — issue a download link valid for about a minute, usable once, by you only.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { failure, readJson } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { canAccessFile } from "@/lib/files/access";
import { audit, createFileLink, getRecord, LINK_DEFAULT_SECONDS } from "@/lib/files/private-store";

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const { id } = await ctx.params;
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const record = getRecord(id);
  if (!record || !canAccessFile(g.user, record)) {
    audit({ fileId: id, action: "denied", actor: g.user?.id ?? "legacy", detail: "link request" });
    return failure({ error: "File not found.", code: "missing", status: 404 });
  }
  const seconds = typeof r.body.seconds === "number" ? r.body.seconds : LINK_DEFAULT_SECONDS;
  const { token, expiresAt } = createFileLink(id, g.user?.id ?? null, seconds);
  audit({ fileId: id, action: "link", actor: g.user?.id ?? "legacy" });
  return NextResponse.json({ ok: true, url: `/api/private-files/${id}?t=${encodeURIComponent(token)}`, expiresAt }, { headers: { "Cache-Control": "no-store" } });
}
