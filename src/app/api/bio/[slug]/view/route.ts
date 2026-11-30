// Public view beacon. One view per visitor address per page per 30 minutes, so refreshing (or a script)
// can't inflate the numbers or hammer the store.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { clientIp } from "@/lib/auth/http";
import { recordView } from "@/lib/link-in-bio/store";
import { getPageBySlug as getPageBySlugProbe } from "@/lib/link-in-bio/store";
import { publicRoute } from "@/lib/workspace-guard";

const seen = new Map<string, number>();
const WINDOW = 30 * 60_000;

async function POST_(request: NextRequest, ctx: { params: Promise<{ slug: string }> }): Promise<Response> {
  await connection();
  const { slug } = await ctx.params;
  const key = `${slug}|${clientIp(request)}`;
  const now = Date.now();
  if (seen.size > 5000) for (const [k, t] of seen) if (now - t > WINDOW) seen.delete(k);
  if (!(seen.get(key) && now - seen.get(key)! < WINDOW)) {
    seen.set(key, now);
    recordView(slug);
  }
  return new NextResponse(null, { status: 204 });
}

// Public page: runs inside the workspace that owns this name (see lib/workspace-guard.ts).
const owning = async (_request: unknown, ctx: { params: Promise<{ slug: string }> }) => { const { slug } = await ctx.params; return () => getPageBySlugProbe(slug); };
export const POST = publicRoute(owning, POST_);
