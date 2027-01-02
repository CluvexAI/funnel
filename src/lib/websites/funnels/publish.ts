// Saving the campaign settings and putting a funnel live. Publishing a funnel publishes its website too, because its pages are the website's.

import { FUNNEL_PIPELINE_ID, FUNNEL_PIPELINE_NAME } from "@/components/pipeline/types";
import { readCrm } from "@/lib/crm/store";
import { getSite, publishSite, setSitePipeline, slugify } from "@/lib/websites/store";
import { currentWorkspace } from "@/lib/workspace-context";
import { cleanVariants, isSafeRedirect, startPages, type Campaign } from "./campaign";
import { campaignOf, getFunnel, linkIsFree, saveCampaign, setPublished, setTrackVideo, type SiteFunnel } from "./store";

export interface PublishInput { slug?: unknown; redirect?: unknown; variants?: unknown; publish?: boolean; /** "" unlinks; left out = unchanged. */ pipelineId?: unknown; /** Left out = unchanged. */ trackVideo?: unknown }
export type PublishResult = { ok: true; funnel: SiteFunnel } | { ok: false; status: number; code: string; error: string };

const fail = (status: number, code: string, error: string): PublishResult => ({ ok: false, status, code, error });

/** The pipelines of the current workspace, as saved by its CRM. */
export function pipelineChoices(): { id: string; name: string }[] {
  const doc = readCrm(currentWorkspace()).doc as { pipelines?: { id?: unknown; name?: unknown }[] } | null;
  const saved = (doc?.pipelines ?? []).flatMap((p) => (typeof p?.id === "string" && p.id !== FUNNEL_PIPELINE_ID ? [{ id: p.id, name: String(p.name || "Pipeline") }] : []));
  // Always offered: the CRM creates it when the first lead arrives.
  return [{ id: FUNNEL_PIPELINE_ID, name: FUNNEL_PIPELINE_NAME }, ...saved];
}

/** A free name made from the funnel's own, for a funnel that has none yet. */
export function suggestLink(funnel: SiteFunnel): string {
  if (funnel.campaign?.slug) return funnel.campaign.slug;
  const base = slugify(funnel.name);
  for (let i = 1; i < 100; i++) {
    const cand = i === 1 ? base : `${base}-${i}`;
    if (cand.length >= 3 && linkIsFree(cand, funnel.id)) return cand;
  }
  return `${base}-${funnel.id.slice(-6)}`;
}

export function saveAndPublish(funnelId: string, input: PublishInput, now = Date.now()): PublishResult {
  const funnel = getFunnel(funnelId);
  if (!funnel) return fail(404, "not_found", "Funnel not found.");
  const before = campaignOf(funnel);

  const slug = typeof input.slug === "string" && input.slug.trim() ? input.slug.trim().toLowerCase() : suggestLink(funnel);
  if (!/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/.test(slug)) return fail(400, "invalid", "The link name needs 3 to 40 letters, numbers or dashes.");
  const redirect = typeof input.redirect === "string" ? input.redirect.trim() : before.redirect;
  if (redirect && !isSafeRedirect(redirect)) return fail(400, "invalid", "The redirect must start with https://, http:// or /.");
  const campaign: Campaign = { slug, redirect, variants: input.variants === undefined ? before.variants : cleanVariants(input.variants) };

  const pipelineId = typeof input.pipelineId === "string" ? input.pipelineId : undefined;

  // Check everything before writing anything.
  if (pipelineId && !pipelineChoices().some((p) => p.id === pipelineId)) return fail(400, "invalid", "That pipeline no longer exists. Pick another.");
  const site = getSite(funnel.siteId);
  const graph = input.publish ? funnel.graph : funnel.published?.graph;
  if (input.publish && !site) return fail(404, "not_found", "This funnel's website was deleted.");
  if (graph && site) {
    const pageIds = new Set(site.doc.pages.map((p) => p.id));
    if (!startPages(graph, campaign).some((s) => s.enabled && s.weight > 0 && pageIds.has(s.pageId)))
      return fail(400, "no_start", "Connect the campaign to at least one page, and keep one start page on with a weight above 0.");
  }

  if (!saveCampaign(funnelId, campaign, now).ok) return fail(409, "taken", "That link name is already used. Pick another.");
  if (typeof input.trackVideo === "boolean") setTrackVideo(funnelId, input.trackVideo, now);
  if (pipelineId !== undefined && site) setSitePipeline(site.id, pipelineId || null, now);
  if (input.publish && site) {
    publishSite(site.id, now);
    setPublished(funnelId, { graph: funnel.graph, at: now }, now);
  }
  return { ok: true, funnel: getFunnel(funnelId)! };
}
