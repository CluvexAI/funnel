// The funnel's Stats and Contacts screens: its videos, its leads, and how much of each video each lead watched. Leads come from the CRM
// (and the inbox of ones not filed yet), watching from the watch tables; they meet on the form's event id.

import { readCrm, readInbox } from "@/lib/crm/store";
import { getSite } from "@/lib/websites/store";
import { currentWorkspace } from "@/lib/workspace-context";
import type { SiteFunnel } from "./store";
import { mergeParts, PARTS, percentOf } from "./watch";
import { videosOf } from "./watch-page";
import { watchingOfFunnel, type FunnelViewing, type ViewerLead } from "./watch-store";

export interface ReportVideo { key: string; label: string; page: string; url: string }
export interface VideoStats extends ReportVideo { viewers: number; leads: number; average: number; /** For each of the 100 parts, the percentage of viewers who played it. */ curve: number[] }
export interface ReportLead { eventId: string; name: string; email: string; phone: string; at: number }
export interface ReportContact extends ReportLead { /** Per video key. A video with no entry has nothing recorded for this lead. */ watched: Record<string, { percent: number; parts: string }> }
export interface FunnelReport {
  tracking: boolean;
  published: boolean;
  videos: VideoStats[];
  contacts: ReportContact[];
  /** Set when the watch data could not be read; leads are still listed. */
  watchError: string;
}

const keyOf = (pageId: string, nodeId: string, url: string) => JSON.stringify([pageId, nodeId, url]);

export function buildReport(videos: ReportVideo[], leads: ReportLead[], viewings: FunnelViewing[], links: ViewerLead[]): { videos: VideoStats[]; contacts: ReportContact[] } {
  const known = new Set(videos.map((v) => v.key));
  // One entry per video and browser; a swapped or removed video is not on the list, so its old rows are left out.
  const seen = new Map<string, Map<string, string>>(videos.map((v) => [v.key, new Map()]));
  for (const r of viewings) {
    const key = keyOf(r.pageId, r.nodeId, r.videoUrl);
    if (!known.has(key) || !r.parts.includes("1")) continue;
    const byVisitor = seen.get(key)!;
    byVisitor.set(r.visitorId, mergeParts(byVisitor.get(r.visitorId) ?? "", r.parts));
  }
  const browsersOf = new Map<string, string[]>();
  for (const l of links) browsersOf.set(l.eventId, [...(browsersOf.get(l.eventId) ?? []), l.visitorId]);

  const contacts = leads.map((lead): ReportContact => {
    const watched: ReportContact["watched"] = {};
    for (const [key, byVisitor] of seen) {
      const parts = (browsersOf.get(lead.eventId) ?? []).reduce((all, id) => (byVisitor.has(id) ? mergeParts(all, byVisitor.get(id)!) : all), "");
      if (parts) watched[key] = { percent: percentOf(parts), parts };
    }
    return { ...lead, watched };
  });

  const stats = videos.map((video): VideoStats => {
    const all = [...seen.get(video.key)!.values()];
    return {
      ...video,
      viewers: all.length,
      leads: contacts.filter((c) => c.watched[video.key]).length,
      average: all.length ? Math.round(all.reduce((sum, p) => sum + percentOf(p), 0) / all.length) : 0,
      curve: Array.from({ length: PARTS }, (_, i) => (all.length ? Math.round((all.filter((p) => p[i] === "1").length / all.length) * 100) : 0)),
    };
  });
  return { videos: stats, contacts };
}

/** The trackable videos on the funnel's pages, as the website stands now: what is live, or the draft before a first publish. */
export function funnelVideos(f: SiteFunnel): ReportVideo[] {
  const site = getSite(f.siteId);
  const doc = site?.published?.doc ?? site?.doc;
  if (!doc) return [];
  const graph = f.published?.graph ?? f.graph;
  return graph.nodes.flatMap((n) => {
    const page = n.kind === "page" ? doc.pages.find((p) => p.id === n.pageId) : undefined;
    if (!page) return [];
    const list = videosOf(page);
    return list.map((v, i) => ({ key: keyOf(page.id, v.nodeId, v.url), label: list.length > 1 ? `${page.name}: video ${i + 1}` : page.name, page: page.name, url: v.url }));
  });
}

type Source = { name?: unknown; email?: unknown; phone?: unknown; sourceMeta?: { eventId?: unknown; funnelId?: unknown } | null };

/** This funnel's leads, newest first. `linked` also brings in leads from forms that don't name their funnel but whose watching was counted here. */
function funnelLeads(funnelId: string, linked: Set<string>): ReportLead[] {
  const ws = currentWorkspace();
  const filed = ((readCrm(ws).doc as { leads?: (Source & { createdAt?: number })[] } | null)?.leads ?? []).map((l) => ({ l, at: Number(l.createdAt) || 0 }));
  const waiting = readInbox(ws).map((i) => ({ l: i.input as Source, at: i.receivedAt }));
  const out = new Map<string, ReportLead>();
  for (const { l, at } of [...filed, ...waiting]) {
    const eventId = l?.sourceMeta?.eventId;
    if (typeof eventId !== "string" || out.has(eventId) || (l.sourceMeta?.funnelId !== funnelId && !linked.has(eventId))) continue;
    out.set(eventId, { eventId, name: String(l.name ?? ""), email: String(l.email ?? ""), phone: String(l.phone ?? ""), at });
  }
  return [...out.values()].sort((a, b) => b.at - a.at);
}

export async function funnelReport(f: SiteFunnel): Promise<FunnelReport> {
  // Everything tied to the workspace is read before the first await.
  const videos = funnelVideos(f);
  const ws = currentWorkspace();
  let watching: { viewings: FunnelViewing[]; links: ViewerLead[] } = { viewings: [], links: [] };
  let watchError = "";
  try {
    watching = await watchingOfFunnel(f.id);
  } catch (e) {
    console.error("[watch] report failed:", ws ?? "agency", e instanceof Error ? e.message : e);
    watchError = "Watch data can't be read right now. The video tracking tables may be missing from the database.";
  }
  const leads = funnelLeads(f.id, new Set(watching.links.map((l) => l.eventId)));
  return { tracking: !!f.trackVideo, published: !!f.published, watchError, ...buildReport(videos, leads, watching.viewings, watching.links) };
}
