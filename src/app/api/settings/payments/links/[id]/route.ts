// PATCH/DELETE /api/settings/payments/links/:id
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { sanitizeLinkPatch } from "@/lib/payments/shared";
import { deleteLink, updateLink } from "@/lib/payments/store";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };
const nf = () => NextResponse.json({ ok: false, error: "Payment link not found." }, { status: 404 });

async function PATCH_(request: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { id } = await params;
  let body: unknown = {};
  try { body = await request.json(); } catch { /* empty */ }
  const { patch, error } = sanitizeLinkPatch(body, { landingOnly: currentWorkspace() !== null });
  if (error) return NextResponse.json({ ok: false, error }, { status: 400 });
  const link = updateLink(id, patch);
  return link ? NextResponse.json({ ok: true, link }) : nf();
}

async function DELETE_(_r: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { id } = await params;
  return deleteLink(id) ? NextResponse.json({ ok: true }) : nf();
}

export const PATCH = ownerRoute(PATCH_);
export const DELETE = ownerRoute(DELETE_);
