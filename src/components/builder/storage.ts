import { useSyncExternalStore } from "react";
import { remoteKey } from "@/lib/sync/remote-key";
import { getPublicPage, isPublicPageSettled, requestPublicPage, subscribePublicPages } from "@/components/funnel/public-cache";
import { migrateDoc, type FunnelDoc } from "./model";

/**
 * Builder document persistence. Same localStorage + subscribe pattern as
 * components/funnel/storage.ts; documents are keyed by magnet id AND slug so the
 * public /f/[slug] route can read them directly.
 */
const BUILDER_KEY = "cluvex:builder-docs";
const BUILDER_EVENT = "cluvex:builder-docs-updated";

// Stored in InsForge (see lib/sync/remote-key.ts); the old localStorage key is read once to migrate it up.
const builderKey = remoteKey("builder-docs", BUILDER_KEY);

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
  const raw = builderKey.get();
  if (!cacheReady || raw !== cacheRaw) {
    cacheReady = true;
    cacheRaw = raw;
    cacheStore = parseStore(raw);
  }
  return cacheStore;
}

const publicDocs = new Map<string, { source: unknown; doc: FunnelDoc }>();

export function readBuilderDoc(key: string): FunnelDoc | null {
  if (!key) return null;
  const local = getStore()[key];
  if (local) return local;
  // A visitor (not signed in) has no local copy: load the published page from the server.
  if (builderKey.status() === "blocked") {
    requestPublicPage(key);
    const remote = getPublicPage(key)?.builder;
    if (remote) {
      const hit = publicDocs.get(key);
      if (hit && hit.source === remote) return hit.doc;
      const doc = migrateDoc(remote);
      if (doc) {
        publicDocs.set(key, { source: remote, doc });
        return doc;
      }
    }
  }
  return null;
}

function subscribe(onStoreChange: () => void): () => void {
  const handleStorage = (event: StorageEvent) => {
    if (event.key === BUILDER_KEY || event.key === null) onStoreChange();
  };
  const handleLocal = () => onStoreChange();
  window.addEventListener("storage", handleStorage);
  window.addEventListener(BUILDER_EVENT, handleLocal);
  const offRemote = builderKey.subscribe(onStoreChange);
  const offPublic = subscribePublicPages(onStoreChange);
  return () => {
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener(BUILDER_EVENT, handleLocal);
    offRemote();
    offPublic();
  };
}

/** True once we know whether a builder document exists for this page (see useFunnelResolved). */
export function useBuilderResolved(key: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => {
      if (!key) return true;
      if (getStore()[key]) return true;
      const status = builderKey.status();
      if (status === "ready") return true;
      if (status === "blocked") {
        requestPublicPage(key);
        return isPublicPageSettled(key);
      }
      return false;
    },
    () => false,
  );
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
    builderKey.set(raw);
    cacheRaw = raw;
    window.dispatchEvent(new Event(BUILDER_EVENT));
  } catch {
    /* storage unavailable */
  }
}
