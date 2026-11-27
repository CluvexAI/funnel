// GET /api/social/[brand]/trends - the latest scan: the signals (each with its sources, date and freshness), whether live trend data was used, and when it was last scanned.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { unknownBrandAi } from "@/lib/social-ai/http";
import { listSignals, getSettings } from "@/lib/social-ai/store";
import { liveTrendData } from "@/lib/social-ai/rules";

export const GET = ownerRoute(async (_request: NextRequest, ctx: { params: Promise<{ brand: string }> }) => {
  await connection();
  const brand = (await ctx.params).brand;
  const missing = unknownBrandAi(brand);
  if (missing) return missing;
  const s = getSettings(brand);
  const signals = listSignals(brand);
  return done({ ok: true, signals, liveAvailable: liveTrendData(), lastScanAt: s.lastScanAt, lastUsedLive: signals.some((x) => x.live) });
});
