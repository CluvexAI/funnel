// My Logos, per reseller workspace (ambientDoc). Saves are revision-checked, so a stale tab can't overwrite newer work. No public pages.

import { randomBytes } from "node:crypto";
import { ambientDoc } from "@/lib/workspace-context";
import type { LogoBrief, LogoRecord, LogoSpec } from "./types";

interface Db { version: 1; logos: LogoRecord[] }
const io = ambientDoc("logos", "LOGOS_STORE_PATH", "logos-store.json");

const load = (): Db => {
  const raw = io.read() as Partial<Db> | null;
  return { version: 1, logos: Array.isArray(raw?.logos) ? (raw!.logos as LogoRecord[]) : [] };
};
const save = (db: Db) => io.write(db);
const newId = () => `logo_${randomBytes(6).toString("base64url").replace(/[^a-zA-Z0-9]/g, "x")}`;

export const listLogos = (): LogoRecord[] => load().logos.slice().sort((a, b) => b.updatedAt - a.updatedAt);
export const countLogos = (): number => load().logos.length;
export const getLogo = (id: string): LogoRecord | null => load().logos.find((l) => l.id === id) ?? null;

export function createLogo(input: { name: string; brief: LogoBrief; spec: LogoSpec; shortlist: LogoSpec[] }, now = Date.now()): LogoRecord {
  const db = load();
  const rec: LogoRecord = { id: newId(), name: input.name, brief: input.brief, spec: input.spec, shortlist: input.shortlist, rev: 1, createdAt: now, updatedAt: now };
  db.logos.push(rec);
  save(db);
  return rec;
}

export type SaveResult = { ok: true; rev: number } | { ok: false; reason: "missing" | "conflict"; rev?: number };

/** Autosave of the working logo: only if the caller's copy is the latest. */
export function saveSpec(id: string, spec: LogoSpec, baseRev: number, now = Date.now()): SaveResult {
  const db = load();
  const l = db.logos.find((x) => x.id === id);
  if (!l) return { ok: false, reason: "missing" };
  if (baseRev !== l.rev) return { ok: false, reason: "conflict", rev: l.rev };
  l.spec = spec; l.rev += 1; l.updatedAt = now;
  save(db);
  return { ok: true, rev: l.rev };
}

export function updateLogo(id: string, patch: { name?: string; shortlist?: LogoSpec[] }, now = Date.now()): LogoRecord | null {
  const db = load();
  const l = db.logos.find((x) => x.id === id);
  if (!l) return null;
  if (patch.name !== undefined) l.name = patch.name;
  if (patch.shortlist !== undefined) l.shortlist = patch.shortlist;
  l.updatedAt = now;
  save(db);
  return l;
}

export function duplicateLogo(id: string, now = Date.now()): LogoRecord | null {
  const src = getLogo(id);
  return src ? createLogo({ name: `${src.name} copy`.slice(0, 40), brief: JSON.parse(JSON.stringify(src.brief)) as LogoBrief, spec: JSON.parse(JSON.stringify(src.spec)) as LogoSpec, shortlist: [] }, now) : null;
}

export function deleteLogo(id: string): boolean {
  const db = load();
  const n = db.logos.length;
  db.logos = db.logos.filter((x) => x.id !== id);
  if (db.logos.length === n) return false;
  save(db);
  return true;
}
