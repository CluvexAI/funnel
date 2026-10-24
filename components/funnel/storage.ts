import { useSyncExternalStore } from "react";
import { DEFAULT_PAGE_STATE, type PageState } from "./state";

const STORAGE_KEY = "cluvex:funnels";
const LOCAL_UPDATE_EVENT = "cluvex:funnels-updated";

type FunnelStore = Record<string, PageState>;

let cacheRaw: string | null = null;
let cacheStore: FunnelStore = {};
let cacheReady = false;

function parseStore(raw: string | null): FunnelStore {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    const store: FunnelStore = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (value && typeof value === "object") {
        store[key] = { ...DEFAULT_PAGE_STATE, ...(value as Partial<PageState>) };
      }
    }
    return store;
  } catch {
    return {};
  }
}

function getStore(): FunnelStore {
  if (typeof window === "undefined") return cacheStore;
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!cacheReady || raw !== cacheRaw) {
    cacheReady = true;
    cacheRaw = raw;
    cacheStore = parseStore(raw);
  }
  return cacheStore;
}

function readFunnel(key: string): PageState | null {
  if (!key) return null;
  return getStore()[key] ?? null;
}

function subscribe(onStoreChange: () => void): () => void {
  const handleStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) onStoreChange();
  };
  const handleLocal = () => onStoreChange();
  window.addEventListener("storage", handleStorage);
  window.addEventListener(LOCAL_UPDATE_EVENT, handleLocal);
  return () => {
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener(LOCAL_UPDATE_EVENT, handleLocal);
  };
}

export function useFunnel(key: string): PageState | null {
  return useSyncExternalStore(
    subscribe,
    () => readFunnel(key),
    () => null,
  );
}

export function saveFunnel(keys: string[], state: PageState): void {
  if (typeof window === "undefined") return;
  try {
    const store = getStore();
    const nextRaw = JSON.stringify(state);
    let changed = false;
    for (const key of keys) {
      if (!key) continue;
      if (JSON.stringify(store[key] ?? null) !== nextRaw) {
        store[key] = state;
        changed = true;
      }
    }
    if (!changed) return;
    const raw = JSON.stringify(store);
    window.localStorage.setItem(STORAGE_KEY, raw);
    cacheRaw = raw;
    window.dispatchEvent(new Event(LOCAL_UPDATE_EVENT));
  } catch {
    return;
  }
}

const SLUG_MAP_KEY = "cluvex:magnet-slugs";

export function getMagnetSlug(id: string): string | null {
  if (typeof window === "undefined" || !id) return null;
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(SLUG_MAP_KEY) || "{}");
    if (!parsed || typeof parsed !== "object") return null;
    const value = (parsed as Record<string, unknown>)[id];
    return typeof value === "string" && value ? value : null;
  } catch {
    return null;
  }
}

export function setMagnetSlug(id: string, slug: string): void {
  if (typeof window === "undefined" || !id || !slug) return;
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(SLUG_MAP_KEY) || "{}");
    const map: Record<string, string> =
      parsed && typeof parsed === "object" ? { ...(parsed as Record<string, string>) } : {};
    if (map[id] === slug) return;
    map[id] = slug;
    window.localStorage.setItem(SLUG_MAP_KEY, JSON.stringify(map));
  } catch {
    return;
  }
}

const LEADS_KEY = "cluvex:leads";
const LEADS_UPDATE_EVENT = "cluvex:leads-updated";
const MAX_LEADS = 20;

export interface FunnelLead {
  id: string;
  name: string;
  at: number;
}

let leadsCacheRaw: string | null = null;
let leadsCache: FunnelLead[] = [];
let leadsCacheReady = false;
const EMPTY_LEADS: FunnelLead[] = [];

function parseLeads(raw: string | null): FunnelLead[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is FunnelLead =>
        !!item &&
        typeof item === "object" &&
        typeof (item as FunnelLead).name === "string" &&
        typeof (item as FunnelLead).at === "number",
    );
  } catch {
    return [];
  }
}

function getLeads(): FunnelLead[] {
  if (typeof window === "undefined") return leadsCache;
  const raw = window.localStorage.getItem(LEADS_KEY);
  if (!leadsCacheReady || raw !== leadsCacheRaw) {
    leadsCacheReady = true;
    leadsCacheRaw = raw;
    leadsCache = parseLeads(raw);
  }
  return leadsCache;
}

export function recordLead(name: string): void {
  if (typeof window === "undefined" || !name.trim()) return;
  try {
    const leads = getLeads().slice();
    leads.unshift({ id: `l${Date.now()}`, name: name.trim(), at: Date.now() });
    const trimmed = leads.slice(0, MAX_LEADS);
    const raw = JSON.stringify(trimmed);
    window.localStorage.setItem(LEADS_KEY, raw);
    leadsCacheRaw = raw;
    leadsCache = trimmed;
    leadsCacheReady = true;
    window.dispatchEvent(new Event(LEADS_UPDATE_EVENT));
  } catch {
    return;
  }
}

export function useRecentLeads(): FunnelLead[] {
  return useSyncExternalStore(
    (onStoreChange) => {
      const handleLocal = () => onStoreChange();
      const handleStorage = (event: StorageEvent) => {
        if (event.key === LEADS_KEY || event.key === null) onStoreChange();
      };
      window.addEventListener(LEADS_UPDATE_EVENT, handleLocal);
      window.addEventListener("storage", handleStorage);
      return () => {
        window.removeEventListener(LEADS_UPDATE_EVENT, handleLocal);
        window.removeEventListener("storage", handleStorage);
      };
    },
    () => getLeads(),
    () => EMPTY_LEADS,
  );
}

