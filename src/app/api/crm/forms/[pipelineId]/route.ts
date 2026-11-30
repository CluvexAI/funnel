// GET /api/crm/forms/[pipelineId] - the pipeline's published page (or null), and a free address to suggest.
// PUT { pipelineName, title, intro, buttonLabel, successMessage, fields: { email, phone, message }, consentText, slug?, published? } - publish it, or change it.
// DELETE - take the page offline for good (its address is freed). Leads that came through it stay in the pipeline.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { getFormByPipeline, removeForm, saveForm, suggestSlug } from "@/lib/pipeline-forms/store";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ pipelineId: string }> };

export const GET = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const { pipelineId } = await ctx.params;
  const name = (request.nextUrl.searchParams.get("name") ?? "").slice(0, 100);
  return done({ ok: true, form: getFormByPipeline(pipelineId), suggestedSlug: suggestSlug(name) }, { headers: { "Cache-Control": "no-store" } });
});

export const PUT = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const { pipelineId } = await ctx.params;
  const out = saveForm(pipelineId, typeof r.body.pipelineName === "string" ? r.body.pipelineName : "", r.body);
  return out.ok ? done({ ok: true, form: out.value }) : failure({ error: out.error, code: out.status === 404 ? "not_found" : out.status === 409 ? "conflict" : "invalid", status: out.status });
});

export const DELETE = ownerRoute(async (_request: NextRequest, ctx: Ctx) => {
  await connection();
  const { pipelineId } = await ctx.params;
  const out = removeForm(pipelineId);
  return out.ok ? done({ ok: true }) : failure({ error: out.error, code: "not_found", status: out.status });
});
