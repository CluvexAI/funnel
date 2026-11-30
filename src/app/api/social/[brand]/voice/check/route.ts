// POST /api/social/[brand]/voice/check { text } - how well a text matches the voice card (0 to 100), measured.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { unknownBrandAi } from "@/lib/social-ai/http";
import { getVoice } from "@/lib/social-ai/store";
import { toneScore } from "@/lib/social-ai/rules";

export const POST = ownerRoute(async (request: NextRequest, ctx: { params: Promise<{ brand: string }> }) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const brand = (await ctx.params).brand;
  const missing = unknownBrandAi(brand);
  if (missing) return missing;
  const voice = getVoice(brand);
  const text = typeof r.body.text === "string" ? r.body.text.slice(0, 5000) : "";
  if (!voice) return failure({ error: "Save the voice card first.", code: "invalid", status: 400 });
  if (!text.trim()) return failure({ error: "Write some text to check.", code: "invalid", status: 400 });
  return done({ ok: true, ...toneScore(text, voice) });
});
