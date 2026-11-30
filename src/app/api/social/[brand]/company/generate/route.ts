// POST /api/social/[brand]/company/generate { websiteUrl, language? } - "Generate description with AI": reads the website (public addresses only) and drafts the company and product details.
// The draft is NOT saved: the person reads and edits it first. Costs credits; limited to 10 an hour per brand.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { failure, readJson } from "@/lib/auth/http";
import { metered } from "@/lib/credits/meter";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";
import { replyMetered, unknownBrandAi } from "@/lib/social-ai/http";
import { draftFromWebsite } from "@/lib/social-ai/ai";
import { tooMany } from "@/lib/social/throttle";

export const POST = ownerRoute(async (request: NextRequest, ctx: { params: Promise<{ brand: string }> }) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const brand = (await ctx.params).brand;
  const missing = unknownBrandAi(brand);
  if (missing) return missing;
  const url = typeof r.body.websiteUrl === "string" ? r.body.websiteUrl.trim() : "";
  try { if (!/^https?:\/\//i.test(url) || new URL(url).username) throw new Error("x"); } catch { return failure({ error: "Enter the website as a web address starting with http:// or https://.", code: "invalid", status: 400 }); }
  if (tooMany(`company-gen:${brand}`, 10, 3_600_000)) return failure({ error: "You have used this a lot just now. Try again in a little while.", code: "rate_limited", status: 429 });
  const language = typeof r.body.language === "string" ? r.body.language : "en";
  return replyMetered(await metered(currentWorkspace(), "social-ai", async () => {
    try { return { ok: true as const, value: await draftFromWebsite(url, language) }; }
    catch (e) { return { ok: false as const, error: e instanceof Error && /address|host|private|redirect/i.test(e.message) ? "That website cannot be opened from here. Check the address." : "The website could not be read. Check the address and try again.", status: 400 as const }; }
  }), "draft");
});
