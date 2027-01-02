// What the Funnel & Website CRM board needs from every funnel in the workspace: its name and how much each lead watched. Leads themselves
// come from the CRM; they meet the watching on the form's event id.

import { buildReport, funnelVideos, type ReportLead } from "./report";
import { getSite, summaryOf } from "@/lib/websites/store";
import { listFunnels, type SiteFunnel } from "./store";
import { videosOf } from "./watch-page";
import { leadsWhoClicked, watchingOfFunnel } from "./watch-store";

export interface LeadVideo { label: string; percent: number; parts: string }
export interface CrmWatching {
  /** `recording` is the live address of the funnel's demo page ("/site/..." on the platform address), or "" when there is none yet. */
  funnels: { id: string; name: string; tracking: boolean; recording: string }[];
  /** By form event id. `percent` is the most watched of their videos. */
  leads: Record<string, { percent: number; videos: LeadVideo[]; clicked?: boolean }>;
  watchError: string;
}

/** The live demo page: the last published funnel page with a video (the sign-up page may have a teaser of its own). */
function recordingOf(f: SiteFunnel): string {
  const site = getSite(f.siteId);
  const doc = site?.published?.doc;
  if (!site || !doc || !f.published) return "";
  const page = f.published.graph.nodes.flatMap((n) => (n.kind === "page" ? doc.pages.filter((p) => p.id === n.pageId && videosOf(p).length) : [])).at(-1);
  if (!page) return "";
  const path = page.id === doc.startPageId ? "" : `/${page.slug}`;
  const summary = summaryOf(site);
  return summary.domainLive && summary.domain ? `https://${summary.domain.hostname}${path}` : `/site/${summary.slug}${path}`;
}

const noDetails = (eventId: string): ReportLead => ({ eventId, name: "", email: "", phone: "", at: 0 });

export async function crmWatching(): Promise<CrmWatching> {
  // Everything tied to the workspace is read before the first await.
  const funnels = listFunnels().map((f) => ({ id: f.id, name: f.name, tracking: !!f.trackVideo, videos: funnelVideos(f), recording: recordingOf(f) }));
  const leads: CrmWatching["leads"] = {};
  let watchError = "";
  await Promise.all(funnels.map(async (f) => {
    try {
      const { viewings, links } = await watchingOfFunnel(f.id);
      const people = [...new Set(links.map((l) => l.eventId))].map(noDetails);
      for (const c of buildReport(f.videos, people, viewings, links).contacts) {
        const videos = f.videos.flatMap((v) => (c.watched[v.key] ? [{ label: `${f.name}: ${v.label}`, ...c.watched[v.key] }] : []));
        if (!videos.length) continue;
        const all = [...(leads[c.eventId]?.videos ?? []), ...videos];
        leads[c.eventId] = { ...leads[c.eventId], percent: Math.max(...all.map((v) => v.percent)), videos: all };
      }
    } catch (e) {
      console.error("[watch] crm report failed:", f.id, e instanceof Error ? e.message : e);
      watchError = "Watch data can't be read right now. The video tracking tables may be missing from the database.";
    }
    // Read apart from the watching: a database without the clicks table still shows who watched.
    try {
      for (const eventId of await leadsWhoClicked(f.id)) leads[eventId] = { ...(leads[eventId] ?? { percent: 0, videos: [] }), clicked: true };
    } catch (e) {
      console.error("[watch] clicks could not be read:", f.id, e instanceof Error ? e.message : e);
      watchError ||= "Button clicks can't be read right now. The clicks table may be missing from the database.";
    }
  }));
  return { funnels: funnels.map(({ id, name, tracking, recording }) => ({ id, name, tracking, recording })), leads, watchError };
}
