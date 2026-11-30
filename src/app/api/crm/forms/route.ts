// GET /api/crm/forms - which of this workspace's pipelines have a public sign-up page, and whether it is live. Used for the "Published" badge on the pipeline cards and board.
import { connection } from "next/server";
import { done } from "@/lib/auth/http";
import { listForms } from "@/lib/pipeline-forms/store";
import { ownerRoute } from "@/lib/workspace-guard";

export const GET = ownerRoute(async () => {
  await connection();
  return done({ ok: true, forms: listForms().map((f) => ({ pipelineId: f.pipelineId, slug: f.slug, published: f.published, submissions: f.submissions })) }, { headers: { "Cache-Control": "no-store" } });
});
