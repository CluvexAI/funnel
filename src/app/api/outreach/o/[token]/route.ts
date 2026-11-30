// The open-tracking pixel (only added to emails when the campaign turned open tracking on). Always answers with the same 1x1 GIF.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { enrollmentExists, trackOpen } from "@/lib/outreach/service";
import { readToken } from "@/lib/outreach/tokens";
import { publicRoute } from "@/lib/workspace-guard";

const GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");
type Ctx = { params: Promise<{ token: string }> };

export const GET = publicRoute(
  async (_r: NextRequest, ctx: Ctx) => { const id = readToken("o", decodeURIComponent((await ctx.params).token)); return () => !!id && enrollmentExists(id); },
  async (_r: NextRequest, ctx: Ctx) => {
    await connection();
    const id = readToken("o", decodeURIComponent((await ctx.params).token));
    if (id) trackOpen(id);
    return new Response(GIF, { headers: { "content-type": "image/gif", "cache-control": "no-store, max-age=0" } });
  },
);
