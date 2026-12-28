// POST {brief, options, script, productRefs?}: the scenes of the ad and what it will cost in Build Credits, with the balance. Nothing is charged and nothing is created.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { creditsFor } from "@/lib/credits/meter";
import { characterPrices } from "@/lib/ai-video/characters/run";
import { prepareUgc, type UgcInput } from "@/lib/ai-video/ugc/run";
import { estimateUgc } from "@/lib/ai-video/ugc/plan";
import { ownerRoute } from "@/lib/workspace-guard";
import { currentWorkspace } from "@/lib/workspace-context";

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const p = prepareUgc((r.body ?? {}) as UgcInput);
  if (!p.ok) return failure({ error: p.error, code: "invalid", status: 400 });
  const ws = currentWorkspace();
  const prices = characterPrices();
  const credits = ws ? estimateUgc(p.plan.scenes, { voiced: Boolean(p.options.voice), needPicture: true, prices }) : 0;
  const bal = creditsFor(ws, "ai-video-clip").credits;
  return done({
    scenes: p.plan.scenes.map((s) => ({ kind: s.kind, role: s.role, seconds: s.seconds, ...(s.line ? { line: s.line } : {}), ...(s.kind === "broll" ? { from: s.from } : {}) })),
    seconds: Math.round(p.plan.scenes.reduce((a, s) => a + s.seconds, 0)),
    credits, balance: bal, enough: bal === null || bal >= credits, productInHand: p.plan.productInHand,
  });
}, ["admin", "reseller"]);
