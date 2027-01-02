import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { clientIp } from "@/lib/auth/http";
import { buildEvent, dispatchEvent, EVENT_ID_RE, sanitizeAttribution, targetsOf } from "@/lib/tracking/dispatch";
import { currentWorkspace } from "@/lib/workspace-context";
import { publicRoute } from "@/lib/workspace-guard";
import { adFunnel } from "@/lib/websites/funnels/watch-page";
import { getSiteBySlug } from "@/lib/websites/store";

type Ctx = { params: Promise<{ slug: string }> };
const BOTS = /bot|crawl|spider|slurp|preview|headless|lighthouse/i;
const MAX_BODY = 6_000;
const MOMENTS = ["demo50", "demo90", "offer"] as const;

// A visitor does these a few times at most; held in memory only.
const recent = new Map<string, number[]>();
function allow(key: string, now = Date.now()): boolean {
  if (recent.size > 5000) recent.clear();
  const hits = (recent.get(key) ?? []).filter((t) => now - t < 60_000);
  const ok = hits.length < 12;
  if (ok) hits.push(now);
  recent.set(key, hits);
  return ok;
}

// Public: something a visitor did on a funnel step, repeated from the server to the funnel's own Meta account under the id their
// browser used. Always answers 204.
export const POST = publicRoute(
  async (_request: NextRequest, { params }: Ctx) => { const slug = (await params).slug.toLowerCase(); return () => getSiteBySlug(slug)?.published; },
  async (request: NextRequest, { params }: Ctx) => {
    await connection();
    const nothing = new NextResponse(null, { status: 204 });
    const slug = (await params).slug.toLowerCase();
    const s = getSiteBySlug(slug);
    const ip = clientIp(request);
    const ua = request.headers.get("user-agent") ?? "";
    if (!s?.published || BOTS.test(ua) || !allow(`${ip}|${slug}`)) return nothing;

    let body: Record<string, unknown>;
    try {
      const text = await request.text();
      if (text.length > MAX_BODY) return nothing;
      body = (JSON.parse(text) ?? {}) as Record<string, unknown>;
    } catch { return nothing; }
    const moment = MOMENTS.find((m) => m === body.moment);
    const { pageId, eventId } = body;
    if (!moment || typeof pageId !== "string" || typeof eventId !== "string" || !EVENT_ID_RE.test(eventId)) return nothing;

    const hit = adFunnel(s.id, pageId, s.published.doc.tracking?.header ?? "", (id) => request.cookies.has(`fnl_${id}`));
    if (!hit || !hit.ads.events[moment === "offer" ? "offer" : "demo"]) return nothing;
    const event = buildEvent({
      id: eventId, name: moment, funnelId: hit.id, workspaceId: currentWorkspace(), pipelineId: "", page: `site/${slug}`, consented: false,
      ip: ip === "local" ? undefined : ip, ua: ua.slice(0, 300), url: typeof body.url === "string" ? body.url.slice(0, 800) : undefined, attribution: sanitizeAttribution(body.attribution),
    });
    // Nothing is recorded for a funnel with no account of its own to send to.
    if (targetsOf(event).some((d) => d.enabled)) void dispatchEvent(event).catch((e) => console.error("[tracking] ad event failed:", e instanceof Error ? e.message : e));
    return nothing;
  },
);
