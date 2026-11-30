// POST /api/app-events — public install funnel analytics (plan §4/§13).
// Anonymous, best-effort, rate-limited; events power the Mobile App panel's
// install statistics without ever touching buyer PII.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { clientIp, readJsonBody } from "@/lib/client-portals/api-helpers";
import { classifyPlatform, INSTALL_EVENTS, recordInstallEvent } from "@/lib/client-portals/mobile-app";
import { findMobileApp, findPortalBySlug, getPortalsDb } from "@/lib/client-portals/store";

const HITS = new Map<string, number[]>();
const WINDOW_MS = 60_000;
const MAX_HITS = 60;

function allow(ip: string): boolean {
  const now = Date.now();
  const hits = (HITS.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  if (hits.length >= MAX_HITS) {
    HITS.set(ip, hits);
    return false;
  }
  hits.push(now);
  HITS.set(ip, hits);
  return true;
}

export async function POST(request: NextRequest): Promise<Response> {
  await connection();

  const ip = clientIp(request);
  if (!allow(ip)) {
    return NextResponse.json({ ok: false, error: "Too many requests.", code: "rate_limited" }, { status: 429 });
  }

  const body = await readJsonBody<{ slug?: string; event?: string; source?: string }>(request);
  if (!body.ok) return body.response;

  const { slug, event, source } = body.body;
  if (!slug || !event || !INSTALL_EVENTS.includes(event as (typeof INSTALL_EVENTS)[number])) {
    return NextResponse.json({ ok: false, error: "Unknown event.", code: "bad_request" }, { status: 400 });
  }

  const db = getPortalsDb();
  const portal = findPortalBySlug(db, slug);
  if (!portal) return NextResponse.json({ ok: false, error: "Shop not found.", code: "not_found" }, { status: 404 });

  const app = findMobileApp(db, portal.id);
  const { platform, androidVersion } = classifyPlatform(request.headers.get("user-agent"));
  recordInstallEvent({
    portalId: portal.id,
    appId: app?.id ?? null,
    event: event as (typeof INSTALL_EVENTS)[number],
    platform,
    androidVersion,
    source: typeof source === "string" ? source.slice(0, 32) : "shop",
  });

  return NextResponse.json({ ok: true });
}
