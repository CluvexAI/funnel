import { useSyncExternalStore } from "react";
import { migrateDoc, type FunnelDoc } from "./model";

/**
 * Builder document persistence. Same localStorage + subscribe pattern as
 * components/funnel/storage.ts; documents are keyed by magnet id AND slug so the
 * public /f/[slug] route can read them directly.
 */
const BUILDER_KEY = "cluvex:builder-docs";
const BUILDER_EVENT = "cluvex:builder-docs-updated";

type BuilderStore = Record<string, FunnelDoc>;

let cacheRaw: string | null = null;
let cacheStore: BuilderStore = {};
let cacheReady = false;

function parseStore(raw: string | null): BuilderStore {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    const store: BuilderStore = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      const doc = migrateDoc(value);
      if (doc) store[key] = doc;
    }
    return store;
  } catch {
    return {};
  }
}

function getStore(): BuilderStore {
  if (typeof window === "undefined") return cacheStore;
  const raw = window.localStorage.getItem(BUILDER_KEY);
  if (!cacheReady || raw !== cacheRaw) {
    cacheReady = true;
    cacheRaw = raw;
    cacheStore = parseStore(raw);
  }
  return cacheStore;
}

export function readBuilderDoc(key: string): FunnelDoc | null {
  if (!key) return null;
  return getStore()[key] ?? null;
}

function subscribe(onStoreChange: () => void): () => void {
  const handleStorage = (event: StorageEvent) => {
    if (event.key === BUILDER_KEY || event.key === null) onStoreChange();
  };
  const handleLocal = () => onStoreChange();
  window.addEventListener("storage", handleStorage);
  window.addEventListener(BUILDER_EVENT, handleLocal);
  return () => {
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener(BUILDER_EVENT, handleLocal);
  };
}

export function useBuilderDoc(key: string): FunnelDoc | null {
  return useSyncExternalStore(
    subscribe,
    () => readBuilderDoc(key),
    () => null,
  );
}

export function saveBuilderDoc(keys: string[], doc: FunnelDoc): void {
  if (typeof window === "undefined") return;
  try {
    const store = getStore();
    const next: FunnelDoc = { ...doc, updatedAt: Date.now() };
    const nextRaw = JSON.stringify(next);
    let changed = false;
    for (const key of keys) {
      if (!key) continue;
      if (JSON.stringify(store[key] ?? null) !== nextRaw) {
        store[key] = next;
        changed = true;
      }
    }
    if (!changed) return;
    const raw = JSON.stringify(store);
    window.localStorage.setItem(BUILDER_KEY, raw);
    cacheRaw = raw;
    window.dispatchEvent(new Event(BUILDER_EVENT));
  } catch {
    /* storage unavailable */
  }
}
