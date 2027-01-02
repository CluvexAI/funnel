import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { saveAndPublish } from "@/lib/websites/funnels/publish";
import { setPublished } from "@/lib/websites/funnels/store";

type Ctx = { params: Promise<{ id: string }> };

// {slug?, redirect?, variants?, publish?}. Without `publish`, only the campaign settings are saved (they apply at once).
export const POST = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const out = saveAndPublish((await params).id, { slug: r.body.slug, redirect: r.body.redirect, variants: r.body.variants, publish: r.body.publish === true, pipelineId: r.body.pipelineId, trackVideo: r.body.trackVideo });
  return out.ok ? done({ campaign: out.funnel.campaign, publishedAt: out.funnel.published?.at ?? null }) : failure({ error: out.error, code: out.code, status: out.status });
}, ["admin", "reseller"]);

// Turns the campaign link off. The website itself stays published.
export const DELETE = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  return setPublished((await params).id, null) ? done({ publishedAt: null }) : failure({ error: "Funnel not found.", code: "not_found", status: 404 });
}, ["admin", "reseller"]);
