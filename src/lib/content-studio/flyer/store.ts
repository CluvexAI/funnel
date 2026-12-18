// Flyer Studio persistence: flyer projects and saved offers inside the Content Studio document, every lookup filtered by portalId. Saves are revision-checked, so a
// stale tab cannot overwrite newer work.

import { pushAudit, type CsAuditAction } from "../audit";
import { mutateCsDb, getCsDb, uid } from "../store";
import type { CsDb } from "../types";
import { defaultCampaign, defaultDesign } from "./portal";
import { MAX_FLYERS_PER_PORTAL, MAX_VARIANTS_KEPT, type FlyerCampaign, type FlyerDesign, type FlyerProfile, type FlyerProject, type FlyerQuality, type FlyerSpec, type FlyerVariant, type SavedOffer } from "./types";

export type FlyerResult = { ok: true; project: FlyerProject } | { ok: false; reason: "missing" | "conflict" | "variant" | "limit"; rev?: number };

export const listFlyers = (db: CsDb, portalId: string): FlyerProject[] => db.flyers.filter((f) => f.portalId === portalId).sort((a, b) => b.updatedAt - a.updatedAt);
export const findFlyer = (db: CsDb, id: string, portalId: string): FlyerProject | null => db.flyers.find((f) => f.id === id && f.portalId === portalId) ?? null;
export const readFlyer = (portalId: string, id: string): FlyerProject | null => findFlyer(getCsDb(), id, portalId);

export function createFlyer(portalId: string, input: { name: string; profile: FlyerProfile; campaign?: FlyerCampaign; design?: FlyerDesign }, actor = "user:owner", now = Date.now()): FlyerResult {
  return mutateCsDb((db): FlyerResult => {
    if (listFlyers(db, portalId).length >= MAX_FLYERS_PER_PORTAL) return { ok: false, reason: "limit" };
    const p: FlyerProject = { id: uid("fly"), portalId, name: input.name, profile: input.profile, campaign: input.campaign ?? defaultCampaign(), design: input.design ?? defaultDesign(), status: "draft", variants: [], charged: [], rev: 1, createdAt: now, updatedAt: now };
    db.flyers.push(p);
    pushAudit(db, { portalId, actor, actorType: "user", action: "flyer.created", entity: p.id, after: { name: p.name }, now });
    return { ok: true, project: p };
  });
}

/** One read → change → write. `baseRev` null skips the revision check (server-side changes that never race a user edit). */
export function changeFlyer(portalId: string, id: string, baseRev: number | null, fn: (p: FlyerProject, db: CsDb) => boolean | void, audit?: { action: CsAuditAction; actor?: string; after?: unknown }, now = Date.now()): FlyerResult {
  return mutateCsDb((db): FlyerResult => {
    const p = findFlyer(db, id, portalId);
    if (!p) return { ok: false, reason: "missing" };
    if (baseRev !== null && baseRev !== p.rev) return { ok: false, reason: "conflict", rev: p.rev };
    if (fn(p, db) === false) return { ok: false, reason: "variant" };
    p.rev += 1; p.updatedAt = now;
    if (audit) pushAudit(db, { portalId, actor: audit.actor ?? "user:owner", actorType: "user", action: audit.action, entity: id, after: audit.after, now });
    return { ok: true, project: p };
  });
}

export function deleteFlyer(portalId: string, id: string, now = Date.now()): boolean {
  return mutateCsDb((db) => {
    const n = db.flyers.length;
    db.flyers = db.flyers.filter((f) => !(f.id === id && f.portalId === portalId));
    if (db.flyers.length === n) return false;
    pushAudit(db, { portalId, actor: "user:owner", actorType: "user", action: "flyer.deleted", entity: id, now });
    return true;
  });
}

/** Keeps at most MAX_VARIANTS_KEPT: the oldest ones that are not favourites and not attached go first. */
export function prune(variants: FlyerVariant[], max = MAX_VARIANTS_KEPT): FlyerVariant[] {
  let extra = variants.length - max;
  if (extra <= 0) return variants;
  const drop = new Set<string>();
  for (const v of variants.slice().sort((a, b) => a.createdAt - b.createdAt)) { if (extra <= 0) break; if (!v.favourite && !v.attachedTo) { drop.add(v.id); extra--; } }
  return variants.filter((v) => !drop.has(v.id));
}

export const addVariants = (portalId: string, id: string, add: FlyerVariant[], now = Date.now()) =>
  changeFlyer(portalId, id, null, (p) => { p.variants = prune([...p.variants.filter((v) => !add.some((a) => a.jobKey === v.jobKey && a.id === v.id)), ...add]); p.status = "ready"; delete p.error; delete p.job; }, { action: "flyer.generated", actor: "ai_agent:flyer", after: { added: add.length } }, now);

/** Saves a design the owner edited. The old quality report no longer matches it, so it is cleared. Needs the caller's revision. */
export const saveSpec = (portalId: string, id: string, vid: string, spec: FlyerSpec, baseRev: number, now = Date.now()) =>
  changeFlyer(portalId, id, baseRev, (p) => { const v = p.variants.find((x) => x.id === vid); if (!v) return false; v.spec = spec; delete v.quality; v.exports = []; }, { action: "flyer.updated", after: { variant: vid } }, now);

export const setQuality = (portalId: string, id: string, vid: string, quality: FlyerQuality, spec?: FlyerSpec, now = Date.now()) =>
  changeFlyer(portalId, id, null, (p) => { const v = p.variants.find((x) => x.id === vid); if (!v) return false; v.quality = quality; if (spec) { v.spec = spec; v.exports = []; } }, undefined, now);

export function setFavourite(portalId: string, id: string, vid: string, value: boolean, now = Date.now()) {
  return changeFlyer(portalId, id, null, (p) => { const v = p.variants.find((x) => x.id === vid); if (!v) return false; v.favourite = value; }, undefined, now);
}
export function removeVariant(portalId: string, id: string, vid: string, now = Date.now()) {
  return changeFlyer(portalId, id, null, (p) => { const n = p.variants.length; p.variants = p.variants.filter((x) => x.id !== vid); if (p.variants.length === n) return false; }, { action: "flyer.updated", after: { removed: vid } }, now);
}
export function duplicateVariant(portalId: string, id: string, vid: string, now = Date.now()) {
  return changeFlyer(portalId, id, null, (p) => {
    const v = p.variants.find((x) => x.id === vid);
    if (!v) return false;
    p.variants = prune([...p.variants, { ...(JSON.parse(JSON.stringify(v)) as FlyerVariant), id: uid("fv"), favourite: false, exports: [], attachedTo: undefined, createdAt: now }]);
  }, { action: "flyer.updated", after: { duplicated: vid } }, now);
}

// ── Saved offers ──
export const listOffers = (db: CsDb, portalId: string): SavedOffer[] => db.flyerOffers.filter((o) => o.portalId === portalId).sort((a, b) => b.createdAt - a.createdAt);
export function saveOffer(portalId: string, o: Omit<SavedOffer, "id" | "portalId" | "createdAt">, now = Date.now()): SavedOffer {
  return mutateCsDb((db) => {
    const row: SavedOffer = { ...o, id: uid("off"), portalId, createdAt: now };
    db.flyerOffers.push(row);
    if (listOffers(db, portalId).length > 40) { const keep = new Set(listOffers(db, portalId).slice(0, 40).map((x) => x.id)); db.flyerOffers = db.flyerOffers.filter((x) => x.portalId !== portalId || keep.has(x.id)); }
    return row;
  });
}
export const deleteOffer = (portalId: string, id: string): boolean => mutateCsDb((db) => { const n = db.flyerOffers.length; db.flyerOffers = db.flyerOffers.filter((o) => !(o.id === id && o.portalId === portalId)); return db.flyerOffers.length !== n; });
