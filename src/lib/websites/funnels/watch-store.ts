// Video watching lives in InsForge tables, not a workspace document: a viewer reports every few seconds. Without a database (tests, a
// bare local run) it is kept in memory. See migrations/014_video_watches.sql.

import { createAdminClient } from "@insforge/sdk";
import { currentWorkspace } from "@/lib/workspace-context";
import { mergeParts, percentOf } from "./watch";

const WATCHES = "video_watches";
const LINKS = "video_visitor_leads";
const CLICKS = "video_offer_clicks"; // migrations/015_video_offer_clicks.sql
export const KEEP_MS = 180 * 86_400_000;

export interface WatchReport { siteId: string; pageId: string; nodeId: string; visitorId: string; videoUrl: string; funnelId: string; duration: number; parts: string }
export interface Watched { pageId: string; nodeId: string; videoUrl: string; funnelId: string; duration: number; parts: string; percent: number; updatedAt: number }

const remote = (): boolean => !!(process.env.INSFORGE_URL && process.env.INSFORGE_API_KEY) && !process.env.VITEST && process.env.NODE_ENV !== "test";
const db = () => createAdminClient({ baseUrl: process.env.INSFORGE_URL!, apiKey: process.env.INSFORGE_API_KEY! }).database;
const workspace = (): string => currentWorkspace() ?? "agency";

type Row = WatchReport & { workspace: string; updatedAt: number };
const rows = new Map<string, Row>();
let links: { workspace: string; visitorId: string; eventId: string; at: number }[] = [];
const clicks = new Map<string, { workspace: string; siteId: string; funnelId: string; visitorId: string; at: number }>();
export const resetWatchesForTests = (): void => { rows.clear(); links = []; clicks.clear(); };

function check(error: unknown): void {
  if (error) throw new Error(`video watches: ${String((error as { message?: unknown }).message ?? error)}`);
}

export async function recordWatch(r: WatchReport, now = Date.now()): Promise<void> {
  const ws = workspace();
  if (remote()) {
    const { error } = await db().rpc("merge_video_watch", {
      p_workspace: ws, p_site_id: r.siteId, p_page_id: r.pageId, p_node_id: r.nodeId, p_visitor_id: r.visitorId, p_video_url: r.videoUrl,
      p_funnel_id: r.funnelId, p_duration_s: Math.round(r.duration), p_parts: r.parts, p_now: now,
    });
    check(error);
    return;
  }
  const key = JSON.stringify([ws, r.siteId, r.pageId, r.nodeId, r.visitorId, r.videoUrl]);
  rows.set(key, { ...r, parts: mergeParts(rows.get(key)?.parts ?? "", r.parts), workspace: ws, updatedAt: now });
}

/** A press of the button under a video. Counted once per browser and video. */
export async function recordClick(c: { siteId: string; pageId: string; nodeId: string; visitorId: string; funnelId: string }, now = Date.now()): Promise<void> {
  const ws = workspace();
  if (remote()) {
    const { error } = await db().from(CLICKS).upsert([{ workspace: ws, site_id: c.siteId, page_id: c.pageId, node_id: c.nodeId, visitor_id: c.visitorId, funnel_id: c.funnelId, clicked_at: now }], { onConflict: "workspace,site_id,page_id,node_id,visitor_id" });
    check(error);
    return;
  }
  clicks.set(JSON.stringify([ws, c.siteId, c.pageId, c.nodeId, c.visitorId]), { workspace: ws, siteId: c.siteId, funnelId: c.funnelId, visitorId: c.visitorId, at: now });
}

/** The form event ids of leads who pressed a button in this funnel. */
export async function leadsWhoClicked(funnelId: string): Promise<string[]> {
  const ws = workspace();
  if (remote()) {
    const { data, error } = await db().from(CLICKS).select("visitor_id").eq("workspace", ws).eq("funnel_id", funnelId).order("clicked_at", { ascending: false }).range(0, PAGE * 5 - 1);
    check(error);
    const ids = [...new Set(((data ?? []) as { visitor_id: string }[]).map((c) => c.visitor_id))];
    const out = new Set<string>();
    for (let i = 0; i < ids.length; i += 100) {
      const found = await db().from(LINKS).select("lead_event_id").eq("workspace", ws).in("visitor_id", ids.slice(i, i + 100));
      check(found.error);
      for (const l of (found.data ?? []) as { lead_event_id: string }[]) out.add(l.lead_event_id);
    }
    return [...out];
  }
  const ids = new Set([...clicks.values()].filter((c) => c.workspace === ws && c.funnelId === funnelId).map((c) => c.visitorId));
  return [...new Set(links.filter((l) => l.workspace === ws && ids.has(l.visitorId)).map((l) => l.eventId))];
}

/** This browser sent a form: what it watched, before and after, now belongs to that lead. */
export async function linkVisitor(visitorId: string, eventId: string, now = Date.now()): Promise<void> {
  const ws = workspace();
  if (remote()) {
    const { error } = await db().from(LINKS).upsert([{ workspace: ws, visitor_id: visitorId, lead_event_id: eventId, linked_at: now }], { onConflict: "workspace,visitor_id,lead_event_id" });
    check(error);
    return;
  }
  if (!links.some((l) => l.workspace === ws && l.visitorId === visitorId && l.eventId === eventId)) links.push({ workspace: ws, visitorId, eventId, at: now });
}

/** A lead deleted for good: nothing says any more which browser was theirs. The anonymous watching expires with the rest. */
export async function forgetLeads(eventIds: string[]): Promise<void> {
  const ws = workspace();
  if (remote()) {
    check((await db().from(LINKS).delete().eq("workspace", ws).in("lead_event_id", eventIds)).error);
    return;
  }
  const gone = new Set(eventIds);
  links = links.filter((l) => l.workspace !== ws || !gone.has(l.eventId));
}

/** What the lead behind a form submission watched, in the current workspace. */
export async function watchedByLead(eventId: string): Promise<Watched[]> {
  const ws = workspace();
  const shape = (pageId: string, nodeId: string, videoUrl: string, funnelId: string, duration: number, parts: string, updatedAt: number): Watched =>
    ({ pageId, nodeId, videoUrl, funnelId, duration, parts, percent: percentOf(parts), updatedAt });
  if (remote()) {
    const found = await db().from(LINKS).select("visitor_id").eq("workspace", ws).eq("lead_event_id", eventId);
    check(found.error);
    const ids = ((found.data ?? []) as { visitor_id: string }[]).map((l) => l.visitor_id);
    if (!ids.length) return [];
    const { data, error } = await db().from(WATCHES).select("*").eq("workspace", ws).in("visitor_id", ids);
    check(error);
    return ((data ?? []) as Record<string, unknown>[]).map((x) =>
      shape(String(x.page_id), String(x.node_id), String(x.video_url), String(x.funnel_id), Number(x.duration_s), String(x.parts), Number(x.updated_at)));
  }
  const ids = new Set(links.filter((l) => l.workspace === ws && l.eventId === eventId).map((l) => l.visitorId));
  return [...rows.values()].filter((r) => r.workspace === ws && ids.has(r.visitorId)).map((r) => shape(r.pageId, r.nodeId, r.videoUrl, r.funnelId, r.duration, r.parts, r.updatedAt));
}

export interface FunnelViewing { visitorId: string; pageId: string; nodeId: string; videoUrl: string; parts: string }
export interface ViewerLead { visitorId: string; eventId: string }

const PAGE = 1000;
const MAX_ROWS = 50_000;

/** Everything watched in one funnel of the current workspace, and which leads those browsers became. */
export async function watchingOfFunnel(funnelId: string): Promise<{ viewings: FunnelViewing[]; links: ViewerLead[] }> {
  const ws = workspace();
  if (remote()) {
    const viewings: FunnelViewing[] = [];
    // Read in pages: the database returns a limited number of rows at a time.
    for (let from = 0; from < MAX_ROWS; from += PAGE) {
      const { data, error } = await db().from(WATCHES).select("visitor_id,page_id,node_id,video_url,parts").eq("workspace", ws).eq("funnel_id", funnelId)
        .order("updated_at", { ascending: false }).range(from, from + PAGE - 1);
      check(error);
      const got = (data ?? []) as Record<string, unknown>[];
      viewings.push(...got.map((x) => ({ visitorId: String(x.visitor_id), pageId: String(x.page_id), nodeId: String(x.node_id), videoUrl: String(x.video_url), parts: String(x.parts) })));
      if (got.length < PAGE) break;
    }
    const ids = [...new Set(viewings.map((v) => v.visitorId))];
    const found: ViewerLead[] = [];
    for (let i = 0; i < ids.length; i += 100) {
      const { data, error } = await db().from(LINKS).select("visitor_id,lead_event_id").eq("workspace", ws).in("visitor_id", ids.slice(i, i + 100));
      check(error);
      found.push(...((data ?? []) as { visitor_id: string; lead_event_id: string }[]).map((l) => ({ visitorId: l.visitor_id, eventId: l.lead_event_id })));
    }
    return { viewings, links: found };
  }
  const viewings = [...rows.values()].filter((r) => r.workspace === ws && r.funnelId === funnelId)
    .map((r) => ({ visitorId: r.visitorId, pageId: r.pageId, nodeId: r.nodeId, videoUrl: r.videoUrl, parts: r.parts }));
  const ids = new Set(viewings.map((v) => v.visitorId));
  return { viewings, links: links.filter((l) => l.workspace === ws && ids.has(l.visitorId)).map((l) => ({ visitorId: l.visitorId, eventId: l.eventId })) };
}

/** A deleted funnel or website takes its watch data with it. Best effort: the age limit removes whatever is left. */
export function forgetWatches(of: { funnelId: string } | { siteId: string }): void {
  const ws = workspace();
  const [column, value] = "funnelId" in of ? ["funnel_id", of.funnelId] : ["site_id", of.siteId];
  if (remote()) {
    void (async () => {
      check((await db().from(WATCHES).delete().eq("workspace", ws).eq(column, value)).error);
      check((await db().from(CLICKS).delete().eq("workspace", ws).eq(column, value)).error);
    })()
      .catch((e) => console.error("[watch] delete failed:", e instanceof Error ? e.message : e));
    return;
  }
  for (const map of [rows, clicks]) for (const [key, r] of map) if (r.workspace === ws && ("funnelId" in of ? r.funnelId : r.siteId) === value) map.delete(key);
}

/** Platform cron: nothing is kept longer than 180 days after it was last touched. */
export async function cleanupWatches(now = Date.now()): Promise<number> {
  const before = now - KEEP_MS;
  if (remote()) {
    const old = await db().from(WATCHES).delete().lt("updated_at", before).select("visitor_id");
    check(old.error);
    check((await db().from(LINKS).delete().lt("linked_at", before)).error);
    check((await db().from(CLICKS).delete().lt("clicked_at", before)).error);
    return (old.data as unknown[] | null)?.length ?? 0;
  }
  let removed = 0;
  for (const [key, r] of rows) if (r.updatedAt < before) { rows.delete(key); removed++; }
  links = links.filter((l) => l.at >= before);
  for (const [key, c] of clicks) if (c.at < before) clicks.delete(key);
  return removed;
}
