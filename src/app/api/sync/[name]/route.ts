// GET /api/sync/<name>[?rev=N]  -> {rev, value}  (or {unchanged:true})
// PUT /api/sync/<name> {value, baseRev} -> {rev}, or 409 {rev, value} when the caller's copy is stale.
// Admins may use every document. Resellers may use only their own workspace documents (lead magnets, funnels, builder
// pages) and per-user preferences. The user and workspace always come from the signed-in account, never from the request.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { failure, readJson } from "@/lib/auth/http";
import { workspaceGuard } from "@/lib/workspace-guard";
import { isSyncName, readSync, SYNC_DOCS, writeSync } from "@/lib/sync/store";
import type { UserKind } from "@/lib/auth/store";

const kindsFor = (name: string): UserKind[] => (SYNC_DOCS[name].perWorkspace || SYNC_DOCS[name].perUser ? ["admin", "reseller"] : ["admin"]);

const noStore = { "Cache-Control": "no-store" };

export async function GET(request: NextRequest, ctx: { params: Promise<{ name: string }> }): Promise<Response> {
  await connection();
  const { name } = await ctx.params;
  if (!isSyncName(name)) return failure({ error: "Unknown document.", code: "unknown", status: 404 });
  const g = workspaceGuard(request, kindsFor(name));
  if (!g.ok) return g.response;
  const env = readSync(name, SYNC_DOCS[name].perUser ? g.user?.id ?? null : null, g.ws);
  const known = request.nextUrl.searchParams.get("rev");
  if (known !== null && Number(known) === env.rev) return NextResponse.json({ ok: true, unchanged: true, rev: env.rev }, { headers: noStore });
  return NextResponse.json({ ok: true, rev: env.rev, value: env.value }, { headers: noStore });
}

export async function PUT(request: NextRequest, ctx: { params: Promise<{ name: string }> }): Promise<Response> {
  await connection();
  const { name } = await ctx.params;
  if (!isSyncName(name)) return failure({ error: "Unknown document.", code: "unknown", status: 404 });
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const g = workspaceGuard(request, kindsFor(name));
  if (!g.ok) return g.response;
  const out = writeSync(name, r.body.value, typeof r.body.baseRev === "number" ? r.body.baseRev : null, SYNC_DOCS[name].perUser ? g.user?.id ?? null : null, Date.now(), g.ws);
  if (out.ok) return NextResponse.json({ ok: true, rev: out.rev }, { headers: noStore });
  if (out.reason === "conflict") return NextResponse.json({ ok: false, code: "conflict", rev: out.rev, value: out.value }, { status: 409, headers: noStore });
  return failure({ error: out.error, code: out.reason, status: 400 });
}
