// Websites, per reseller workspace (ambientDoc). Each site keeps a working copy (`doc`) that the editor autosaves, and a published
// snapshot (`published`) that is all the public page ever reads. Saves are revision-checked, so a stale tab can't overwrite newer work.

import { randomBytes } from "node:crypto";
import type { FunnelDoc } from "@/components/builder/model";
import { allHosts, syncHostFor, wsKey, type HostEntry, withAliases } from "@/lib/link-in-bio/hosts";
import { domainServes, type BioDomain } from "@/lib/link-in-bio/shared";
import { claimSlug, releaseSlug } from "@/lib/slugs/registry";
import { allWorkspaces, ambientDoc, collectElsewhere, currentWorkspace, runInWorkspace } from "@/lib/workspace-context";
import type { SiteFile } from "./file-types";

export interface WebsiteRecord {
  id: string;
  name: string;
  slug: string;
  source: "blank" | "ai" | "template";
  templateKey?: string;
  doc: FunnelDoc;
  /** Bumped on every save of `doc`. */
  rev: number;
  published: { doc: FunnelDoc; at: number; version: number } | null;
  /** The site's own web address (DNS records or name servers). Same shape and rules as a Link in Bio domain. */
  domain?: BioDomain | null;
  /** Site switches from the Domain tab. Absent = on. They act at once, without publishing. */
  settings?: Partial<SiteSettings>;
  /** The Files tab: uploads, folders and the owner's own llms.txt (missing = the automatic one is served). */
  files?: SiteFile[];
  folders?: string[];
  llms?: string;
  createdAt: number;
  updatedAt: number;
}

export interface SiteSettings { sitemap: boolean; pageViews: boolean }
export const settingsOf = (s: Pick<WebsiteRecord, "settings">): SiteSettings => ({ sitemap: s.settings?.sitemap !== false, pageViews: s.settings?.pageViews !== false });

export interface WebsiteSummary {
  id: string; name: string; slug: string; source: WebsiteRecord["source"]; status: "draft" | "published"; pages: number; createdAt: number; updatedAt: number; publishedAt: number | null; rev: number;
  /** The connected domain, and whether it is serving the site right now. */
  domain: BioDomain | null; domainLive: boolean;
  settings: SiteSettings;
}

interface Db { version: 1; sites: WebsiteRecord[] }
const io = ambientDoc("websites", "WEBSITES_STORE_PATH", "websites-store.json");

const load = (): Db => {
  const raw = io.read() as Partial<Db> | null;
  return { version: 1, sites: Array.isArray(raw?.sites) ? (raw!.sites as WebsiteRecord[]) : [] };
};
const save = (db: Db) => io.write(db);

export const slugify = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "site";
const newId = () => `site_${randomBytes(6).toString("base64url").replace(/[^a-zA-Z0-9]/g, "x")}`;

export const summaryOf = (s: WebsiteRecord, now = Date.now()): WebsiteSummary => ({
  id: s.id, name: s.name, slug: s.slug, source: s.source, status: s.published ? "published" : "draft", pages: s.doc.pages.length, createdAt: s.createdAt, updatedAt: s.updatedAt, publishedAt: s.published?.at ?? null, rev: s.rev,
  settings: settingsOf(s), domain: s.domain ?? null, domainLive: !!s.domain && domainServes(s.domain, !!s.published, now),
});

// ─── Host index (custom domains) ────────────────────────────────────────────

/** What the proxy needs to know about this site's domain. Only a proven domain is ever in the index. */
export const hostEntryOf = (ws: string | null, s: WebsiteRecord): HostEntry | null =>
  s.domain && s.domain.status !== "pending"
    ? { ws: wsKey(ws), pageId: s.id, slug: s.slug, published: !!s.published, status: s.domain.status, ssl: s.domain.ssl, suspended: s.domain.suspended, lapsedAt: s.domain.lapsedAt, kind: "site", pages: s.published ? s.published.doc.pages.filter((p) => p.id !== s.published!.doc.startPageId).map((p) => p.slug) : [] }
    : null;
const syncHost = (s: WebsiteRecord | { id: string; domain?: BioDomain | null }, removed = false): void => {
  const full = "doc" in s ? (s as WebsiteRecord) : null;
  syncHostFor(currentWorkspace(), s.id, s.domain, !removed && full ? hostEntryOf(currentWorkspace(), full) : null);
};

/** Every proven website domain across all workspaces, for rebuilding the host index. */
export function siteHostEntries(): Record<string, HostEntry> {
  const out: Record<string, HostEntry> = {};
  for (const ws of allWorkspaces()) {
    runInWorkspace(ws, () => {
      for (const s of load().sites) {
        const e = hostEntryOf(ws, s);
        if (e && s.domain) for (const [k, row] of Object.entries(withAliases(e, s.domain))) if (!row.alias || !out[k]) out[k] = row;
      }
    });
  }
  return out;
}
export const countSiteDomains = (): number => load().sites.filter((s) => s.domain).length;
export const hostIndexHas = (host: string): boolean => Object.prototype.hasOwnProperty.call(allHosts(), host);

/** Saves (or clears) the site's domain and keeps the host index in step. */
export function saveSiteDomain(id: string, domain: BioDomain | null, now = Date.now()): WebsiteRecord | null {
  const db = load();
  const s = db.sites.find((x) => x.id === id);
  if (!s) return null;
  s.domain = domain;
  s.updatedAt = now;
  save(db);
  syncHost(s);
  return s;
}

export const listSites = (): WebsiteSummary[] => load().sites.map(summaryOf).sort((a, b) => b.updatedAt - a.updatedAt);
export const countSites = (): number => load().sites.length;
/** The full records of the current workspace (for upkeep jobs; the owner's list uses `listSites`). */
export const listSiteRecords = (): WebsiteRecord[] => load().sites;
export const getSite = (id: string): WebsiteRecord | null => load().sites.find((s) => s.id === id) ?? null;
export const getSiteBySlug = (slug: string): WebsiteRecord | null => load().sites.find((s) => s.slug === slug) ?? null;

/** A free public name: claimed in the shared registry (reseller workspaces), and clear of the agency's own sites. */
function claimFreeSlug(base: string): string {
  const ws = currentWorkspace();
  const takenByAgency = (s: string) => ws !== null && collectElsewhere(() => load().sites.filter((x) => x.slug === s), ws).length > 0;
  for (let i = 1; i < 200; i++) {
    const cand = i === 1 ? base : `${base}-${i}`;
    if (takenByAgency(cand)) continue;
    if (load().sites.some((s) => s.slug === cand)) continue;
    if (ws === null) return cand;
    if (claimSlug("website", cand, ws).ok) return cand;
  }
  return `${base}-${randomBytes(3).toString("hex")}`;
}

export function createSite(input: { name: string; doc: FunnelDoc; source: WebsiteRecord["source"]; templateKey?: string }, now = Date.now()): WebsiteRecord {
  const db = load();
  const id = newId();
  const slug = claimFreeSlug(slugify(input.name));
  const rec: WebsiteRecord = { id, name: input.name, slug, source: input.source, templateKey: input.templateKey, doc: { ...input.doc, id, title: input.name }, rev: 1, published: null, createdAt: now, updatedAt: now };
  db.sites.push(rec);
  save(db);
  return rec;
}

export type SaveResult = { ok: true; rev: number } | { ok: false; reason: "missing" | "conflict"; rev?: number };

/** Autosave: only if the caller's copy is the latest. */
export function saveDoc(id: string, doc: FunnelDoc, baseRev: number, now = Date.now()): SaveResult {
  const db = load();
  const s = db.sites.find((x) => x.id === id);
  if (!s) return { ok: false, reason: "missing" };
  if (baseRev !== s.rev) return { ok: false, reason: "conflict", rev: s.rev };
  s.doc = { ...doc, id: s.id, title: doc.title || s.name };
  s.rev += 1;
  s.updatedAt = now;
  save(db);
  return { ok: true, rev: s.rev };
}

/**
 * A small settings change made outside the editor: applied to the draft and, so it works without publishing other edits, to the live
 * copy too. `change` gets each copy's document and returns the new one (or the same one to leave it).
 */
export function patchSiteDocs(id: string, change: (doc: FunnelDoc) => FunnelDoc, now = Date.now()): WebsiteRecord | null {
  const db = load();
  const s = db.sites.find((x) => x.id === id);
  if (!s) return null;
  const draft = change(s.doc);
  const live = s.published ? change(s.published.doc) : null;
  if (draft === s.doc && (!s.published || live === s.published.doc)) return s;
  s.doc = draft;
  if (s.published && live) s.published = { ...s.published, doc: live };
  s.rev += 1;
  s.updatedAt = now;
  save(db);
  return s;
}

/** The pipeline this website's forms file leads into. Set on the live copy too, so it works without publishing other edits. */
export function setSitePipeline(id: string, pipelineId: string | null, now = Date.now()): WebsiteRecord | null {
  const db = load();
  const s = db.sites.find((x) => x.id === id);
  if (!s) return null;
  if (s.doc.pipelineId === pipelineId && (!s.published || s.published.doc.pipelineId === pipelineId)) return s;
  s.doc = { ...s.doc, pipelineId };
  if (s.published) s.published = { ...s.published, doc: { ...s.published.doc, pipelineId } };
  s.rev += 1;
  s.updatedAt = now;
  save(db);
  return s;
}

export function setSiteSettings(id: string, patch: Partial<SiteSettings>): WebsiteRecord | null {
  const db = load();
  const s = db.sites.find((x) => x.id === id);
  if (!s) return null;
  s.settings = { ...s.settings, ...patch };
  save(db);
  return s;
}

export function updateSite(id: string, patch: Partial<Pick<WebsiteRecord, "files" | "folders" | "llms">>): WebsiteRecord | null {
  const db = load();
  const s = db.sites.find((x) => x.id === id);
  if (!s) return null;
  Object.assign(s, patch);
  save(db);
  return s;
}

export function renameSite(id: string, name: string, now = Date.now()): WebsiteRecord | null {
  const db = load();
  const s = db.sites.find((x) => x.id === id);
  if (!s) return null;
  s.name = name; s.doc = { ...s.doc, title: name }; s.updatedAt = now;
  save(db);
  return s;
}

/** Publish: copies the working document into the snapshot the public page serves. */
export function publishSite(id: string, now = Date.now()): WebsiteRecord | null {
  const db = load();
  const s = db.sites.find((x) => x.id === id);
  if (!s) return null;
  s.published = { doc: s.doc, at: now, version: (s.published?.version ?? 0) + 1 };
  s.updatedAt = now;
  save(db);
  syncHost(s);
  return s;
}
export function unpublishSite(id: string, now = Date.now()): WebsiteRecord | null {
  const db = load();
  const s = db.sites.find((x) => x.id === id);
  if (!s) return null;
  s.published = null; s.updatedAt = now;
  save(db);
  syncHost(s);
  return s;
}

export function duplicateSite(id: string, now = Date.now()): WebsiteRecord | null {
  const src = getSite(id);
  if (!src) return null;
  // A copy never inherits the domain: a domain belongs to one site.
  const copy = createSite({ name: `${src.name} copy`, doc: JSON.parse(JSON.stringify(src.doc)) as FunnelDoc, source: src.source, templateKey: src.templateKey }, now);
  return copy;
}

export function deleteSite(id: string): boolean {
  const db = load();
  const s = db.sites.find((x) => x.id === id);
  if (!s) return false;
  db.sites = db.sites.filter((x) => x.id !== id);
  save(db);
  syncHost({ id: s.id }, true);
  const ws = currentWorkspace();
  if (ws) releaseSlug("website", s.slug, ws);
  return true;
}
