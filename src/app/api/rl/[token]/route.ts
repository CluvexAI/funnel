// A tracked link from a reactivation message. Where it leads is looked up on the server, never taken from the link, so it
// cannot be used to redirect anywhere else.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { readLinkToken } from "@/lib/reactivation/links";
import { receiveTap } from "@/lib/reactivation/replies";
import { enrollmentExists } from "@/lib/reactivation/run";
import { publicRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ token: string }> };
const linkOf = async (ctx: Ctx) => readLinkToken(decodeURIComponent((await ctx.params).token));
const probe = async (_r: NextRequest, ctx: Ctx) => { const l = await linkOf(ctx); return () => !!l && enrollmentExists(l.enrollmentId); };

async function follow(request: NextRequest, ctx: Ctx): Promise<Response> {
  await connection();
  const l = await linkOf(ctx);
  const h = request.headers;
  const url = l ? receiveTap(l.enrollmentId, l.link, { method: request.method, userAgent: h.get("user-agent") ?? "", purpose: `${h.get("purpose") ?? ""} ${h.get("sec-purpose") ?? ""}` }) : null;
  return url ? new Response(null, { status: 302, headers: { location: url, "cache-control": "no-store" } }) : new Response("This link is no longer valid.", { status: 404 });
}

export const GET = publicRoute(probe, follow);
export const HEAD = publicRoute(probe, follow);
