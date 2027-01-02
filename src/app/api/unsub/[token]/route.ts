// The unsubscribe link in every reactivation email. GET shows a page; POST is the one-click unsubscribe mailbox providers send
// (RFC 8058). Both stop everything for that person. Public: the signed token is the only key.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { enrollmentExists, unsubscribe } from "@/lib/reactivation/run";
import { readUnsubToken } from "@/lib/reactivation/send";
import { publicRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ token: string }> };
const idOf = async (ctx: Ctx) => readUnsubToken(decodeURIComponent((await ctx.params).token));
const probe = async (_r: NextRequest, ctx: Ctx) => { const id = await idOf(ctx); return () => !!id && enrollmentExists(id); };

const page = (title: string, body: string, status = 200) =>
  new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><body style="font-family:system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1rem;line-height:1.5"><h1 style="font-size:1.4rem">${title}</h1><p>${body}</p>`, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });

async function act(_r: NextRequest, ctx: Ctx): Promise<Response> {
  await connection();
  const id = await idOf(ctx);
  return id && unsubscribe(id) ? page("You're unsubscribed", "You won't get any more of these messages from this sender.") : page("This link isn't valid", "It may have expired or been copied incorrectly.", 404);
}

export const GET = publicRoute(probe, act);
export const POST = publicRoute(probe, act);
