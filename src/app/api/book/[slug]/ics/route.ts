// GET /api/book/:slug/ics?token=… — the attendee's own appointment as a downloadable .ics file.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { icsCalendar, icsEvent } from "@/lib/booking/shared";
import { getBookingByToken, getCalendar } from "@/lib/booking/store";
import { getCalendarBySlug as getCalendarBySlugProbe } from "@/lib/booking/store";
import { publicRoute } from "@/lib/workspace-guard";

async function GET_(request: NextRequest, { params }: { params: Promise<{ slug: string }> }): Promise<Response> {
  await connection();
  const { slug } = await params;
  const b = getBookingByToken(request.nextUrl.searchParams.get("token") ?? "");
  const c = b ? getCalendar(b.calendarId) : null;
  if (!b || !c || c.slug !== slug) return new Response("Not found", { status: 404 });
  return new Response(icsCalendar(c.title, [icsEvent(c, b, b.status === "pending" ? "TENTATIVE" : "CONFIRMED")]), {
    headers: { "content-type": "text/calendar; charset=utf-8", "content-disposition": 'attachment; filename="appointment.ics"', "cache-control": "no-store" },
  });
}

// Public page: runs inside the workspace that owns this name (see lib/workspace-guard.ts).
const owning = async (_request: unknown, ctx: { params: Promise<{ slug: string }> }) => { const { slug } = await ctx.params; return () => getCalendarBySlugProbe(slug); };
export const GET = publicRoute(owning, GET_);
