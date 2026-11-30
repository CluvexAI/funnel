// GET /api/webinars — owner list (with stats). POST /api/webinars — create a draft.
import { NextResponse, connection } from "next/server";
import { createWebinar, listWebinars } from "@/lib/webinars/store";
import { ownerRoute } from "@/lib/workspace-guard";

async function GET_(): Promise<Response> {
  await connection();
  return NextResponse.json({ ok: true, webinars: listWebinars() });
}

async function POST_(): Promise<Response> {
  await connection();
  return NextResponse.json({ ok: true, webinar: createWebinar() }, { status: 201 });
}

export const GET = ownerRoute(GET_);
export const POST = ownerRoute(POST_);
