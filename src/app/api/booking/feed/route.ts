// GET /api/booking/feed?token=… — .ics calendar feed of bookings. Subscribe to it from Google Calendar,
// Outlook / Office 365 or Apple Calendar (Add calendar → From URL). The secret token is the only protection.
import { timingSafeEqual } from "node:crypto";
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { FREEING, detectProvider, icsCalendar, icsEvent } from "@/lib/booking/shared";
import { getSettings, listBookings, listCalendars, recordFeedFetch } from "@/lib/booking/store";
import { publicRoute } from "@/lib/workspace-guard";

async function GET_(request: NextRequest): Promise<Response> {
  await connection();
  const s = getSettings();
  const given = Buffer.from(request.nextUrl.searchParams.get("token") ?? "");
  const real = Buffer.from(s.feedToken);
  if (given.length !== real.length || !timingSafeEqual(given, real)) return new Response("Not found", { status: 404 });
  // A request from Google / Outlook / Apple's own servers means that calendar is subscribed — remember it.
  const provider = detectProvider(request.headers.get("user-agent"));
  if (provider) recordFeedFetch(provider);
  const cals = new Map(listCalendars().map((c) => [c.id, c]));
  const events = listBookings().flatMap((b) => {
    const c = cals.get(b.calendarId);
    return c && !FREEING.has(b.status) ? [icsEvent(c, b, b.status === "pending" ? "TENTATIVE" : "CONFIRMED")] : [];
  });
  return new Response(icsCalendar(`${s.businessName} bookings`, events), { headers: { "content-type": "text/calendar; charset=utf-8", "cache-control": "no-store" } });
}

// The secret token is the only protection, and each workspace has its own: the feed is served from the workspace whose token it is.
export const GET = publicRoute((request) => {
  const token = request.nextUrl.searchParams.get("token") ?? "";
  return () => token.length > 0 && getSettings().feedToken === token;
}, GET_);
