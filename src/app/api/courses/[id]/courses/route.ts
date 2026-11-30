// POST /api/courses/:id/courses — create a draft course in the academy.
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { createCourse } from "@/lib/courses/store";
import { ownerRoute } from "@/lib/workspace-guard";

async function POST_(_r: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  await connection();
  const { id } = await params;
  const c = createCourse(id);
  return c ? NextResponse.json({ ok: true, course: c }, { status: 201 }) : NextResponse.json({ ok: false, error: "Academy not found." }, { status: 404 });
}

export const POST = ownerRoute(POST_);
