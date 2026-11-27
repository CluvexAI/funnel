// POST /api/social/[brand]/trends/scan { force? } - scans for ideas for the brand's audiences and ranks them. A scan of the last few hours is reused (no charge) unless force is true.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { metered } from "@/lib/credits/meter";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";
import { unknownBrandAi } from "@/lib/social-ai/http";
import { scan } from "@/lib/social-ai/employee";
import { getSettings, listOpportunities } from "@/lib/social-ai/store";

export const POST = ownerRoute(async (request: NextRequest, ctx: { params: Promise<{ brand: string }> }) => {
  await connection();
  const r = await readJson(request);
  const force = !("blocked" in r) && r.body.force === true;
  const brand = (await ctx.params).brand;
  const missing = unknownBrandAi(brand);
  if (missing) return missing;
  // A cached scan costs nothing: only a real scan is charged.
  const st = getSettings(brand);
  if (!force && st.lastScanAt !== null && Date.now() - st.lastScanAt < st.scanCacheHours * 3_600_000 && listOpportunities(brand, "new").length) {
    const cached = await scan(brand, { force: false });
    if (cached.ok) return done({ ok: true, ...cached.value });
  }
  const out = await metered(currentWorkspace(), "social-ai", () => scan(brand, { force: true }));
  if (!out.ok) return failure({ error: out.error, code: out.code, status: out.status });
  return out.value.ok ? done({ ok: true, ...out.value.value }) : failure({ error: out.value.error, code: "invalid", status: out.value.status === 402 ? 402 : 400 });
});
