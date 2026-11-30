// GET/POST /api/booking/calendars — event types (owner).
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { blankCalendar, sanitizeCalendarPatch } from "@/lib/booking/shared";
import { createCalendar, listCalendars } from "@/lib/booking/store";
import { ownerRoute } from "@/lib/workspace-guard";

async function GET_(): Promise<Response> {
  await connection();
  return NextResponse.json({ ok: true, calendars: listCalendars() });
}

async function POST_(request: NextRequest): Promise<Response> {
  await connection();
  let body: unknown = {};
  try { body = await request.json(); } catch { /* empty */ }
  const { patch, error } = sanitizeCalendarPatch(body);
  if (error) return NextResponse.json({ ok: false, error }, { status: 400 });
  if (!patch.title) return NextResponse.json({ ok: false, error: "Give the event a title." }, { status: 400 });
  return NextResponse.json({ ok: true, calendar: createCalendar({ ...blankCalendar(), ...patch }) }, { status: 201 });
}

export const GET = ownerRoute(GET_);
export const POST = ownerRoute(POST_);
