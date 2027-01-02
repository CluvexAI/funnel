// The "Video tracking setup" screen: a funnel's demo video, the button under it, the Facebook Pixel and the tracking switch, saved without
// opening the editor. They go live at once; other unpublished edits stay unpublished.

import { embedProviderOf, embedUrl, isVideoFileUrl } from "@/components/builder/media";
import { addPage, isContainer, uid, type AnyNode, type FunnelDoc, type PageDoc } from "@/components/builder/model";
import { templateElement as el, templateSection as section } from "@/components/builder/prebuilt";
import { isOfferLink, MAX_OFFER_S } from "@/components/builder/video-offer";
import { getSite, patchSiteDocs, saveDoc } from "@/lib/websites/store";
import { addPageNode, connect } from "./graph";
import { hasHandPixel, pixelProblem, storePixel } from "./ads-save";
import { pixelIdOf } from "./pixel";
import { getFunnel, saveGraph, setTrackVideo, type SiteFunnel } from "./store";

export interface SetupVideo { pageId: string; pageName: string; nodeId: string; url: string; offerText: string; offerUrl: string; offerAt: number }
export interface VideoSetup {
  siteId: string;
  /** Video elements on the funnel's pages, in page order. */
  videos: SetupVideo[];
  /** The funnel's pages, for a funnel that has no video yet. */
  pages: { id: string; name: string }[];
  pixelId: string;
  /** The site's tracking code already has a Facebook Pixel added by hand; this screen leaves it alone. */
  handPixel: boolean;
  tracking: boolean;
  published: boolean;
}
export type SetupResult = { ok: true; live: boolean } | { ok: false; status: number; code: string; error: string };
const fail = (status: number, code: string, error: string): SetupResult => ({ ok: false, status, code, error });

// ─── Reading ─────────────────────────────────────────────────────────────────

const funnelPages = (f: SiteFunnel, doc: FunnelDoc): PageDoc[] =>
  f.graph.nodes.flatMap((n) => (n.kind === "page" ? doc.pages.filter((p) => p.id === n.pageId) : []));

function videoNodes(nodes: AnyNode[]): Extract<AnyNode, { type: string }>[] {
  return nodes.flatMap((n) => (isContainer(n) ? videoNodes(n.children) : n.type === "video" ? [n] : []));
}

export function videoSetup(f: SiteFunnel): VideoSetup | null {
  const site = getSite(f.siteId);
  if (!site) return null;
  const pages = funnelPages(f, site.doc);
  const videos = pages.flatMap((p) => videoNodes(p.tree).map((n): SetupVideo => {
    const props = (n as { props: Record<string, unknown> }).props;
    return { pageId: p.id, pageName: p.name, nodeId: n.id, url: String(props.url ?? ""), offerText: String(props.offerText ?? ""), offerUrl: String(props.offerUrl ?? ""), offerAt: Number(props.offerAt) || 0 };
  }));
  const header = site.doc.tracking.header;
  return { siteId: site.id, videos, pages: pages.map((p) => ({ id: p.id, name: p.name })), pixelId: f.pixelId ?? pixelIdOf(header), handPixel: hasHandPixel(header), tracking: !!f.trackVideo, published: !!site.published };
}

// ─── Saving ──────────────────────────────────────────────────────────────────

export interface SetupInput { pageId?: unknown; nodeId?: unknown; url?: unknown; offerText?: unknown; offerUrl?: unknown; offerAt?: unknown; pixelId?: unknown; tracking?: unknown }

const playable = (url: string): boolean => isVideoFileUrl(url) ? /^(https?:\/\/|\/api\/uploads\/)/i.test(url) : !!embedProviderOf(embedUrl(url));

function patchNode(nodes: AnyNode[], nodeId: string, props: Record<string, unknown>): AnyNode[] {
  let changed = false;
  const next = nodes.map((n): AnyNode => {
    if (isContainer(n)) {
      const children = patchNode(n.children, nodeId, props);
      if (children === n.children) return n;
      changed = true;
      return { ...n, children };
    }
    if (n.id !== nodeId || n.type !== "video") return n;
    changed = true;
    return { ...n, props: { ...n.props, ...props } } as AnyNode;
  });
  return changed ? next : nodes;
}

const text = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

export function saveVideoSetup(funnelId: string, input: SetupInput, now = Date.now()): SetupResult {
  const f = getFunnel(funnelId);
  if (!f) return fail(404, "not_found", "Funnel not found.");
  const site = getSite(f.siteId);
  if (!site) return fail(404, "not_found", "This funnel's website was deleted.");

  const pageId = text(input.pageId, 80);
  const page = funnelPages(f, site.doc).find((p) => p.id === pageId);
  if (!page) return fail(400, "invalid", "Pick a page of this funnel for the video.");
  const nodeId = text(input.nodeId, 80);
  if (nodeId && !videoNodes(page.tree).some((n) => n.id === nodeId)) return fail(409, "gone", "That video is no longer on the page. Reload and try again.");

  const url = text(input.url, 2000);
  if (!playable(url)) return fail(400, "invalid", "Use a YouTube or Vimeo link, or upload a video file.");
  const offerText = text(input.offerText, 80);
  const offerUrl = text(input.offerUrl, 2000);
  if (offerUrl && !isOfferLink(offerUrl)) return fail(400, "invalid", "The button link must start with https://, http:// or /.");
  if (offerText && !offerUrl) return fail(400, "invalid", "Add the link the button opens, or clear the button text.");
  const offerAt = Math.round(Number(input.offerAt) || 0);
  if (offerAt < 0 || offerAt > MAX_OFFER_S) return fail(400, "invalid", "The button time is out of range.");
  const pixelId = text(input.pixelId, 40);
  const pixelTrouble = pixelProblem(f, pixelId);
  if (pixelTrouble) return pixelTrouble;

  const props = { url, offerText, offerUrl, offerAt };
  const newSection = nodeId ? null : section("medium", [el("video", props)]);
  patchSiteDocs(site.id, (doc) => {
    const pages = doc.pages.map((p) => {
      if (p.id !== pageId) return p;
      const tree = newSection ? [...p.tree, newSection] : patchNode(p.tree, nodeId, props);
      return tree === p.tree ? p : { ...p, tree };
    });
    return pages.every((p, i) => p === doc.pages[i]) ? doc : { ...doc, pages };
  }, now);
  storePixel(f, pixelId, now);
  if (typeof input.tracking === "boolean") setTrackVideo(f.id, input.tracking, now);
  // Live only when the published site already has this page.
  return { ok: true, live: !!f.published && !!getSite(site.id)?.published?.doc.pages.some((p) => p.id === pageId) };
}

// ─── Starting pages for a funnel that has none ───────────────────────────────

/** A sign-up page whose form leads to a demo page with a video, added to the website and wired into the funnel. Draft until published. */
export function createDemoPages(funnelId: string, now = Date.now()): SetupResult {
  const f = getFunnel(funnelId);
  if (!f) return fail(404, "not_found", "Funnel not found.");
  const site = getSite(f.siteId);
  if (!site) return fail(404, "not_found", "This funnel's website was deleted.");

  const page = (name: string, slug: string, tree: AnyNode[]): PageDoc => ({ id: uid("page"), name, slug, pageType: "custom", tree, popups: [] });
  const demo = page("Demo", "demo", [section("medium", [el("headline", { text: "Watch the demo" }), el("video", { url: "" })])]);
  const signup = page("Sign up", "sign-up", [section("medium", [
    el("headline", { text: "Sign up to watch the demo" }),
    el("form", { title: "Get the demo", buttonText: "Watch the demo", afterSubmit: "page", pageId: demo.id, funnelId: f.id }),
  ])]);
  const saved = saveDoc(site.id, addPage(addPage(site.doc, signup), demo), site.rev, now);
  if (!saved.ok) return fail(409, "conflict", "The website changed while saving. Try again.");

  const first = { id: `page_${uid("n")}`, pageId: signup.id, stepType: "optin" as const };
  const second = { id: `page_${uid("n")}`, pageId: demo.id, stepType: "webinar" as const };
  let graph = addPageNode(addPageNode(f.graph, first), second);
  graph = connect(connect(graph, "campaign", first.id), first.id, second.id);
  if (!saveGraph(f.id, graph, f.rev, now).ok) return fail(409, "conflict", "The funnel changed while saving. Try again.");
  return { ok: true, live: false };
}
