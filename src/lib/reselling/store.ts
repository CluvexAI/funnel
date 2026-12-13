// Server side of the Reselling Program database. The whole program (resellers + sponsor tree, clients, commission
// ledger, plans, quotas, signup code) is one InsForge document (`app_documents`, key "reselling") with a revision
// counter, so a stale tab can never overwrite newer data. The browser store (components/reselling/store.ts) edits a
// local copy and saves it here through /api/reselling; the public signup funnel reads it to find who invited whom.

import { randomBytes } from "node:crypto";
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

type Row = {
  id: string; name?: string; contact?: string; code?: string; sponsorId?: string | null;
  status?: string; trialEndsAt?: number | null; expiresAt?: number | null;
  resellerId?: string; overrides?: { resellerId: string }[];
};

/** Every reseller id in `resellerId`'s network: themselves and everyone below them (cycle-safe). */
export function networkIds(resellers: readonly Row[], resellerId: string): Set<string> {
  const ids = new Set<string>([resellerId]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const r of resellers) if (r.sponsorId && ids.has(r.sponsorId) && !ids.has(r.id)) { ids.add(r.id); grew = true; }
  }
  return ids;
}

/** The slice a reseller may see: themselves and everyone below them, with those clients and the sales they appear in. */
export function networkOf(db: Record<string, unknown>, resellerId: string): Record<string, unknown> {
  const resellers = (Array.isArray(db.resellers) ? db.resellers : []) as Row[];
  const ids = networkIds(resellers, resellerId);
  return {
    ...db,
    resellers: resellers.filter((r) => ids.has(r.id)),
    clients: ((Array.isArray(db.clients) ? db.clients : []) as Row[]).filter((c) => c.resellerId && ids.has(c.resellerId)),
    ledger: ((Array.isArray(db.ledger) ? db.ledger : []) as Row[]).filter((e) => (e.resellerId && ids.has(e.resellerId)) || e.overrides?.some((o) => o.resellerId === resellerId)),
  };
}

const TRIAL_MS = 15 * 86_400_000;

function uniqueResellerCode(resellers: readonly Row[], wanted: string): string {
  const clean = wanted.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32);
  let code = clean || randomBytes(4).toString("hex");
  while (resellers.some((r) => typeof r.code === "string" && r.code.toLowerCase() === code)) {
    code = `${clean || "r"}-${randomBytes(2).toString("hex")}`;
  }
  return code;
}

export type AppointActor = { kind: "admin" } | { kind: "reseller"; resellerId: string };
export type AppointResult =
  | { ok: true; reseller: Record<string, unknown>; rev: number; doc: Record<string, unknown> }
  | { ok: false; status: number; error: string };

/**
 * Appoints a new reseller on the server. When the caller is a Partner (`kind === "reseller"`),
 * the new reseller is placed strictly under the Partner (or a reseller in their downline) on a 15-day trial
 * with default plan terms; the Partner can never attach someone top-level under admin or outside their network.
 */
export function appointReseller(
  input: { name?: unknown; contact?: unknown; sponsorId?: unknown },
  actor: AppointActor,
  now = Date.now(),
): AppointResult {
  const name = (typeof input.name === "string" ? input.name : "").replace(/\s+/g, " ").trim().slice(0, 100);
  if (!name) return { ok: false, status: 400, error: "Enter a reseller name." };
  const contact = (typeof input.contact === "string" ? input.contact : "").replace(/\s+/g, " ").trim().slice(0, 200);
  const requestedSponsor = typeof input.sponsorId === "string" ? input.sponsorId.trim() : "";

  for (let attempt = 0; attempt < 3; attempt++) {
    const cur = readReselling();
    const doc: Record<string, unknown> | null = cur.doc
      ? { ...cur.doc }
      : actor.kind === "admin"
        ? { version: 1, clients: [], ledger: [], resellers: [] }
        : null;
    if (!doc) return { ok: false, status: 403, error: "This account is not linked to a reseller in the program." };

    const resellers = (Array.isArray(doc.resellers) ? doc.resellers : []) as Row[];
    let sponsorId: string | null = null;
    if (actor.kind === "reseller") {
      const self = resellers.find((r) => r.id === actor.resellerId);
      if (!self) return { ok: false, status: 403, error: "Your reseller account was not found in the program." };
      const trialEnded = self.status === "trial" && typeof self.trialEndsAt === "number" && now >= self.trialEndsAt;
      const activeEnded = self.status === "active" && typeof self.expiresAt === "number" && now >= self.expiresAt;
      if ((self.status !== "active" && self.status !== "trial") || trialEnded || activeEnded) {
        return { ok: false, status: 403, error: "Your reseller account is not active." };
      }
      const allowed = networkIds(resellers, actor.resellerId);
      if (requestedSponsor && !allowed.has(requestedSponsor)) {
        return { ok: false, status: 403, error: "You can only appoint resellers under your own network." };
      }
      sponsorId = requestedSponsor || actor.resellerId;
    } else {
      if (requestedSponsor && !resellers.some((r) => r.id === requestedSponsor)) {
        return { ok: false, status: 400, error: "Pick a valid sponsor." };
      }
      sponsorId = requestedSponsor || null;
    }

    const created: Record<string, unknown> = {
      id: `rs-${now.toString(36)}${randomBytes(4).toString("hex")}`,
      name,
      contact,
      sponsorId,
      inviteName: "",
      code: uniqueResellerCode(resellers, name),
      status: actor.kind === "reseller" ? "trial" : "active",
      trialEndsAt: actor.kind === "reseller" ? now + TRIAL_MS : null,
      expiresAt: null,
      suspendedFrom: null,
      terms: { resellerKeep: null, sponsorOverrides: [0, 0] },
      createdAt: now,
    };

    const nextDoc = { ...doc, resellers: [...resellers, created] };
    const written = writeReselling(JSON.stringify(nextDoc), cur.rev, now);
    if (written.ok) return { ok: true, reseller: created, rev: written.rev, doc: nextDoc };
    if (written.reason !== "conflict") return { ok: false, status: 400, error: written.error };
  }
  return { ok: false, status: 409, error: "Could not save right now. Please try again." };
}
