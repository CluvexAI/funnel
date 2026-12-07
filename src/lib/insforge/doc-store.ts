// InsForge-backed document store. Every former `.data/*.json` store is one row of `public.app_documents`
// (key, doc jsonb). The store modules keep their synchronous API: reads and writes hit an in-process
// cache that is hydrated once at server start (instrumentation.ts) and written through to InsForge in
// the background (coalesced, serialized, retried).
//
// Single-writer guard: each row carries a `version` (migrations/008). A write only succeeds if the row is still at
// the version this instance last saw. If another instance (or a script) changed it, the write is REFUSED, the row is
// re-read from InsForge, and the discarded local change is logged loudly — nothing is silently overwritten. Until the
// stores move to row-level tables, run exactly one instance.
//
// Falls back to the original JSON files when InsForge is not configured, when the store's *_PATH
// override env var is set (tests, e2e), or when hydration fails — so nothing is ever lost.

import { createAdminClient } from "@insforge/sdk";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

const TABLE = "app_documents";

interface State {
  hydrated: boolean;
  failed: boolean;
  cache: Map<string, unknown>;
  dirty: Map<string, unknown>;
  flushing: Promise<void> | null;
  retry: ReturnType<typeof setTimeout> | null;
  /** Row versions as last seen by this instance (missing = row not created yet). */
  versions: Map<string, number>;
  /** false when migrations/008 hasn't been applied: writes are then unguarded (last write wins). */
  guarded: boolean;
  conflicts: number;
  lastConflict: { key: string; at: number } | null;
}

const g = globalThis as unknown as { __insforgeDocs?: State };
const state: State = (g.__insforgeDocs ??= {
  hydrated: false, failed: false, cache: new Map(), dirty: new Map(), flushing: null, retry: null,
  versions: new Map(), guarded: false, conflicts: 0, lastConflict: null,
});

function configured(): boolean {
  return !!(process.env.INSFORGE_URL && process.env.INSFORGE_API_KEY) && !process.env.VITEST && process.env.NODE_ENV !== "test";
}

function client() {
  return createAdminClient({ baseUrl: process.env.INSFORGE_URL!, apiKey: process.env.INSFORGE_API_KEY! });
}

function legacyFile(envVar: string | undefined, fileName: string): string {
  return (envVar && process.env[envVar]) || path.join(/*turbopackIgnore: true*/ process.cwd(), ".data", fileName);
}

function readFileDoc(file: string): unknown | null {
  try {
    if (!existsSync(/*turbopackIgnore: true*/ file)) return null;
    return JSON.parse(readFileSync(/*turbopackIgnore: true*/ file, "utf8"));
  } catch { return null; }
}

function writeFileDoc(file: string, value: unknown): void {
  mkdirSync(/*turbopackIgnore: true*/ path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  writeFileSync(/*turbopackIgnore: true*/ tmp, JSON.stringify(value));
  renameSync(/*turbopackIgnore: true*/ tmp, file);
}

function isDuplicate(error: { code?: string; message?: string } | null | undefined): boolean {
  return !!error && (error.code === "23505" || /duplicate key|already exists/i.test(error.message ?? ""));
}

/** Another writer got there first: take its version, discard ours, and say so. */
async function resolveConflict(key: string): Promise<void> {
  state.conflicts++;
  state.lastConflict = { key, at: Date.now() };
  const { data } = await client().database.from(TABLE).select("doc,version").eq("key", key);
  const row = (data as { doc: unknown; version: number }[] | null)?.[0];
  if (row) {
    state.cache.set(key, row.doc);
    state.versions.set(key, Number(row.version));
  }
  console.error(
    `[insforge] WRITE REFUSED for "${key}": another server instance or script changed it first. ` +
      `This instance's latest change to "${key}" was discarded and its copy reloaded. Run only ONE instance until the stores move to row-level tables.`,
  );
}

async function flush(): Promise<void> {
  if (state.flushing) return state.flushing;
  state.flushing = (async () => {
    while (state.dirty.size) {
      const batch = [...state.dirty.entries()];
      state.dirty.clear();
      let progress = 0; // entries before this index of the batch are already saved
      const requeue = (from: number, why: unknown) => {
        for (const [key, doc] of batch.slice(from)) if (!state.dirty.has(key)) state.dirty.set(key, doc);
        console.error("[insforge] doc-store write failed, will retry:", why instanceof Error ? why.message : (why as { message?: string })?.message ?? why);
        if (!state.retry) state.retry = setTimeout(() => { state.retry = null; void flush(); }, 5000);
      };
      // A network failure can THROW (not just return an error). Without this catch it became an unhandled rejection:
      // the request answered a blank 500 and the queued changes were dropped, so InsForge never got them.
      try {
        const db = client().database;

        if (!state.guarded) {
          const { error } = await db.from(TABLE).upsert(
            batch.map(([key, doc]) => ({ key, doc, updated_at: new Date().toISOString() })),
            { onConflict: "key" },
          );
          if (error) { requeue(0, error); break; }
          continue;
        }

        for (let i = 0; i < batch.length; i++) {
          progress = i;
          const [key, doc] = batch[i];
          const known = state.versions.get(key);
          const updated_at = new Date().toISOString();
          if (known === undefined) {
            const { error } = await db.from(TABLE).insert([{ key, doc, version: 1, updated_at }]);
            if (!error) { state.versions.set(key, 1); continue; }
            if (isDuplicate(error)) { await resolveConflict(key); continue; }
            requeue(i, error);
            return;
          }
          const { data, error } = await db.from(TABLE).update({ doc, version: known + 1, updated_at }).eq("key", key).eq("version", known).select("key");
          if (error) { requeue(i, error); return; }
          if (!data || (data as unknown[]).length === 0) { await resolveConflict(key); continue; }
          state.versions.set(key, known + 1);
        }
      } catch (e) {
        requeue(progress, e);
        return;
      }
    }
  })().finally(() => { state.flushing = null; });
  return state.flushing;
}

/** Resolves once every pending write has reached InsForge (useful for scripts and graceful shutdown). */
export async function flushDocs(): Promise<void> {
  while (state.dirty.size || state.flushing) {
    await flush();
    if (state.dirty.size && !state.flushing) await new Promise((r) => setTimeout(r, 250));
    if (state.failed) return;
  }
}

/** Load all documents into the cache; import any legacy `.data` file that has no row yet. Idempotent. */
export async function hydrateDocs(): Promise<void> {
  if (state.hydrated || !configured()) return;
  try {
    let res = await client().database.from(TABLE).select("key,doc,version");
    if (res.error && /version/i.test(res.error.message ?? "")) {
      console.warn("[insforge] app_documents has no `version` column — run migrations/008_app_documents_version.sql. Writes are UNGUARDED (last write wins) until then.");
      res = await client().database.from(TABLE).select("key,doc");
      state.guarded = false;
    } else {
      state.guarded = !res.error;
    }
    if (res.error) throw new Error(res.error.message ?? String(res.error));
    for (const row of (res.data ?? []) as { key: string; doc: unknown; version?: number }[]) {
      state.cache.set(row.key, row.doc);
      if (state.guarded) state.versions.set(row.key, Number(row.version ?? 0));
    }
    // One-time import of existing JSON files so switching backends does not drop data.
    const known = [
      ["booking", "booking-store.json"], ["client-portals", "client-portals-store.json"],
      ["content-studio", "content-studio-store.json"], ["courses", "courses-store.json"],
      ["facebook", "facebook-store.json"], ["google", "google-store.json"],
      ["payments", "payments-store.json"], ["twilio-activity", "twilio-activity.json"],
      ["sip-trunks", "sip-trunks-store.json"], ["voice-keys", "voice-keys-store.json"],
      ["webinars", "webinars-store.json"], ["reselling", "reselling-store.json"],
    ] as const;
    for (const [key, name] of known) {
      if (state.cache.has(key)) continue;
      const legacy = readFileDoc(legacyFile(undefined, name));
      if (legacy != null) { state.cache.set(key, legacy); state.dirty.set(key, legacy); }
    }
    state.hydrated = true;
    await flush();
  } catch (e) {
    state.failed = true;
    console.error("[insforge] doc-store hydration failed; falling back to .data JSON files:", e instanceof Error ? e.message : e);
  }
}

/** Re-read one document from InsForge into the cache, so this instance sees changes another instance (or a script) made
 *  since start-up. Pending local writes are flushed first, so nothing of ours is dropped. No-op in file mode; on a
 *  network error the cached copy is kept. Call it before security-sensitive reads (sign-in, password reset). */
export async function refreshDoc(key: string): Promise<void> {
  if (!configured() || !state.hydrated || state.failed) return;
  try {
    if (state.dirty.has(key) || state.flushing) await flushDocs();
    const q = client().database.from(TABLE);
    const { data, error } = state.guarded ? await q.select("doc,version").eq("key", key) : await q.select("doc").eq("key", key);
    if (error) throw new Error(error.message ?? String(error));
    const row = (data as unknown as { doc: unknown; version?: number }[] | null)?.[0];
    if (!row || state.dirty.has(key)) return; // a write landed while we were reading: keep the newer local copy
    state.cache.set(key, row.doc);
    if (state.guarded) state.versions.set(key, Number(row.version ?? 0));
  } catch (e) {
    console.error(`[insforge] refresh of "${key}" failed; using the cached copy:`, e instanceof Error ? e.message : e);
  }
}

export interface DocIO {
  /** Parsed document, or null when it has never been written. */
  read(): unknown | null;
  write(value: unknown): void;
}

/** Create the read/write pair for one store. `envVar` is the store's legacy path override (forces file mode). */
export function docIO(key: string, envVar: string | undefined, fileName: string): DocIO {
  const useRemote = () => configured() && state.hydrated && !state.failed && !(envVar && process.env[envVar]);
  return {
    read() {
      if (useRemote()) return state.cache.has(key) ? structuredClone(state.cache.get(key)) : null;
      return readFileDoc(legacyFile(envVar, fileName));
    },
    write(value) {
      if (useRemote()) {
        const snap = structuredClone(value);
        state.cache.set(key, snap);
        state.dirty.set(key, snap);
        void flush();
        return;
      }
      writeFileDoc(legacyFile(envVar, fileName), value);
    },
  };
}

/** True when `needle` appears in any stored document. Used to tell whether an uploaded file is still referenced. */
export function docsMention(needle: string): boolean {
  for (const doc of state.cache.values()) {
    try { if (JSON.stringify(doc).includes(needle)) return true; } catch { /* unserialisable — ignore */ }
  }
  return false;
}

/** For health checks and the future admin panel: is the single-writer guard on, and has it refused any writes? */
export function docStoreStatus(): { remote: boolean; guarded: boolean; conflicts: number; lastConflict: { key: string; at: number } | null } {
  return { remote: configured() && state.hydrated && !state.failed, guarded: state.guarded, conflicts: state.conflicts, lastConflict: state.lastConflict };
}
