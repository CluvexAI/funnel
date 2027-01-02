import { connection } from "next/server";
import { FUNNEL_PIPELINE_ID } from "@/components/pipeline/types";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { currentWorkspace } from "@/lib/workspace-context";
import { checkTotalCount, quotaMessage } from "@/lib/workspace-quota";
import { copyFunnel } from "@/lib/websites/funnels/copy";
import { MAX_FUNNELS, countFunnels, createFunnel, getFunnel, listFunnels } from "@/lib/websites/funnels/store";
import { blankDoc } from "@/lib/websites/plan-to-doc";
import { countSites, createSite, getSite, listSites, setSitePipeline, summaryOf } from "@/lib/websites/store";
import { thumbOf } from "@/lib/websites/thumb";

// A new funnel's forms save into the Funnel & Website CRM, unless its website already saves somewhere.
const useFunnelCrm = (siteId: string) => {
  if (!getSite(siteId)?.doc.pipelineId) setSitePipeline(siteId, FUNNEL_PIPELINE_ID);
};

export const GET = ownerRoute(async () => {
  await connection();
  const sites = listSites();
  const funnels = listFunnels().map((f) => {
    const rec = getSite(f.siteId);
    const site = rec ? summaryOf(rec) : null;
    const firstStep = f.graph.nodes.find((n): n is Extract<typeof n, { kind: "page" }> => n.kind === "page" && Boolean(n.pageId));
    return {
      id: f.id, name: f.name, siteId: f.siteId, siteName: sites.find((s) => s.id === f.siteId)?.name ?? "Deleted website",
      steps: f.graph.nodes.filter((n) => n.kind === "page").length, updatedAt: f.updatedAt,
      // Active once the funnel is published. The link is its website's address (the custom domain when that is live).
      status: f.published ? "active" : "draft", siteSlug: site?.slug ?? "", link: f.campaign?.slug ?? "", domainHost: site?.domainLive && site.domain ? site.domain.hostname : "",
      thumb: thumbOf(rec?.doc, firstStep?.pageId),
    };
  });
  return done({ funnels, sites: sites.map((s) => ({ id: s.id, name: s.name })) });
}, ["admin", "reseller"]);

// {name, fromFunnelId} to start from a copy of a funnel you already have (its website is copied too), {name, siteId} to build on an existing
// website, or {name} to make a new blank one for it.
export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const name = str(r.body.name).trim();
  if (name.length < 2 || name.length > 60) return failure({ error: "Give the funnel a name (2–60 characters).", code: "name", status: 400 });
  if (countFunnels() >= MAX_FUNNELS) return failure({ error: `You can keep up to ${MAX_FUNNELS} funnels.`, code: "quota", status: 429 });
  const fromFunnelId = str(r.body.fromFunnelId);
  if (fromFunnelId) {
    if (!getFunnel(fromFunnelId)) return failure({ error: "Funnel not found.", code: "not_found", status: 404 });
    const q = checkTotalCount(currentWorkspace(), "website-builder", countSites());
    if (!q.ok) return failure({ error: quotaMessage(q), code: "quota", status: 429 });
    const copy = copyFunnel(fromFunnelId, name);
    if (copy) useFunnelCrm(copy.siteId);
    return copy ? done({ id: copy.id }, { status: 201 }) : failure({ error: "That funnel's website is gone, so it cannot be copied.", code: "not_found", status: 404 });
  }
  let siteId = str(r.body.siteId);
  if (siteId) {
    if (!getSite(siteId)) return failure({ error: "Website not found.", code: "not_found", status: 404 });
  } else {
    const q = checkTotalCount(currentWorkspace(), "website-builder", countSites());
    if (!q.ok) return failure({ error: quotaMessage(q), code: "quota", status: 429 });
    siteId = createSite({ name, doc: blankDoc(name, "pending"), source: "blank" }).id;
  }
  useFunnelCrm(siteId);
  return done({ id: createFunnel(name, siteId).id }, { status: 201 });
}, ["admin", "reseller"]);
