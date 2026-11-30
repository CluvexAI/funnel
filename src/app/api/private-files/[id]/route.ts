// GET /api/private-files/<id>?t=<token> — decrypts and returns the file. Needs BOTH a signed-in session that may see this
// file AND a valid short-lived, single-use link issued to that same user. DELETE removes it (admin).

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { failure } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { canAccessFile } from "@/lib/files/access";
import { audit, checkFileLink, deletePrivateFile, extensionFor, getRecord, readPrivateFile } from "@/lib/files/private-store";

export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  await connection();
  const { id } = await ctx.params;
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const actor = g.user?.id ?? "legacy";

  const record = getRecord(id);
  if (!record || !canAccessFile(g.user, record)) {
    audit({ fileId: id, action: "denied", actor, detail: "no such file or not allowed" });
    return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  const link = checkFileLink(request.nextUrl.searchParams.get("t"), id, g.user?.id ?? null);
  if (!link.ok) {
    audit({ fileId: id, action: "denied", actor, detail: `link ${link.reason}` });
    return new Response(link.reason === "expired" || link.reason === "used" ? "This link has expired. Request a new one." : "Invalid link.", { status: 403, headers: { "Cache-Control": "no-store" } });
  }

  let read;
  try { read = await readPrivateFile(id); } catch {
    audit({ fileId: id, action: "denied", actor, detail: "decrypt failed" });
    return new Response("This file can't be read.", { status: 500, headers: { "Cache-Control": "no-store" } });
  }
  if (!read) return new Response("Not found", { status: 404 });
  audit({ fileId: id, action: "download", actor });

  const name = `${record.kind}-${record.id.slice(3, 9)}.${extensionFor(record.mime)}`;
  return new Response(new Uint8Array(read.bytes), {
    status: 200,
    headers: {
      "Content-Type": record.mime,
      "Content-Length": String(read.bytes.length),
      // Opened in the browser (images / PDFs) but locked down: no scripts, no framing, no caching, no referrer.
      "Content-Disposition": `inline; filename="${name}"`,
      "Content-Security-Policy": "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "private, no-store, max-age=0",
    },
  });
}

export async function DELETE(request: NextRequest, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  await connection();
  const { id } = await ctx.params;
  const g = guard(request, ["admin"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const ok = await deletePrivateFile(id, g.user?.id ?? "legacy");
  return ok ? Response.json({ ok: true }) : failure({ error: "File not found.", code: "missing", status: 404 });
}
