// POST /api/social/[brand]/caption { idea, platforms? } - the AI button of the post editor: a caption for the idea, using the brand's details and audience profiles. Limited to 10 an hour per brand.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { generateCaption } from "@/lib/social/caption-ai";
import { isPlatform } from "@/lib/social/shared";
import { getBrand } from "@/lib/social/store";
import { listIcps } from "@/lib/social-ai/store";
import { tooMany } from "@/lib/social/throttle";
import { ownerRoute } from "@/lib/workspace-guard";

export const POST = ownerRoute(async (request: NextRequest, ctx: { params: Promise<{ brand: string }> }) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const brandId = (await ctx.params).brand;
  const brand = getBrand(brandId);
  if (!brand) return failure({ error: "Brand not found.", code: "not_found", status: 404 });
  const idea = typeof r.body.idea === "string" ? r.body.idea.trim() : "";
  if (!idea) return failure({ error: "Write a few words about the post first, then press AI.", code: "invalid", status: 400 });
  if (tooMany(`caption:${brandId}`, 10, 3_600_000)) return failure({ error: "You have used AI a lot just now. Try again in a little while.", code: "rate_limited", status: 429 });
  const platforms = (Array.isArray(r.body.platforms) ? r.body.platforms : []).filter((x): x is string => typeof x === "string").filter(isPlatform).slice(0, 9);
  const out = await generateCaption(idea, brand, listIcps(brandId), platforms);
  return done({ ok: true, caption: out.caption });
});
