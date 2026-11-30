// PATCH/DELETE /api/booking/calendars/:id
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { sanitizeCalendarPatch } from "@/lib/booking/shared";
import { deleteCalendar, updateCalendar } from "@/lib/booking/store";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };
const nf = () => NextResponse.json({ ok: false, error: "Event type not found." }, { status: 404 });

async function PATCH_(request: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { id } = await params;
  let body: unknown = {};
  try { body = await request.json(); } catch { /* empty */ }
  const { patch, error } = sanitizeCalendarPatch(body);
  if (error) return NextResponse.json({ ok: false, error }, { status: 400 });
  const c = updateCalendar(id, patch);
  return c ? NextResponse.json({ ok: true, calendar: c }) : nf();
}

async function DELETE_(_r: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { id } = await params;
  return deleteCalendar(id) ? NextResponse.json({ ok: true }) : nf();
}

export const PATCH = ownerRoute(PATCH_);
export const DELETE = ownerRoute(DELETE_);
