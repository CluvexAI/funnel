// SIP trunks — server-side storage (.data/sip-trunks-store.json, override with SIP_TRUNKS_STORE_PATH).
// The trunk password is write-only: it stays here, the browser only gets `hasPassword` + a ••••last4 hint.

import { ambientDoc } from "@/lib/workspace-context";
import { maskTail } from "./catalog";
import { sanitizeTrunk, type SipTrunk, type SipTrunkView } from "./sip";

interface Db { version: 1; trunks: SipTrunk[] }
const io = ambientDoc("sip-trunks", "SIP_TRUNKS_STORE_PATH", "sip-trunks-store.json");

function read(): Db {
  try {
    const raw = io.read();
    if (raw == null) return { version: 1, trunks: [] };
    const p = raw as Partial<Db>;
    return { version: 1, trunks: Array.isArray(p.trunks) ? p.trunks : [] };
  } catch { return { version: 1, trunks: [] }; }
}

function mutate<T>(fn: (db: Db) => T): T {
  const db = read();
  const before = JSON.stringify(db);
  const r = fn(db);
  if (JSON.stringify(db) !== before) { // no-op writes would make dev recompile in a loop
    io.write(db);
  }
  return r;
}

export function trunkView(t: SipTrunk): SipTrunkView {
  const { password, ...rest } = t;
  return { ...rest, hasPassword: Boolean(password), passwordHint: maskTail(password) };
}

export const listTrunks = (): SipTrunkView[] => read().trunks.slice().sort((a, b) => b.createdAt - a.createdAt).map(trunkView);

const newId = () => `sip_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export type SaveResult = { ok: true; trunk: SipTrunkView } | { ok: false; error: string; status: number };

/** Create (id omitted) or update (id given) a trunk from untrusted input. */
export function saveTrunk(input: unknown, id?: string, now = Date.now()): SaveResult {
  return mutate((db): SaveResult => {
    const existing = id ? db.trunks.find((t) => t.id === id) : undefined;
    if (id && !existing) return { ok: false, error: "SIP trunk not found.", status: 404 };
    const r = sanitizeTrunk(input, existing);
    if (!r.value) return { ok: false, error: r.error ?? "Invalid SIP trunk.", status: 400 };
    if (db.trunks.some((t) => t.id !== id && sameName(t.name, r.value!.name))) return { ok: false, error: `You already have a SIP trunk called “${r.value.name}”. Pick a different name.`, status: 409 };
    if (existing) {
      Object.assign(existing, r.value, { updatedAt: now });
      return { ok: true, trunk: trunkView(existing) };
    }
    const t: SipTrunk = { ...r.value, id: newId(), createdAt: now, updatedAt: now };
    db.trunks.push(t);
    return { ok: true, trunk: trunkView(t) };
  });
}

export function deleteTrunk(id: string): boolean {
  return mutate((db) => { const n = db.trunks.length; db.trunks = db.trunks.filter((t) => t.id !== id); return db.trunks.length < n; });
}
