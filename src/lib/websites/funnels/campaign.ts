// The campaign link and split test: which start page a visitor gets, and what "Next step in funnel" means on each page.
// Pure functions: no storage, so the public link, the site page and the tests share them.

import { isContainer, type AnyNode, type PageDoc } from "@/components/builder/model";
import type { FunnelGraph } from "./graph";

export interface Variant { weight: number; enabled: boolean }
export interface Campaign {
  /** The public name in /go/<slug>. "" until first saved. */
  slug: string;
  /** Where a visitor who already sent a form goes instead. "" = nowhere special. */
  redirect: string;
  /** Per start step (node id). A step with no entry is on, with weight 1. */
  variants: Record<string, Variant>;
}

export const emptyCampaign = (): Campaign => ({ slug: "", redirect: "", variants: {} });
export const MAX_WEIGHT = 100;

export interface StartPage extends Variant { nodeId: string; pageId: string }

/** The pages the campaign points at, with their split-test settings. */
export function startPages(graph: FunnelGraph, campaign: Campaign): StartPage[] {
  return graph.edges.filter((e) => e.from === "campaign").flatMap((e) => {
    const n = graph.nodes.find((x) => x.id === e.to);
    if (n?.kind !== "page") return [];
    const v = campaign.variants[n.id];
    return [{ nodeId: n.id, pageId: n.pageId, weight: v?.weight ?? 1, enabled: v?.enabled ?? true }];
  });
}

/** A returning visitor keeps the page they saw while it is still running; a new one is drawn by weight. */
export function pickStart(list: StartPage[], seen: string | undefined, random: number = Math.random()): StartPage | null {
  const live = list.filter((s) => s.enabled && s.weight > 0);
  const same = live.find((s) => s.nodeId === seen);
  if (same) return same;
  let at = random * live.reduce((sum, s) => sum + s.weight, 0);
  for (const s of live) { at -= s.weight; if (at < 0) return s; }
  return live[live.length - 1] ?? null;
}

/** A full web address or a path on the same site. Anything else (javascript:, //other.host) is refused. */
export const isSafeRedirect = (url: string): boolean => url.length <= 500 && (/^https?:\/\/[^\s]+$/i.test(url) || /^\/(?![/\\])[^\s\\]*$/.test(url));

export function cleanVariants(raw: unknown): Record<string, Variant> {
  const out: Record<string, Variant> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [id, v] of Object.entries(raw as Record<string, Partial<Variant>>).slice(0, 100)) {
    if (!/^page_[a-z0-9_]{1,40}$/.test(id) || !v || typeof v !== "object") continue;
    const w = Number(v.weight);
    out[id] = { weight: Number.isFinite(w) ? Math.min(MAX_WEIGHT, Math.max(0, Math.round(w))) : 1, enabled: v.enabled !== false };
  }
  return out;
}

/** The page after this one in the funnel, or undefined. Null when the page is not a step of it. */
export function nextPageOf(graph: FunnelGraph, pageId: string): { nextPageId?: string } | null {
  const node = graph.nodes.find((n) => n.kind === "page" && n.pageId === pageId);
  if (!node) return null;
  const to = graph.nodes.find((n) => n.id === graph.edges.find((e) => e.from === node.id)?.to);
  return { nextPageId: to?.kind === "page" ? to.pageId : undefined };
}

/** A button nobody has pointed anywhere yet: "Funnel page" with no page, or a URL left as "" or "#". */
const deadButton = (p: Record<string, unknown>): boolean =>
  p.linkType === "page" ? !p.pageId : (p.linkType ?? "url") === "url" && ["", "#"].includes(String(p.url ?? "").trim());

/** Turns "next step" buttons and forms on a page into ordinary page links, and tells forms which funnel they belong to. */
export function linkNextStep(page: PageDoc, funnelId: string, nextPageId: string | undefined): PageDoc {
  const map = (n: AnyNode): AnyNode => {
    if (isContainer(n)) return { ...n, children: n.children.map(map) };
    if (n.type === "button" && nextPageId && (n.props.linkType === "next" || deadButton(n.props))) return { ...n, props: { ...n.props, linkType: "page", pageId: nextPageId } };
    if (n.type === "form") {
      // A form on a step that leads somewhere moves the visitor on, unless the owner chose another page or a redirect.
      const onwards = n.props.afterSubmit === "next" || (!!nextPageId && (n.props.afterSubmit ?? "message") === "message");
      const after = !onwards ? {} : nextPageId ? { afterSubmit: "page", pageId: nextPageId } : { afterSubmit: "message" };
      return { ...n, props: { ...n.props, ...after, funnelId } };
    }
    return n;
  };
  return { ...page, tree: page.tree.map(map), popups: page.popups.map((p) => ({ ...p, tree: p.tree.map(map) })) };
}

const hasForm = (nodes: AnyNode[]): boolean => nodes.some((n) => (isContainer(n) ? hasForm(n.children) : n.type === "form"));
export const pagesHaveForms = (pages: PageDoc[]): boolean => pages.some((p) => hasForm(p.tree) || p.popups.some((x) => hasForm(x.tree)));
