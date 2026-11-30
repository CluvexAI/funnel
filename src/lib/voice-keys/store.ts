// AI Voice Agent → API Keys: server-side storage (.data/voice-keys-store.json, override with VOICE_KEYS_STORE_PATH).
// Secrets are write-only: they live here and are only ever read by server code that calls the provider —
// the browser gets a ••••last4 hint, never the key.

import { ambientDoc } from "@/lib/workspace-context";
import { KEY_PROVIDERS, maskTail, providerById, type KeyStatus } from "./catalog";

export interface StoredKey { values: Record<string, string>; savedAt: number; lastTest: { ok: boolean | null; message: string; at: number } | null }
interface Db { version: 1; keys: Record<string, StoredKey> }

const io = ambientDoc("voice-keys", "VOICE_KEYS_STORE_PATH", "voice-keys-store.json");

function read(): Db {
  try {
    const raw = io.read();
    if (raw == null) return { version: 1, keys: {} };
    const p = raw as Partial<Db>;
    const keys: Record<string, StoredKey> = {};
    for (const [id, k] of Object.entries(p.keys ?? {})) if (providerById(id) && k && typeof k === "object" && k.values) keys[id] = k;
    return { version: 1, keys };
  } catch { return { version: 1, keys: {} }; }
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

export const getStored = (id: string): StoredKey | null => read().keys[id] ?? null;

export function saveKey(id: string, values: Record<string, string>, now = Date.now()): void {
  mutate((db) => { db.keys[id] = { values, savedAt: now, lastTest: null }; });
}

export function removeKey(id: string): boolean {
  return mutate((db) => { const had = id in db.keys; delete db.keys[id]; return had; });
}

export function recordTest(id: string, ok: boolean | null, message: string, now = Date.now()): void {
  mutate((db) => { if (db.keys[id]) db.keys[id].lastTest = { ok, message, at: now }; });
}

function statusOf(id: string, k: StoredKey | undefined): KeyStatus {
  const p = providerById(id)!;
  const fields: KeyStatus["fields"] = {};
  for (const f of p.fields) {
    const v = k?.values[f.key] ?? "";
    fields[f.key] = { hasValue: Boolean(v), hint: f.secret ? (f.kind === "json" ? (v ? "••••(saved)" : "") : maskTail(v)) : "", value: f.secret ? "" : v };
  }
  return { id, connected: Boolean(k), savedAt: k?.savedAt ?? 0, fields, lastTest: k?.lastTest ?? null };
}

/** Every provider's status for the browser — secrets masked. */
export function listStatuses(): Record<string, KeyStatus> {
  const db = read();
  return Object.fromEntries(KEY_PROVIDERS.map((p) => [p.id, statusOf(p.id, db.keys[p.id])]));
}

export const statusFor = (id: string): KeyStatus => statusOf(id, read().keys[id]);
