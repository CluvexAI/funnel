// Public: POST /api/s/<slug>/view counts one visit to a published store. Runs inside the workspace that owns the address.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { recordStoreView, getStoreBySlug } from "@/lib/digital-products/store";
import { publicRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ slug: string }> };

async function POST_(_request: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  recordStoreView((await params).slug);
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}

const owning = async (_request: unknown, ctx: Ctx) => { const { slug } = await ctx.params; return () => getStoreBySlug(slug); };
export const POST = publicRoute(owning, POST_);
