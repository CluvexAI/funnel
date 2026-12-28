// Automatic checks of one project. GET returns the settings and what they would cost; PUT {ranks?, backlinks?, ai?, gsc?, monthlyCap?} changes them. Everything is off
// until switched on, and each project has a monthly credit cap. History (last runs, credits used, pause reason) cannot be written from here.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { priceOf } from "@/lib/credits/store";
import { cleanAuto, getProject, MAX_MONTHLY_CAP, updateAuto, type Project } from "@/lib/seo-geo/projects";
import { providerConfigured } from "@/lib/seo-geo/providers/dataforseo";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };
const view = (p: Project) => ({
  auto: cleanAuto(p.auto), gscLinked: !!p.gsc?.userId, configured: providerConfigured(), maxCap: MAX_MONTHLY_CAP,
  prices: { rank: priceOf("seo-geo-rank"), backlinks: priceOf("seo-geo-backlinks"), ai: priceOf("seo-geo-ai-run") },
});

export const GET = ownerRoute(async (_request: Request, { params }: Ctx) => {
  await connection();
  const p = getProject((await params).id);
  return p ? done(view(p)) : failure({ error: "That project was not found.", code: "not_found", status: 404 });
}, ["admin", "reseller"]);

export const PUT = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const out = updateAuto((await params).id, r.body);
  return out.ok ? done(view(out.value)) : failure({ error: out.error, code: out.code, status: out.code === "not_found" ? 404 : 400 });
}, ["admin", "reseller"]);
