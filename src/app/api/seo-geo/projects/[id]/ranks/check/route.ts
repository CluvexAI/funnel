// Look up positions. POST {keywords?: string[], country?: "IN"…}: asks Google, through the market-data service, where the project's website ranks for each keyword
// (the typed ones, or else those already in its log; at most 10) and adds the answers to the ranking log. Throttled, charged before the work (1 credit per keyword)
// and refunded if no keyword could be looked up. Without a data account it says so and the log can still be filled in by hand.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { metered } from "@/lib/credits/meter";
import { rankRows } from "@/lib/seo-geo/projects";
import { planRankCheck, runRankCheck } from "@/lib/seo-geo/rank-check";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };
const recent: number[] = [];
const MAX_PER_MINUTE = 6;

export const POST = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const id = (await params).id;
  const planned = planRankCheck(id, { keywords: r.body.keywords, country: r.body.country });
  if (!planned.ok) return failure({ error: planned.error, code: planned.code, status: planned.code === "not_found" ? 404 : planned.code === "not_configured" ? 422 : 400 });

  const now = Date.now();
  while (recent.length && now - recent[0] > 60_000) recent.shift();
  if (recent.length >= MAX_PER_MINUTE) return failure({ error: "Too many position checks at once. Wait a minute and try again.", code: "throttled", status: 429 });
  recent.push(now);

  const out = await metered(currentWorkspace(), "seo-geo-rank", () => runRankCheck(planned.plan), { units: planned.plan.keywords.length })
    .catch((e: unknown) => ({ ok: false as const, status: 422 as const, code: "data" as const, error: e instanceof Error ? e.message : "The positions could not be looked up." }));
  if (!out.ok) return failure({ error: out.error, code: out.code, status: out.status });
  const { getProject } = await import("@/lib/seo-geo/projects");
  const p = getProject(id);
  return done({ lines: out.value.lines, checked: out.value.checked, failed: out.value.failed, ranks: p?.ranks ?? [], rankRows: rankRows(p?.ranks ?? []) });
}, ["admin", "reseller"]);
