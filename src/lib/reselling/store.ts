// Server side of the Reselling Program database. The whole program (resellers + sponsor tree, clients, commission
// ledger, plans, quotas, signup code) is one InsForge document (`app_documents`, key "reselling") with a revision
// counter, so a stale tab can never overwrite newer data. The browser store (components/reselling/store.ts) edits a
// local copy and saves it here through /api/reselling; the public signup funnel reads it to find who invited whom.

import { docIO } from "@/lib/insforge/doc-store";

export interface ResellingEnvelope { rev: number; doc: Record<string, unknown> | null }

const io = docIO("reselling", "RESELLING_STORE_PATH", "reselling-store.json");
export const MAX_RESELLING_BYTES = 4_000_000;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Does this look like a Reselling database? (The browser store re-sanitises everything on load.) */
export function looksLikeReselling(doc: unknown): doc is Record<string, unknown> {
  return isObject(doc) && doc.version === 1 && Array.isArray(doc.clients) && Array.isArray(doc.ledger) && (doc.resellers === undefined || Array.isArray(doc.resellers));
}

export function readReselling(): ResellingEnvelope {
  const raw = io.read();
  if (isObject(raw) && typeof raw.rev === "number" && "doc" in raw) return { rev: raw.rev, doc: isObject(raw.doc) ? raw.doc : null };
  // Written before revisions existed: the bare database. Treat it as revision 1.
  if (looksLikeReselling(raw)) return { rev: 1, doc: raw };
  return { rev: 0, doc: null };
}

export type WriteResult =
  | { ok: true; rev: number }
  | { ok: false; reason: "conflict"; rev: number; doc: Record<string, unknown> | null }
  | { ok: false; reason: "invalid"; error: string };

/** Save the database (as JSON text) if `baseRev` is still the current revision. */
export function writeReselling(text: unknown, baseRev: number | null, now = Date.now()): WriteResult {
  if (typeof text !== "string") return { ok: false, reason: "invalid", error: "Value must be text." };
  if (Buffer.byteLength(text) > MAX_RESELLING_BYTES) return { ok: false, reason: "invalid", error: "The program data is too large to save." };
  let doc: unknown;
  try { doc = JSON.parse(text); } catch { return { ok: false, reason: "invalid", error: "Value is not valid JSON." }; }
  if (!looksLikeReselling(doc)) return { ok: false, reason: "invalid", error: "That is not a Reselling Program database." };
  const cur = readReselling();
  if ((baseRev ?? 0) !== cur.rev) return { ok: false, reason: "conflict", rev: cur.rev, doc: cur.doc };
  const rev = cur.rev + 1;
  io.write({ version: 1, rev, doc, updatedAt: now });
  return { ok: true, rev };
}

// ─── A reseller's view ──────────────────────────────────────────────────────

type Row = { id: string; sponsorId?: string | null; resellerId?: string; overrides?: { resellerId: string }[] };

/** The slice a reseller may see: themselves and everyone below them, with those clients and the sales they appear in. */
export function networkOf(db: Record<string, unknown>, resellerId: string): Record<string, unknown> {
  const resellers = (Array.isArray(db.resellers) ? db.resellers : []) as Row[];
  const ids = new Set<string>([resellerId]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const r of resellers) if (r.sponsorId && ids.has(r.sponsorId) && !ids.has(r.id)) { ids.add(r.id); grew = true; }
  }
  return {
    ...db,
    resellers: resellers.filter((r) => ids.has(r.id)),
    clients: ((Array.isArray(db.clients) ? db.clients : []) as Row[]).filter((c) => c.resellerId && ids.has(c.resellerId)),
    ledger: ((Array.isArray(db.ledger) ? db.ledger : []) as Row[]).filter((e) => (e.resellerId && ids.has(e.resellerId)) || e.overrides?.some((o) => o.resellerId === resellerId)),
  };
}
