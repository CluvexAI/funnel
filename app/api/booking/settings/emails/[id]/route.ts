// PATCH /api/booking/settings/emails/:id — edit a notification email; POST restores the default text.
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { sanitizeEmailPatch } from "@/lib/booking/shared";
import { resetEmailTemplate, updateEmailTemplate } from "@/lib/booking/store";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };
const EDITOR = "Tanmoy";
const nf = () => NextResponse.json({ ok: false, error: "Email not found." }, { status: 404 });

async function PATCH_(request: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { id } = await params;
  let body: unknown = {};
  try { body = await request.json(); } catch { /* empty */ }
  const { patch, error } = sanitizeEmailPatch(body);
  if (error) return NextResponse.json({ ok: false, error }, { status: 400 });
  const t = updateEmailTemplate(id, patch, EDITOR);
  return t ? NextResponse.json({ ok: true, email: t }) : nf();
}

async function POST_(_r: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { id } = await params;
  const t = resetEmailTemplate(id, EDITOR);
  return t ? NextResponse.json({ ok: true, email: t }) : nf();
}

export const PATCH = ownerRoute(PATCH_);
export const POST = ownerRoute(POST_);
