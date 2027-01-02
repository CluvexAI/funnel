// Funnels, per reseller workspace (ambientDoc). A funnel belongs to one website and points at its pages by id. Saves are revision-checked,
// like websites, so a stale tab can't overwrite newer work.

import { randomBytes } from "node:crypto";
import { claimSlug, ownerOf, releaseSlug } from "@/lib/slugs/registry";
import { ambientDoc, collectElsewhere, currentWorkspace } from "@/lib/workspace-context";
import { emptyCampaign, type Campaign } from "./campaign";
import type { AdSettings } from "./ads";
import { removeFunnelDestinations } from "@/lib/tracking/store";
import { emptyGraph, type FunnelGraph } from "./graph";
import { forgetWatches } from "./watch-store";

export interface SiteFunnel {
  id: string;
  siteId: string;
  name: string;
  graph: FunnelGraph;
  rev: number;
  campaign?: Campaign;
  /** Record how much of each uploaded video visitors of this funnel watch. Off unless switched on. */
  trackVideo?: boolean;
  /** Facebook Pixel loaded on this funnel's pages. "" = none; unset = whatever the old block in the site's code says. */
  pixelId?: string;
  /** Google tag, which events to report and whether to ask first. */
  ads?: AdSettings;
  /** The map the public link follows. Editing the canvas changes nothing for visitors until the next publish. */
  published?: { graph: FunnelGraph; at: number } | null;
  createdAt: number;
  updatedAt: number;
}

export const MAX_FUNNELS = 100;

interface Db { version: 1; funnels: SiteFunnel[] }
const io = ambientDoc("website-funnels", "WEBSITE_FUNNELS_STORE_PATH", "website-funnels-store.json");

const load = (): Db => {
  const raw = io.read() as Partial<Db> | null;
  return { version: 1, funnels: Array.isArray(raw?.funnels) ? (raw!.funnels as SiteFunnel[]) : [] };
};
const save = (db: Db) => io.write(db);

export const listFunnels = (): SiteFunnel[] => [...load().funnels].sort((a, b) => b.updatedAt - a.updatedAt);
export const countFunnels = (): number => load().funnels.length;
export const getFunnel = (id: string): SiteFunnel | null => load().funnels.find((f) => f.id === id) ?? null;

export function createFunnel(name: string, siteId: string, now = Date.now()): SiteFunnel {
  const db = load();
  const funnel: SiteFunnel = { id: `fnl_${randomBytes(8).toString("hex")}`, siteId, name, graph: emptyGraph(), rev: 1, createdAt: now, updatedAt: now };
  db.funnels.push(funnel);
  save(db);
  return funnel;
}

export type FunnelSave = { ok: true; rev: number } | { ok: false; reason: "missing" | "conflict" };

export function saveGraph(id: string, graph: FunnelGraph, baseRev: number, now = Date.now()): FunnelSave {
  const db = load();
  const f = db.funnels.find((x) => x.id === id);
  if (!f) return { ok: false, reason: "missing" };
  if (f.rev !== baseRev) return { ok: false, reason: "conflict" };
  f.graph = graph;
  f.rev += 1;
  f.updatedAt = now;
  save(db);
  return { ok: true, rev: f.rev };
}

export function renameFunnel(id: string, name: string, now = Date.now()): SiteFunnel | null {
  const db = load();
  const f = db.funnels.find((x) => x.id === id);
  if (!f) return null;
  f.name = name;
  f.updatedAt = now;
  save(db);
  return f;
}

// ─── Campaign link and publishing ───────────────────────────────────────────

const LINK = "funnel-link";
const release = (f: SiteFunnel | undefined) => {
  const ws = currentWorkspace();
  if (ws !== null && f?.campaign?.slug) releaseSlug(LINK, f.campaign.slug, ws);
};

export const campaignOf = (f: SiteFunnel): Campaign => f.campaign ?? emptyCampaign();
export const getFunnelByLink = (slug: string): SiteFunnel | null => load().funnels.find((f) => f.campaign?.slug === slug) ?? null;
export const funnelsOfSite = (siteId: string): SiteFunnel[] => load().funnels.filter((f) => f.siteId === siteId);

/** A link name is unique across all workspaces: the public address carries nothing else to tell funnels apart. */
export function linkIsFree(slug: string, funnelId: string): boolean {
  if (load().funnels.some((f) => f.id !== funnelId && f.campaign?.slug === slug)) return false;
  const ws = currentWorkspace();
  if (ws === null) return ownerOf(LINK, slug) === undefined;
  if (collectElsewhere(() => load().funnels.filter((f) => f.campaign?.slug === slug), ws).length) return false;
  const owner = ownerOf(LINK, slug);
  return owner === undefined || owner === ws;
}

export function saveCampaign(id: string, campaign: Campaign, now = Date.now()): { ok: true } | { ok: false; reason: "missing" | "taken" } {
  const db = load();
  const f = db.funnels.find((x) => x.id === id);
  if (!f) return { ok: false, reason: "missing" };
  const changed = f.campaign?.slug !== campaign.slug;
  if (changed) {
    const ws = currentWorkspace();
    if (!linkIsFree(campaign.slug, id) || (ws !== null && !claimSlug(LINK, campaign.slug, ws).ok)) return { ok: false, reason: "taken" };
    release(f);
  }
  f.campaign = campaign;
  f.updatedAt = now;
  save(db);
  return { ok: true };
}

export function setPublished(id: string, published: SiteFunnel["published"], now = Date.now()): SiteFunnel | null {
  const db = load();
  const f = db.funnels.find((x) => x.id === id);
  if (!f) return null;
  f.published = published;
  f.updatedAt = now;
  save(db);
  return f;
}

export function setTrackVideo(id: string, on: boolean, now = Date.now()): void {
  const db = load();
  const f = db.funnels.find((x) => x.id === id);
  if (!f || !!f.trackVideo === on) return;
  f.trackVideo = on;
  f.updatedAt = now;
  save(db);
}

export function setPixelId(id: string, pixelId: string, now = Date.now()): void {
  const db = load();
  const f = db.funnels.find((x) => x.id === id);
  if (!f || f.pixelId === pixelId) return;
  f.pixelId = pixelId;
  f.updatedAt = now;
  save(db);
}

export function setAds(id: string, ads: AdSettings, now = Date.now()): void {
  const db = load();
  const f = db.funnels.find((x) => x.id === id);
  if (!f) return;
  f.ads = ads;
  f.updatedAt = now;
  save(db);
}

export function deleteFunnel(id: string): boolean {
  const db = load();
  const left = db.funnels.filter((x) => x.id !== id);
  if (left.length === db.funnels.length) return false;
  release(db.funnels.find((x) => x.id === id));
  save({ ...db, funnels: left });
  forgetWatches({ funnelId: id });
  removeFunnelDestinations(id);
  return true;
}

/** A deleted website takes its funnels with it. */
export function deleteFunnelsForSite(siteId: string): void {
  const db = load();
  const left = db.funnels.filter((x) => x.siteId !== siteId);
  for (const f of db.funnels) if (f.siteId === siteId) removeFunnelDestinations(f.id);
  db.funnels.filter((x) => x.siteId === siteId).forEach(release);
  forgetWatches({ siteId });
  if (left.length !== db.funnels.length) save({ ...db, funnels: left });
}
