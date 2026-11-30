// GET /api/social/[brand]/stats?from&to&accounts - posts and statuses for the period against the period before it, from the posts kept in Cluvex.
// Likes, followers, impressions and comments come from the platforms and are reported as not available until real connections exist.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done } from "@/lib/auth/http";
import { computeStats } from "@/lib/social/content";
import { readDb } from "@/lib/social/store";
import { resultTotals } from "@/lib/social/store-more";
import { unknownBrand } from "@/lib/social/http";
import { ownerRoute } from "@/lib/workspace-guard";

const time = (v: string | null, fallback: number): number => { const t = v ? (/^\d+$/.test(v) ? Number(v) : Date.parse(v)) : NaN; return Number.isFinite(t) ? t : fallback; };

export const GET = ownerRoute(async (request: NextRequest, ctx: { params: Promise<{ brand: string }> }) => {
  await connection();
  const brandId = (await ctx.params).brand;
  const missing = unknownBrand(brandId);
  if (missing) return missing;
  const sp = request.nextUrl.searchParams;
  const to = time(sp.get("to"), Date.now());
  const from = Math.min(time(sp.get("from"), to - 7 * 86_400_000), to);
  const ids = (sp.get("accounts") ?? "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 100);
  const db = readDb();
  const accounts = db.accounts.filter((a) => a.brandId === brandId);
  const stats = computeStats(db.posts.filter((p) => p.brandId === brandId), accounts, from, to, ids);
  return done({ ok: true, from, to, ...stats, results: resultTotals(brandId, from, to, ids), lastSynced: null, note: "Likes, comments, impressions and followers are the numbers entered by hand for test accounts. Real connections will keep them up to date." });
});
