// PATCH { status } / DELETE /api/booking/bookings/:id
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { deleteBooking, setBookingStatus } from "@/lib/booking/store";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };

async function PATCH_(request: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { id } = await params;
  let body: { status?: unknown } = {};
  try { body = await request.json(); } catch { /* empty */ }
  if (typeof body.status !== "string") return NextResponse.json({ ok: false, error: "Send a status." }, { status: 400 });
  const r = setBookingStatus(id, body.status);
  return r.ok ? NextResponse.json({ ok: true, booking: r.booking }) : NextResponse.json({ ok: false, error: r.error }, { status: r.status });
}

async function DELETE_(_r: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { id } = await params;
  return deleteBooking(id) ? NextResponse.json({ ok: true }) : NextResponse.json({ ok: false, error: "Booking not found." }, { status: 404 });
}

export const PATCH = ownerRoute(PATCH_);
export const DELETE = ownerRoute(DELETE_);
