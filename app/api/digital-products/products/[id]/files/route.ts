// POST   /api/digital-products/products/[id]/files — upload one deliverable (multipart field "file").
// DELETE /api/digital-products/products/[id]/files?fileId=… — remove one.
// The bytes are checked (type by extension and leading bytes, size) and stored under a private name.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { failure } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { deleteDeliverable, saveDeliverable } from "@/lib/digital-products/files";
import { MAX_FILES_PER_PRODUCT, MAX_DELIVERABLE_BYTES } from "@/lib/digital-products/shared";
import { addFile, getProduct, removeFile } from "@/lib/digital-products/store";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };

async function POST_(request: NextRequest, ctx: Ctx): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const id = (await ctx.params).id;
  const product = getProduct(id);
  if (!product) return failure({ error: "Product not found.", code: "missing", status: 404 });
  if (product.files.length >= MAX_FILES_PER_PRODUCT) return failure({ error: `A product can have up to ${MAX_FILES_PER_PRODUCT} files.`, code: "invalid", status: 400 });
  let form: FormData;
  try { form = await request.formData(); } catch { return failure({ error: "Invalid upload.", code: "invalid", status: 400 }); }
  const raw = form.get("file");
  if (!raw || typeof raw === "string" || typeof raw.arrayBuffer !== "function") return failure({ error: "No file provided.", code: "invalid", status: 400 });
  const file = raw as File;
  if (file.size > MAX_DELIVERABLE_BYTES) return failure({ error: `File too large. The maximum is ${MAX_DELIVERABLE_BYTES / 1024 / 1024} MB.`, code: "invalid", status: 413 });
  const saved = await saveDeliverable(file.name ?? "", new Uint8Array(await file.arrayBuffer()));
  if (!saved.ok) return failure({ error: saved.error, code: "invalid", status: saved.status });
  const added = addFile(id, saved.file, MAX_FILES_PER_PRODUCT);
  if (!added.ok) { await deleteDeliverable(saved.file.storedName); return failure({ error: added.error, code: "invalid", status: 400 }); }
  const { storedName: _s, ...visible } = { ...added.file, storedName: "" };
  void _s;
  return NextResponse.json({ ok: true, file: visible });
}

async function DELETE_(request: NextRequest, ctx: Ctx): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const fileId = request.nextUrl.searchParams.get("fileId") ?? "";
  const stored = removeFile((await ctx.params).id, fileId);
  if (!stored) return failure({ error: "File not found.", code: "missing", status: 404 });
  await deleteDeliverable(stored);
  return NextResponse.json({ ok: true });
}

export const POST = ownerRoute(POST_);
export const DELETE = ownerRoute(DELETE_);
