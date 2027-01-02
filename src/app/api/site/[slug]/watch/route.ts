import { randomBytes } from "node:crypto";
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { clientIp } from "@/lib/auth/http";
import { publicRoute } from "@/lib/workspace-guard";
import { getSiteBySlug } from "@/lib/websites/store";
import { cleanRanges, MAX_DURATION_S, partsOf } from "@/lib/websites/funnels/watch";
import { trackingFunnel, videoUrlOf, VISITOR_COOKIE, VISITOR_ID_RE, VISITOR_MAX_AGE_S } from "@/lib/websites/funnels/watch-page";
import { isLeadTag, taggedVisitorId } from "@/lib/websites/funnels/watch-lead";
import { linkVisitor, recordClick, recordWatch } from "@/lib/websites/funnels/watch-store";

type Ctx = { params: Promise<{ slug: string }> };
const BOTS = /bot|crawl|spider|slurp|preview|headless|lighthouse/i;
const MAX_BODY = 8_000;
const TAG_RE = /^[A-Za-z0-9_-]{16,64}$/;

// One viewer reports about six times a minute per video; held in memory only.
const recent = new Map<string, number[]>();
function allow(key: string, now = Date.now()): boolean {
  if (recent.size > 5000) recent.clear();
  const hits = (recent.get(key) ?? []).filter((t) => now - t < 60_000);
  const ok = hits.length < 60;
  if (ok) hits.push(now);
  recent.set(key, hits);
  return ok;
}

// Public: a stretch of video a visitor just watched, or a press of the button under it. Always answers 204, so it tells a caller nothing about the site.
export const POST = publicRoute(
  async (_request: NextRequest, { params }: Ctx) => { const slug = (await params).slug.toLowerCase(); return () => getSiteBySlug(slug)?.published; },
  async (request: NextRequest, { params }: Ctx) => {
    await connection();
    const nothing = new NextResponse(null, { status: 204 });
    const slug = (await params).slug.toLowerCase();
    const s = getSiteBySlug(slug);
    if (!s?.published || BOTS.test(request.headers.get("user-agent") ?? "") || !allow(`${clientIp(request)}|${slug}`)) return nothing;

    let body: Record<string, unknown>;
    try {
      const text = await request.text();
      if (text.length > MAX_BODY) return nothing;
      body = JSON.parse(text) as Record<string, unknown>;
    } catch { return nothing; }
    const { pageId, nodeId, duration, click } = body ?? {};
    if (typeof pageId !== "string" || typeof nodeId !== "string") return nothing;
    const clicked = click === true;
    if (!clicked && (typeof duration !== "number" || !(duration > 0 && duration <= MAX_DURATION_S))) return nothing;

    const page = s.published.doc.pages.find((p) => p.id === pageId);
    const videoUrl = page ? videoUrlOf(page, nodeId) : null;
    const funnelId = videoUrl ? trackingFunnel(s.id, pageId, (id) => request.cookies.has(`fnl_${id}`)) : null;
    const ranges = clicked ? [] : cleanRanges(body.ranges, duration as number);
    if (!videoUrl || !funnelId || (!clicked && !ranges.length)) return nothing;

    const known = request.cookies.get(VISITOR_COOKIE)?.value;
    const browserId = known && VISITOR_ID_RE.test(known) ? known : randomBytes(16).toString("base64url");
    const tag = typeof body.ref === "string" && TAG_RE.test(body.ref) && isLeadTag(body.ref) ? body.ref : "";
    const visitorId = tag ? taggedVisitorId(browserId, tag) : browserId;
    try {
      if (clicked) await recordClick({ siteId: s.id, pageId, nodeId, visitorId, funnelId });
      else await recordWatch({ siteId: s.id, pageId, nodeId, visitorId, videoUrl, funnelId, duration: duration as number, parts: partsOf(ranges, duration as number) });
      if (tag) await linkVisitor(visitorId, tag);
    } catch (e) {
      console.error("[watch] could not save:", e instanceof Error ? e.message : e);
      return nothing;
    }
    if (browserId !== known) nothing.cookies.set(VISITOR_COOKIE, browserId, { path: "/", maxAge: VISITOR_MAX_AGE_S, sameSite: "lax", httpOnly: true, secure: request.nextUrl.protocol === "https:" });
    return nothing;
  },
);
