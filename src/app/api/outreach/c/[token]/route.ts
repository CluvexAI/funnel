// A tracked link. The destination is looked up from the links of the email that was sent to this person (?n=<index>), so the
// request can't point it anywhere else: this is not an open redirect.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { enrollmentExists, trackClick } from "@/lib/outreach/service";
import { readToken } from "@/lib/outreach/tokens";
import { publicRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ token: string }> };

export const GET = publicRoute(
  async (_r: NextRequest, ctx: Ctx) => { const id = readToken("c", decodeURIComponent((await ctx.params).token)); return () => !!id && enrollmentExists(id); },
  async (request: NextRequest, ctx: Ctx) => {
    await connection();
    const id = readToken("c", decodeURIComponent((await ctx.params).token));
    const n = Number(request.nextUrl.searchParams.get("n"));
    const url = id && Number.isInteger(n) && n >= 0 ? trackClick(id, n) : null;
    return url ? Response.redirect(url, 302) : new Response("Not found", { status: 404 });
  },
);
