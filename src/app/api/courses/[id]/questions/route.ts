// GET /api/courses/:id/questions — student Q&A inbox. PATCH { questionId, answer } — reply.
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { answerQuestion, getAcademy, listQuestions } from "@/lib/courses/store";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };

async function GET_(_r: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { id } = await params;
  if (!getAcademy(id)) return NextResponse.json({ ok: false, error: "Academy not found." }, { status: 404 });
  return NextResponse.json({ ok: true, questions: listQuestions(id) });
}

async function PATCH_(request: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { id } = await params;
  let body: { questionId?: unknown; answer?: unknown } = {};
  try { body = await request.json(); } catch { /* empty */ }
  if (typeof body.questionId !== "string" || typeof body.answer !== "string") return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
  const q = answerQuestion(id, body.questionId, body.answer.trim().slice(0, 3000));
  return q ? NextResponse.json({ ok: true, question: q }) : NextResponse.json({ ok: false, error: "Question not found." }, { status: 404 });
}

export const GET = ownerRoute(GET_);
export const PATCH = ownerRoute(PATCH_);
