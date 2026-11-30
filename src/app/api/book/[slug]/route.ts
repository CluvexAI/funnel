// Public booking page API.
//   GET  /api/book/:slug                   → the event type
//   GET  /api/book/:slug?month=YYYY-MM     → open-slot count per day
//   GET  /api/book/:slug?date=YYYY-MM-DD   → open start times that day (date is in the event's own time zone)
//   POST /api/book/:slug                   → { name, email, phone?, notes?, startAt }
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { googleCalendarUrl, monthAvailability, sanitizeBookingRequest, slotsForDate, toPublicCalendar } from "@/lib/booking/shared";
import { busyTimes, createBooking, getCalendarBySlug, processReminders } from "@/lib/booking/store";
import { publicRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ slug: string }> };
const nf = () => NextResponse.json({ ok: false, error: "This booking page isn't available." }, { status: 404 });

async function GET_(request: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { slug } = await params;
  const cal = getCalendarBySlug(slug);
  if (!cal || !cal.active) return nf();
  processReminders();
  const sp = request.nextUrl.searchParams;
  const now = Date.now();
  const month = sp.get("month"), date = sp.get("date");
  if (month) return NextResponse.json({ ok: true, days: monthAvailability(cal, month, busyTimes(), now) });
  if (date) return NextResponse.json({ ok: true, slots: slotsForDate(cal, date, busyTimes(), now) });
  return NextResponse.json({ ok: true, calendar: toPublicCalendar(cal), now });
}

async function POST_(request: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { slug } = await params;
  let body: unknown = {};
  try { body = await request.json(); } catch { /* empty */ }
  const r = sanitizeBookingRequest(body);
  if (!r.value) return NextResponse.json({ ok: false, error: r.error }, { status: 400 });
  const res = createBooking(slug, r.value);
  if (!res.ok) return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
  const { booking: b, calendar: c } = res;
  return NextResponse.json({
    ok: true,
    booking: { startAt: b.startAt, endAt: b.endAt, status: b.status, name: b.name, email: b.email },
    pending: b.status === "pending",
    icsUrl: `/api/book/${c.slug}/ics?token=${b.token}`,
    googleUrl: googleCalendarUrl(c, b),
  }, { status: 201 });
}

// Public page: runs inside the workspace that owns this name (see lib/workspace-guard.ts).
const owning = async (_request: unknown, ctx: { params: Promise<{ slug: string }> }) => { const { slug } = await ctx.params; return () => getCalendarBySlug(slug); };
export const GET = publicRoute(owning, GET_);
export const POST = publicRoute(owning, POST_);
