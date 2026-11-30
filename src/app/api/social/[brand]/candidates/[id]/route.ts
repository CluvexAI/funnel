// GET one draft. PATCH { text, hashtags?, cta?, visualBrief?, altText? } - the person edits it. The rules are checked again on the new text (a rule it breaks blocks it from being sent).
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { reply } from "@/lib/social-ai/http";
import { getCandidate, getCompany, getProduct, getSettings, getVoice, listIcps, updateCandidate } from "@/lib/social-ai/store";
import { hardFails, toneScore } from "@/lib/social-ai/rules";

type Ctx = { params: Promise<{ brand: string; id: string }> };

export const GET = ownerRoute(async (_request: NextRequest, ctx: Ctx) => {
  await connection();
  const { brand, id } = await ctx.params;
  const c = getCandidate(brand, id);
  return c ? done({ ok: true, candidate: c }) : failure({ error: "Draft not found.", code: "not_found", status: 404 });
});

export const PATCH = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const { brand, id } = await ctx.params;
  const c = getCandidate(brand, id);
  if (!c) return failure({ error: "Draft not found.", code: "not_found", status: 404 });
  const text = typeof r.body.text === "string" ? r.body.text.trim().slice(0, 5000) : c.text;
  if (!text) return failure({ error: "The post cannot be empty.", code: "invalid", status: 400 });
  const company = getCompany(brand);
  const facts = [company?.productName, company?.companyName, company?.companyDescription, getProduct(brand)?.description, getProduct(brand)?.features, getProduct(brand)?.benefits, listIcps(brand).map((i) => i.painPoints).join("\n")].join("\n");
  const voice = getVoice(brand);
  const clipStr = (v: unknown, n: number, d: string) => (typeof v === "string" ? v.trim().slice(0, n) : d);
  return reply(updateCandidate(brand, id, {
    text, hashtags: Array.isArray(r.body.hashtags) ? r.body.hashtags.filter((x: unknown): x is string => typeof x === "string").slice(0, 8) : c.hashtags, cta: clipStr(r.body.cta, 200, c.cta), visualBrief: clipStr(r.body.visualBrief, 400, c.visualBrief), altText: clipStr(r.body.altText, 300, c.altText),
    blocked: hardFails(text, { facts, banned: getSettings(brand).bannedClaims }), toneScore: voice ? toneScore(text, voice).score : c.toneScore,
  }), "candidate");
});
