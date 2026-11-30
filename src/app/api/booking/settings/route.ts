// GET/PUT /api/booking/settings — event statuses, team email, business name (Settings → Calendar).
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { sanitizeSettingsPatch, sanitizeStatuses } from "@/lib/booking/shared";
import { getSettings, listCalendars, patchSettings, saveStatuses } from "@/lib/booking/store";
import { ownerRoute } from "@/lib/workspace-guard";

async function GET_(request: NextRequest): Promise<Response> {
  await connection();
  const { feedToken, ...rest } = getSettings();
  return NextResponse.json({
    ok: true, settings: rest,
    feedUrl: `${request.nextUrl.origin}/api/booking/feed?token=${feedToken}`,
    calendars: listCalendars().map((c) => ({ id: c.id, slug: c.slug, title: c.title, active: c.active })),
  });
}

async function PUT_(request: NextRequest): Promise<Response> {
  await connection();
  let body: Record<string, unknown> = {};
  try { body = await request.json(); } catch { /* empty */ }
  if (body.statuses !== undefined) {
    const r = sanitizeStatuses(body.statuses);
    if (r.error || !r.statuses) return NextResponse.json({ ok: false, error: r.error }, { status: 400 });
    saveStatuses(r.statuses);
  }
  const { patch, error } = sanitizeSettingsPatch(body);
  if (error) return NextResponse.json({ ok: false, error }, { status: 400 });
  patchSettings(patch);
  const { feedToken, ...rest } = getSettings();
  void feedToken;
  return NextResponse.json({ ok: true, settings: rest });
}

export const GET = ownerRoute(GET_);
export const PUT = ownerRoute(PUT_);
