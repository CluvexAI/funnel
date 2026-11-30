// Public read of a published landing page / builder page by id or slug, so visitors load pages from the server
// instead of from the browser that built them. These pages are public by design (they are served at /f/<slug>);
// the response holds only that one page, never the list, and nothing is writable here.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { publicPage } from "@/lib/sync/store";

export async function GET(_request: NextRequest, ctx: { params: Promise<{ key: string }> }): Promise<Response> {
  await connection();
  const { key } = await ctx.params;
  if (!key || key.length > 120) return NextResponse.json({ ok: false }, { status: 404 });
  const page = publicPage(key);
  if (!page.funnel && !page.builder) return NextResponse.json({ ok: false }, { status: 404 });
  return NextResponse.json({ ok: true, ...page }, { headers: { "Cache-Control": "public, max-age=0, s-maxage=5, stale-while-revalidate=30" } });
}
