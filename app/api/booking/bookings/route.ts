// GET /api/booking/bookings — all bookings (newest start first) + counts. Also queues due reminders.
import { NextResponse, connection } from "next/server";
import { bookingStats, listBookings, listCalendars, processReminders } from "@/lib/booking/store";
import { ownerRoute } from "@/lib/workspace-guard";

async function GET_(): Promise<Response> {
  await connection();
  processReminders();
  const titles = new Map(listCalendars().map((c) => [c.id, c.title]));
  const bookings = listBookings().map((b) => ({ ...b, calendarTitle: titles.get(b.calendarId) ?? "(deleted event type)" }));
  return NextResponse.json({ ok: true, bookings, stats: bookingStats() });
}

export const GET = ownerRoute(GET_);
