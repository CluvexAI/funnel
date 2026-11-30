// Leads saved from a search to audit later (AI Audit page). Per workspace, like the audits themselves.

import { randomBytes } from "node:crypto";
import { ambientDoc } from "@/lib/workspace-context";

export interface SavedLead {
  id: string;
  savedAt: number;
  /** The Maps place, so saving the same business twice is a no-op. */
  placeId: string;
  name: string;
  website: string;
  phone: string;
  city: string;
  category: string;
  address: string;
  email: string;
  rating: number | null;
  reviews: number | null;
  mapsUrl: string;
  thumbnail: string;
  /** Set once an audit has been run for it. */
  auditId: string | null;
}

interface SavedDb { version: 1; leads: SavedLead[] }

const io = ambientDoc("ai-audit-saved", "AI_AUDIT_SAVED_STORE_PATH", "ai-audit-saved-store.json");
export const MAX_SAVED = 500;

function load(): SavedDb {
  const raw = io.read() as Partial<SavedDb> | null;
  return { version: 1, leads: Array.isArray(raw?.leads) ? raw!.leads : [] };
}

export const listSaved = (): SavedLead[] => load().leads.slice().sort((a, b) => b.savedAt - a.savedAt);
export const getSaved = (id: string): SavedLead | undefined => load().leads.find((l) => l.id === id);

const s = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const httpOnly = (v: string) => (/^https?:\/\//i.test(v) ? v : "");

/** Save found businesses. Returns how many were new, how many were already saved, and how many did not fit. */
export function saveLeads(input: unknown[], now = Date.now()): { added: number; existing: number; skipped: number } {
  const db = load();
  const known = new Set(db.leads.map((l) => l.placeId));
  let added = 0, existing = 0, skipped = 0;
  for (const raw of input.slice(0, 100)) {
    const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const placeId = s(b.placeId, 200);
    const name = s(b.name, 120);
    if (!placeId || !name) { skipped++; continue; }
    if (known.has(placeId)) { existing++; continue; }
    if (db.leads.length >= MAX_SAVED) { skipped++; continue; }
    known.add(placeId);
    db.leads.push({
      id: randomBytes(8).toString("hex"), savedAt: now, placeId, name,
      website: httpOnly(s(b.website, 300)), phone: s(b.phone, 40), city: s(b.city, 80), category: s(b.category, 80), address: s(b.address, 300),
      email: s(b.email, 120), rating: n(b.rating), reviews: n(b.reviews), mapsUrl: httpOnly(s(b.mapsUrl, 500)), thumbnail: httpOnly(s(b.thumbnail, 600)), auditId: null,
    });
    added++;
  }
  if (added) io.write(db);
  return { added, existing, skipped };
}

export function removeSaved(ids: string[]): number {
  const db = load();
  const drop = new Set(ids);
  const before = db.leads.length;
  db.leads = db.leads.filter((l) => !drop.has(l.id));
  if (db.leads.length !== before) io.write(db);
  return before - db.leads.length;
}

export function markAudited(id: string, auditId: string): void {
  const db = load();
  const lead = db.leads.find((l) => l.id === id);
  if (!lead) return;
  lead.auditId = auditId;
  io.write(db);
}
