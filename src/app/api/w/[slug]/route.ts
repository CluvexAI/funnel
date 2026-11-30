// GET /api/w/:slug — public webinar config for the visitor room (live webinars only).
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { toPublic } from "@/lib/webinars/shared";
import { ensureBroadcast, getWebinarBySlug } from "@/lib/webinars/store";
import { publicRoute } from "@/lib/workspace-guard";

async function GET_(request: NextRequest, { params }: { params: Promise<{ slug: string }> }): Promise<Response> {
  await connection();
  const { slug } = await params;
  const w = ensureBroadcast(slug) ?? getWebinarBySlug(slug);
  const allowDraft = request.nextUrl.searchParams.get("preview") === "1";
  if (!w || (w.status !== "live" && !allowDraft)) {
    return NextResponse.json({ ok: false, error: "This webinar isn't available.", code: w ? "not_live" : "not_found" }, { status: 404 });
  }
  // serverNow lets every visitor's clock agree with the server's (clock-offset sync).
  return NextResponse.json({ ok: true, webinar: toPublic(w), serverNow: Date.now() });
}

// Public page: runs inside the workspace that owns this name (see lib/workspace-guard.ts).
const owning = async (_request: unknown, ctx: { params: Promise<{ slug: string }> }) => { const { slug } = await ctx.params; return () => getWebinarBySlug(slug); };
export const GET = publicRoute(owning, GET_);
