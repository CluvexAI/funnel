// The unsubscribe link in every campaign email. GET shows a confirmation page; POST is the one-click unsubscribe that mailbox
// providers send (RFC 8058). Both stop everything for that person and add them to the do-not-contact list for good.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { erase } from "@/lib/outreach/linkedin";
import { enrollmentExists, unsubscribeById } from "@/lib/outreach/service";
import { readToken } from "@/lib/outreach/tokens";
import { publicRoute } from "@/lib/workspace-guard";

const page = (title: string, body: string, status = 200) =>
  new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><body style="font-family:system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1rem;line-height:1.5"><h1 style="font-size:1.4rem">${title}</h1><p>${body}</p>`, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });

type Ctx = { params: Promise<{ token: string }> };
const probe = async (_r: NextRequest, ctx: Ctx) => { const id = readToken("u", decodeURIComponent((await ctx.params).token)); return () => !!id && enrollmentExists(id); };

async function act(_r: NextRequest, ctx: Ctx): Promise<Response> {
  await connection();
  const id = readToken("u", decodeURIComponent((await ctx.params).token));
  const out = id ? unsubscribeById(id) : null;
  if (out?.ok && out.email) await erase({ email: out.email }); // they asked not to be contacted: their record goes too
  return out?.ok ? page("You're unsubscribed", "You won't get any more emails from this sender.") : page("This link isn't valid", "It may have expired or been copied incorrectly.", 404);
}

// A plain GET unsubscribes too: security scanners that open links are rare compared with people who click and expect it to work, and an
// accidental unsubscribe is harmless where a missed one is not.
export const GET = publicRoute(probe, act);
export const POST = publicRoute(probe, act);
