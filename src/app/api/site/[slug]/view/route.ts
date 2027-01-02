import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { clientIp } from "@/lib/auth/http";
import { publicRoute } from "@/lib/workspace-guard";
import { getSiteBySlug, settingsOf } from "@/lib/websites/store";
import { allowView, countView } from "@/lib/websites/views";

type Ctx = { params: Promise<{ slug: string }> };
const BOTS = /bot|crawl|spider|slurp|preview|headless|lighthouse/i;

// Public: one visit to a published website. Always answers 204, so it tells a caller nothing about the site.
export const POST = publicRoute(
  async (_request: NextRequest, { params }: Ctx) => { const slug = (await params).slug.toLowerCase(); return () => getSiteBySlug(slug)?.published; },
  async (request: NextRequest, { params }: Ctx) => {
    await connection();
    const slug = (await params).slug.toLowerCase();
    const s = getSiteBySlug(slug);
    if (s?.published && settingsOf(s).pageViews && !BOTS.test(request.headers.get("user-agent") ?? "") && allowView(`${clientIp(request)}|${slug}`)) countView(s.id);
    return new Response(null, { status: 204 });
  },
);
