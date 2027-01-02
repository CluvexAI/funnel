import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { cleanGraph } from "@/lib/websites/funnels/graph";
import { pagesHaveForms } from "@/lib/websites/funnels/campaign";
import { pipelineChoices, suggestLink } from "@/lib/websites/funnels/publish";
import { campaignOf, deleteFunnel, getFunnel, renameFunnel, saveGraph } from "@/lib/websites/funnels/store";
import { getSite } from "@/lib/websites/store";
import { liveHostOf } from "@/lib/link-in-bio/shared";

type Ctx = { params: Promise<{ id: string }> };
const missing = () => failure({ error: "Funnel not found.", code: "not_found", status: 404 });

export const GET = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  const f = getFunnel((await params).id);
  if (!f) return missing();
  const s = getSite(f.siteId);
  const host = s ? liveHostOf({ domain: s.domain, published: !!s.published }) : "";
  // What visitors can reach today: only published pages have an address to put in a QR code.
  const live = s?.published ? { base: host ? `https://${host}` : `/site/${s.slug}`, startPageId: s.published.doc.startPageId, pages: s.published.doc.pages.map((p) => ({ id: p.id, slug: p.slug })) } : null;
  const pipelines = pipelineChoices();
  const pipelineId = pipelines.find((p) => p.id === s?.doc.pipelineId)?.id ?? "";
  return done({
    pipelines,
    pipelineId,
    trackVideo: !!f.trackVideo,
    funnel: { id: f.id, name: f.name, rev: f.rev, graph: f.graph },
    live,
    campaign: { ...campaignOf(f), slug: suggestLink(f) },
    publishedAt: f.published?.at ?? null,
    // The canvas or a page differs from what visitors get.
    unpublishedChanges: !!f.published && (JSON.stringify(f.published.graph) !== JSON.stringify(f.graph) || JSON.stringify(s?.published?.doc) !== JSON.stringify(s?.doc)),
    // A website linked to a pipeline that has since been deleted loses leads too.
    formsUnsaved: !!s && !pipelineId && pagesHaveForms(s.doc.pages),
    site: s ? { id: s.id, name: s.name, pages: s.doc.pages.map((p) => ({ id: p.id, name: p.name, slug: p.slug })) } : null,
  });
}, ["admin", "reseller"]);

// Autosave: {graph, baseRev}. 409 when another tab saved first.
export const PUT = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const graph = cleanGraph(r.body.graph);
  if (!graph) return failure({ error: "That funnel has a step or connection that isn't allowed.", code: "invalid", status: 400 });
  const out = saveGraph((await params).id, graph, typeof r.body.baseRev === "number" ? r.body.baseRev : -1);
  if (out.ok) return done({ rev: out.rev });
  if (out.reason === "missing") return missing();
  return failure({ error: "This funnel was changed somewhere else. Reload to see the latest.", code: "conflict", status: 409 });
}, ["admin", "reseller"]);

export const PATCH = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const name = str(r.body.name).trim();
  if (name.length < 2 || name.length > 60) return failure({ error: "Give the funnel a name (2–60 characters).", code: "name", status: 400 });
  return renameFunnel((await params).id, name) ? done({}) : missing();
}, ["admin", "reseller"]);

// Removes the funnel only; the website and its pages stay.
export const DELETE = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  return deleteFunnel((await params).id) ? done({}) : missing();
}, ["admin", "reseller"]);
