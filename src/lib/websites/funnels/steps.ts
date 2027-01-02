// Step actions that touch both the website (its pages) and the funnel graph. Everything is checked before anything is written.

import { addPage, duplicatePage, removePage, slugify, uniqueSlug, updatePage } from "@/components/builder/model";
import { getSite, saveDoc } from "@/lib/websites/store";
import { NODE_W, STEP_LABEL, STEP_TYPES, addPageNode, cleanGraph, removeNode, type FunnelGraph } from "./graph";
import { getFunnel, saveGraph } from "./store";
import { starterPage } from "./starters";

/** `slug`: the address the variant is served at (without slashes), for the "variant" action. */
export interface StepInput { action: string; stepType?: string; pageId?: string; nodeId?: string; deletePage?: boolean; slug?: string; baseRev: number }
export type StepResult =
  | { ok: true; graph: FunnelGraph; rev: number; pages: { id: string; name: string; slug: string }[] }
  | { ok: false; status: number; code: string; error: string };

const fail = (status: number, code: string, error: string): StepResult => ({ ok: false, status, code, error });

export function runStep(funnelId: string, input: StepInput): StepResult {
  const funnel = getFunnel(funnelId);
  if (!funnel) return fail(404, "not_found", "Funnel not found.");
  const site = getSite(funnel.siteId);
  if (!site) return fail(404, "not_found", "This funnel's website was deleted.");
  if (funnel.rev !== input.baseRev) return fail(409, "conflict", "This funnel was changed somewhere else. Reload to see the latest.");

  let doc = site.doc;
  let graph = funnel.graph;
  const nodeId = `page_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const node = graph.nodes.find((n) => n.id === input.nodeId);

  if (input.action === "create" || input.action === "connect") {
    const stepType = STEP_TYPES.find((t) => t === input.stepType);
    if (!stepType) return fail(400, "invalid", "Pick a page type.");
    let pageId = input.pageId ?? "";
    if (input.action === "create") {
      const page = starterPage(stepType, STEP_LABEL[stepType]);
      doc = addPage(doc, page);
      pageId = page.id;
    } else if (!doc.pages.some((p) => p.id === pageId)) return fail(404, "not_found", "That page is not on this website.");
    graph = addPageNode(graph, { id: nodeId, pageId, stepType });
    if (graph === funnel.graph) return fail(400, "invalid", "That page is already in the funnel, or the funnel is full.");
  } else if (input.action === "duplicate") {
    if (node?.kind !== "page" || !doc.pages.some((p) => p.id === node.pageId)) return fail(404, "not_found", "That step has no page to copy.");
    const before = new Set(doc.pages.map((p) => p.id));
    doc = duplicatePage(doc, node.pageId);
    const copy = doc.pages.find((p) => !before.has(p.id))!;
    // The copy sits beside the original, unconnected: where it goes is the owner's choice (often as a split-test variant).
    // A copy is an ordinary step, even when it was made from a variant
    const { variantOf: _variantOf, ...plain } = node;
    void _variantOf;
    const next = cleanGraph({ nodes: [...graph.nodes, { ...plain, id: nodeId, pageId: copy.id, x: node.x + NODE_W + 60 }], edges: graph.edges });
    if (!next) return fail(400, "invalid", "The funnel is full.");
    graph = next;
  } else if (input.action === "variant") {
    if (node?.kind !== "page") return fail(404, "not_found", "That step no longer exists.");
    // A variant of a variant is a variant of the original
    const master = (node.variantOf && graph.nodes.find((n) => n.id === node.variantOf && n.kind === "page")) || node;
    if (master.kind !== "page") return fail(404, "not_found", "That step no longer exists.");
    const source = doc.pages.find((p) => p.id === master.pageId);
    if (!source) return fail(404, "not_found", "That step has no page to split.");
    const siblings = graph.nodes.filter((n) => n.kind === "page" && n.variantOf === master.id).length;
    if (siblings >= 5) return fail(400, "invalid", "A page can have up to five variants.");
    const letter = String.fromCharCode(66 + siblings); // the master is A
    const before = new Set(doc.pages.map((p) => p.id));
    doc = duplicatePage(doc, source.id);
    const copy = doc.pages.find((p) => !before.has(p.id))!;
    const want = slugify((input.slug ?? "").replace(/^\/+/, "").replace(/\.html?$/i, "")).slice(0, 60) || `${source.slug}-${letter.toLowerCase()}`;
    doc = updatePage(doc, copy.id, { slug: uniqueSlug(doc.pages, want, copy.id), name: `${source.name} (${letter})` });
    // The variant sits beside the master, takes the same way in (the campaign) and leads to the same next step
    const at = { id: nodeId, kind: "page" as const, x: master.x + (NODE_W + 60) * (siblings + 1), y: master.y, stepType: master.stepType, pageId: copy.id, variantOf: master.id };
    const edges = [
      ...graph.edges,
      ...graph.edges.filter((e) => e.from === "campaign" && e.to === master.id).map((e) => ({ id: `e_${e.from}_${nodeId}`.slice(0, 80), from: e.from, to: nodeId })),
      ...graph.edges.filter((e) => e.from === master.id).map((e) => ({ id: `e_${nodeId}_${e.to}`.slice(0, 80), from: nodeId, to: e.to })),
    ];
    const next = cleanGraph({ nodes: [...graph.nodes, at], edges });
    if (!next) return fail(400, "invalid", "The funnel is full.");
    graph = next;
  } else if (input.action === "relink") {
    if (node?.kind !== "page") return fail(404, "not_found", "That step no longer exists.");
    const pageId = input.pageId ?? "";
    if (!doc.pages.some((p) => p.id === pageId)) return fail(404, "not_found", "That page is not on this website.");
    if (graph.nodes.some((n) => n.kind === "page" && n.pageId === pageId)) return fail(400, "invalid", "That page is already a step in this funnel.");
    graph = { nodes: graph.nodes.map((n) => (n.id === node.id && n.kind === "page" ? { ...n, pageId } : n)), edges: graph.edges };
  } else if (input.action === "delete") {
    if (node?.kind !== "page") return fail(404, "not_found", "That step no longer exists.");
    if (input.deletePage && doc.pages.some((p) => p.id === node.pageId)) {
      const next = removePage(doc, node.pageId);
      if (next === doc) return fail(400, "protected", "This page can't be deleted: a website keeps its start page (and its only thank-you page). Remove it from the funnel only.");
      doc = next;
    }
    graph = removeNode(graph, node.id);
  } else return fail(400, "invalid", "Unknown action.");

  if (doc !== site.doc) {
    const saved = saveDoc(site.id, doc, site.rev);
    if (!saved.ok) return fail(409, "conflict", "The website was changed somewhere else. Try again.");
  }
  const out = saveGraph(funnel.id, graph, funnel.rev);
  if (!out.ok) return fail(409, "conflict", "This funnel was changed somewhere else. Reload to see the latest.");
  return { ok: true, graph, rev: out.rev, pages: doc.pages.map((p) => ({ id: p.id, name: p.name, slug: p.slug })) };
}
