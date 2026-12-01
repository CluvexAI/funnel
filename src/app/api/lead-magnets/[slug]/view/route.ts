// Public view beacon for a Lead Magnet page (/f/<slug>). One view per visitor address per page per 30 minutes, so a refresh (or a script)
// can't inflate the numbers or hammer the store. Only pages that exist in some workspace are counted, and only in the workspace that owns them.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { clientIp } from "@/lib/auth/http";
import { recordView, SLUG_RE } from "@/lib/lead-magnets/analytics";
import { workspaceOfPage } from "@/lib/sync/store";
import { currentWorkspace } from "@/lib/workspace-context";
import { publicRoute } from "@/lib/workspace-guard";

const seen = new Map<string, number>();
const WINDOW = 30 * 60_000;

async function POST_(request: NextRequest, ctx: { params: Promise<{ slug: string }> }): Promise<Response> {
  await connection();
  const { slug } = await ctx.params;
  if (!SLUG_RE.test(slug) || workspaceOfPage(slug) === undefined) return new NextResponse(null, { status: 204 });
  const key = `${slug}|${clientIp(request)}`;
  const now = Date.now();
  if (seen.size > 5000) for (const [k, t] of seen) if (now - t > WINDOW) seen.delete(k);
  if (!(seen.get(key) && now - seen.get(key)! < WINDOW)) {
    seen.set(key, now);
    recordView(slug, now);
  }
  return new NextResponse(null, { status: 204 });
}

// Runs inside the workspace that published this page (see lib/workspace-guard.ts).
const owning = async (_request: unknown, ctx: { params: Promise<{ slug: string }> }) => {
  const { slug } = await ctx.params;
  return () => workspaceOfPage(slug) === currentWorkspace();
};
export const POST = publicRoute(owning, POST_);
