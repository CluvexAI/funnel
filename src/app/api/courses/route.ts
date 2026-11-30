// GET /api/courses — academies. POST — create an academy { name }.
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { ownerAcademy } from "@/lib/courses/shared";
import { createAcademy, listAcademies } from "@/lib/courses/store";
import { ownerRoute } from "@/lib/workspace-guard";

async function GET_(): Promise<Response> {
  await connection();
  return NextResponse.json({ ok: true, academies: listAcademies().map(({ courseCount, enrollmentCount, ...a }) => ({ ...ownerAcademy(a), courseCount, enrollmentCount })) });
}

async function POST_(request: NextRequest): Promise<Response> {
  await connection();
  let body: { name?: unknown } = {};
  try { body = await request.json(); } catch { /* empty */ }
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 80) : "";
  if (!name) return NextResponse.json({ ok: false, error: "Give your academy a name." }, { status: 400 });
  return NextResponse.json({ ok: true, academy: ownerAcademy(createAcademy(name)) }, { status: 201 });
}

export const GET = ownerRoute(GET_);
export const POST = ownerRoute(POST_);
