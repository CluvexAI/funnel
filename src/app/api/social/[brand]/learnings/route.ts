// GET /api/social/[brand]/learnings - what worked: the employee's posts with results, by hook type, audience and platform, against the account's own median; and the calibration of the predicted potential.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { unknownBrandAi } from "@/lib/social-ai/http";
import { learningReport } from "@/lib/social-ai/employee";

export const GET = ownerRoute(async (_request: NextRequest, ctx: { params: Promise<{ brand: string }> }) => {
  await connection();
  const brand = (await ctx.params).brand;
  return unknownBrandAi(brand) ?? done({ ok: true, ...learningReport(brand) });
});
