// PUT    /api/digital-products/store/[id] — change a store: name, headline, tagline, logo, accent, template, address, published.
// DELETE /api/digital-products/store/[id] — remove the store and its products (and their files). Past orders are kept.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { failure, readJson } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { deleteDeliverable } from "@/lib/digital-products/files";
import { deleteStore, updateStore } from "@/lib/digital-products/store";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };

async function PUT_(request: NextRequest, ctx: Ctx): Promise<Response> {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const out = updateStore((await ctx.params).id, r.body);
  return out.ok ? NextResponse.json({ ok: true, store: out.store }) : failure({ error: out.error, code: out.status === 404 ? "missing" : "invalid", status: out.status ?? 400 });
}

async function DELETE_(request: NextRequest, ctx: Ctx): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const names = deleteStore((await ctx.params).id);
  if (!names) return failure({ error: "Store not found.", code: "missing", status: 404 });
  await Promise.all(names.map((n) => deleteDeliverable(n)));
  return NextResponse.json({ ok: true });
}

export const PUT = ownerRoute(PUT_);
export const DELETE = ownerRoute(DELETE_);
