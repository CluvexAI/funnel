// GET/PATCH/DELETE /api/courses/:id — one academy (owner).
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { ownerAcademy, sanitizeAcademyPatch } from "@/lib/courses/shared";
import { deleteAcademy, getAcademy, listCourses, updateAcademy } from "@/lib/courses/store";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };
const nf = () => NextResponse.json({ ok: false, error: "Academy not found." }, { status: 404 });

async function GET_(_r: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { id } = await params;
  const a = getAcademy(id);
  if (!a) return nf();
  return NextResponse.json({ ok: true, academy: ownerAcademy(a), courses: listCourses(id) });
}

async function PATCH_(request: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { id } = await params;
  let body: unknown = {};
  try { body = await request.json(); } catch { /* empty */ }
  const a = updateAcademy(id, sanitizeAcademyPatch(body));
  return a ? NextResponse.json({ ok: true, academy: ownerAcademy(a) }) : nf();
}

async function DELETE_(_r: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { id } = await params;
  return deleteAcademy(id) ? NextResponse.json({ ok: true }) : nf();
}

export const GET = ownerRoute(GET_);
export const PATCH = ownerRoute(PATCH_);
export const DELETE = ownerRoute(DELETE_);
