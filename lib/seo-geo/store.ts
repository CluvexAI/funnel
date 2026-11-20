// SEO, AEO and GEO scans, per reseller workspace (ambientDoc). A scan is started and returns at once; the work continues in the background
// and the page polls its progress. A scan that stopped (the server restarted) is marked failed instead of spinning forever.

import { randomBytes } from "node:crypto";
import { contactFromBrandText } from "@/lib/ai-audit/contact";
import { claimSlug, releaseSlug } from "@/lib/slugs/registry";
import { readSync } from "@/lib/sync/store";
import { normalizePublicUrl } from "@/lib/net/safe-fetch";
import { currentWorkspace, ambientDoc, runInWorkspace } from "@/lib/workspace-context";
import { migrateDoc } from "@/components/builder/model";
import { liveHostOf } from "@/lib/link-in-bio/shared";
import { getSite } from "@/lib/websites/store";
import { scanDraft } from "./draft";
import { scanSite } from "./scan";
import type { SeoScan } from "./types";

interface Db { version: 1; scans: SeoScan[] }
const io = ambientDoc("seo-geo-scans", "SEO_GEO_STORE_PATH", "seo-geo-scans.json");
const MAX_SCANS = 50;
const STALE_MS = 6 * 60_000;

const load = (): Db => {
  const raw = io.read() as Partial<Db> | null;
  return { version: 1, scans: Array.isArray(raw?.scans) ? raw!.scans : [] };
};

export const listScans = (): SeoScan[] => load().scans.slice().sort((a, b) => b.createdAt - a.createdAt);
export const countScans = (): number => load().scans.length;

export function getScan(id: string): SeoScan | undefined {
  const s = load().scans.find((x) => x.id === id);
  if (s && s.status === "scanning" && Date.now() - s.createdAt > STALE_MS) return patchScan(id, { status: "failed", stage: "The scan was interrupted. Run it again.", error: "interrupted" }) ?? s;
  return s;
}

/** Synchronous, so two scans finishing together never overwrite each other. */
export function patchScan(id: string, fields: Partial<SeoScan>): SeoScan | undefined {
  const db = load();
  const s = db.scans.find((x) => x.id === id);
  if (!s) return undefined;
  Object.assign(s, fields);
  io.write(db);
  return s;
}

export function deleteScan(id: string): boolean {
  const db = load();
  const before = db.scans.length;
  const gone = db.scans.find((s) => s.id === id);
  if (gone?.slug) releaseSlug("seo-report", gone.slug, currentWorkspace() ?? "");
  db.scans = db.scans.filter((s) => s.id !== id);
  if (db.scans.length === before) return false;
  io.write(db);
  return true;
}

/** The platform's own address, for the preview of a site that has no domain yet. */
const appOrigin = (): string => {
  for (const o of [process.env.APP_ORIGIN, process.env.NEXT_PUBLIC_APP_ORIGIN]) { try { if (o) return new URL(o).origin; } catch { /* next */ } }
  return "https://cluvex.in";
};

/** Looked up by its public share name (the owning workspace is found by the caller). */
export const getScanBySlug = (slug: string): SeoScan | undefined => load().scans.find((s) => s.slug === slug.trim().toLowerCase() && s.status === "ready");

const slugOf = (host: string, id: string): string => {
  const base = host.toLowerCase().replace(/^www\./, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30) || "site";
  return `${base}-${id.slice(-8).toLowerCase().replace(/[^a-z0-9]/g, "x")}`;
};

/** The contact block for a report: company, account holder, website, WhatsApp and phone from Settings, Branding. `person` is used when no contact person is saved. */
export function brandContactFor(ws: string | null, person = ""): NonNullable<SeoScan["contact"]> {
  try { return contactFromBrandText(readSync("agency-brand", null, ws).value, person); } catch { return contactFromBrandText(null, person); }
}

/**
 * Gives a finished scan a public link, copying the reseller's branding contact onto it. Sharing again keeps the same link and refreshes the contact,
 * so details changed in Settings since then reach the link the owner was already sent. `person` is the signed-in account holder's name.
 */
export function shareScan(id: string, person = ""): SeoScan | undefined {
  const s = getScan(id);
  if (!s || s.status !== "ready") return undefined;
  const ws = currentWorkspace();
  const contact = brandContactFor(ws, person);
  if (s.slug) return patchScan(id, { contact });
  const slug = slugOf(s.host, s.id);
  if (!claimSlug("seo-report", slug, ws ?? "").ok) return undefined;
  return patchScan(id, { slug, contact });
}

/** Turns the public link off. The report stays in the reseller's list. */
export function unshareScan(id: string): SeoScan | undefined {
  const s = getScan(id);
  if (!s?.slug) return s;
  releaseSlug("seo-report", s.slug, currentWorkspace() ?? "");
  const db = load();
  const row = db.scans.find((x) => x.id === id);
  if (!row) return undefined;
  delete row.slug;
  io.write(db);
  return row;
}

const hostKey = (url: string): string => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } };

const blank = (): SeoScan["scores"] => ({ geo: null, seo: null, aeo: null, categories: { citability: null, brand: null, eeat: null, technical: null, schema: null, platform: null }, platforms: { googleAio: null, chatgpt: null, perplexity: null, gemini: null, copilot: null } });

let running = 0;
const waiting: (() => void)[] = [];
async function turn<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= 2) await new Promise<void>((go) => waiting.push(go));
  running++;
  try { return await fn(); } finally { running--; waiting.shift()?.(); }
}

/** A draft scan is instant (no network, no model), so it is saved already finished. */
export function saveDraftScan(siteId: string, now = Date.now()): { ok: true; scan: SeoScan } | { ok: false; error: string } {
  const rec = getSite(siteId);
  if (!rec) return { ok: false, error: "That website was not found." };
  const live = liveHostOf({ domain: rec.domain, published: !!rec.published });
  const where = live ? { origin: `https://${live}`, prefix: "" } : { origin: appOrigin(), prefix: `/site/${rec.slug}` };
  const r = scanDraft(migrateDoc(rec.doc) ?? rec.doc, rec.name, where);
  const url = `${where.origin}${where.prefix || "/"}`;
  const db = load();
  const before = db.scans.filter((x) => x.status === "ready" && x.siteId === siteId).sort((a, b) => b.createdAt - a.createdAt)[0];
  const scan: SeoScan = {
    id: `seo_${randomBytes(9).toString("base64url")}`, createdAt: now, status: "ready", percent: 100, stage: "Done", depth: "quick", mode: "draft", siteId, siteRev: rec.rev, url, ...r,
    ...(before ? { previous: { id: before.id, createdAt: before.createdAt, geo: before.scores.geo, seo: before.scores.seo, aeo: before.scores.aeo, checks: before.checks.map((c) => ({ id: c.id, status: c.status })) } } : {}),
  };
  db.scans = [scan, ...db.scans].slice(0, MAX_SCANS);
  io.write(db);
  return { ok: true, scan };
}

export function setAuto(id: string, on: boolean): SeoScan | undefined {
  const s = getScan(id);
  return s && s.status === "ready" && s.mode !== "draft" ? patchScan(id, { auto: on }) : undefined;
}

const MONTH_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_RESCANS_PER_TICK = 5;

/**
 * The monthly re-scan, for scans whose owner turned it on. Run by the platform tick once per workspace: a scan is due when it is 30 days
 * old, has the flag and is the newest for its address. The new scan (a quick one: no model, so no cost to anyone) takes over the flag and
 * is linked to the old one, so the history and the change since last month build themselves. Idempotent: a second pass finds nothing due.
 */
export function runMonthlyRescans(now = Date.now()): { started: number } {
  let started = 0;
  const due = load().scans.filter((s) => s.auto && s.status === "ready" && s.mode !== "draft" && now - s.createdAt >= MONTH_MS);
  for (const old of due.slice(0, MAX_RESCANS_PER_TICK)) {
    const newer = load().scans.some((x) => x.host === old.host && x.createdAt > old.createdAt && x.status !== "failed");
    if (newer) { patchScan(old.id, { auto: false }); continue; }
    const r = startScan(old.url, "quick", old.siteId, now);
    if (r.ok) { patchScan(r.scan.id, { auto: true }); patchScan(old.id, { auto: false }); started++; }
  }
  return { started };
}

export type StartResult = { ok: true; scan: SeoScan } | { ok: false; error: string };

/** Validates the address (public sites only), saves a "scanning" record and starts the scan in the background. */
export function startScan(rawUrl: string, depth: "quick" | "full", siteId?: string, now = Date.now()): StartResult {
  let url: URL;
  try { url = normalizePublicUrl(rawUrl); } catch (e) { return { ok: false, error: e instanceof Error && e.message ? e.message : "That isn't a website address we can check." }; }
  const ws = currentWorkspace();
  const db = load();
  const before = db.scans.filter((s) => s.status === "ready" && hostKey(s.url) === hostKey(url.toString())).sort((a, b) => b.createdAt - a.createdAt)[0];
  const scan: SeoScan = {
    id: `seo_${randomBytes(9).toString("base64url")}`, createdAt: now, status: "scanning", percent: 2, stage: "Starting", depth, url: url.toString(), host: hostKey(url.toString()),
    ...(siteId ? { siteId } : {}), businessType: "other", scores: blank(), checks: [], actions: [], pages: [], passages: { best: [], weakest: [] }, crawlers: [],
    llmsTxt: { present: false, score: 0, issues: [], suggested: "" }, schema: { found: [], missing: [] }, brand: { sameAs: [], wikidata: "not-checked" }, notMeasured: [], summary: "", topOpportunities: [],
    ...(before ? { previous: { id: before.id, createdAt: before.createdAt, geo: before.scores.geo, seo: before.scores.seo, aeo: before.scores.aeo, checks: before.checks.map((c) => ({ id: c.id, status: c.status })) } } : {}),
  };
  db.scans = [scan, ...db.scans].slice(0, MAX_SCANS);
  io.write(db);
  void turn(() => runInWorkspace(ws, () => run(scan.id, url.toString(), depth))).catch(() => runInWorkspace(ws, () => patchScan(scan.id, { status: "failed", stage: "The scan failed. Run it again.", error: "failed" })));
  return { ok: true, scan };
}

async function run(id: string, url: string, depth: "quick" | "full"): Promise<void> {
  try {
    const result = await scanSite(url, depth, (percent, stage) => { patchScan(id, { percent, stage }); });
    patchScan(id, { ...result, status: "ready", percent: 100, stage: "Done" });
  } catch (e) {
    patchScan(id, { status: "failed", stage: "The scan failed. Run it again.", error: e instanceof Error ? e.message.slice(0, 200) : "failed" });
  }
}
