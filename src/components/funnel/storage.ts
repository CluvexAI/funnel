import { useEffect, useState, useSyncExternalStore } from "react";
import { remoteKey } from "@/lib/sync/remote-key";
import { getPublicPage, isPublicPageSettled, requestPublicPage, subscribePublicPages } from "./public-cache";
import { DEFAULT_PAGE_STATE, type PageState } from "./state";

const STORAGE_KEY = "cluvex:funnels";
const LOCAL_UPDATE_EVENT = "cluvex:funnels-updated";

// Stored in InsForge (see lib/sync/remote-key.ts); the old localStorage key is read once to migrate it up.
const funnelsKey = remoteKey("funnels", STORAGE_KEY);
const slugKey = remoteKey("magnet-slugs", "cluvex:magnet-slugs");

/** Raw saved-pages JSON, for the few modules that only need to know which pages exist. */
export const getFunnelsRaw = (): string | null => funnelsKey.get();

/** Be told when the saved pages change on another tab / device. */
export const subscribeFunnels = (cb: () => void): (() => void) => funnelsKey.subscribe(cb);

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
  const raw = funnelsKey.get();
  if (!cacheReady || raw !== cacheRaw) {
    cacheReady = true;
    cacheRaw = raw;
    cacheStore = parseStore(raw);
  }
  return cacheStore;
}

const publicStates = new Map<string, { source: unknown; state: PageState }>();

function readFunnel(key: string): PageState | null {
  if (!key) return null;
  const local = getStore()[key];
  if (local) return local;
  // A visitor (not signed in) has no local copy: load the published page from the server.
  if (funnelsKey.status() === "blocked") {
    requestPublicPage(key);
    const remote = getPublicPage(key)?.funnel;
    if (remote && typeof remote === "object") {
      const hit = publicStates.get(key);
      if (hit && hit.source === remote) return hit.state;
      const state = { ...DEFAULT_PAGE_STATE, ...(remote as Partial<PageState>) };
      publicStates.set(key, { source: remote, state });
      return state;
    }
  }
  return null;
}

function subscribe(onStoreChange: () => void): () => void {
  const handleStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) onStoreChange();
  };
  const handleLocal = () => onStoreChange();
  window.addEventListener("storage", handleStorage);
  window.addEventListener(LOCAL_UPDATE_EVENT, handleLocal);
  const offRemote = funnelsKey.subscribe(onStoreChange);
  const offPublic = subscribePublicPages(onStoreChange);
  return () => {
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener(LOCAL_UPDATE_EVENT, handleLocal);
    offRemote();
    offPublic();
  };
}

export function useFunnel(key: string): PageState | null {
  return useSyncExternalStore(
    subscribe,
    () => readFunnel(key),
    () => null,
  );
}

/**
 * True once we know whether a saved copy of this page exists: a local copy is there, the account's pages have
 * finished loading, or (for a visitor) the server answered. Until then a caller should show nothing, not the
 * preset default, so the page does not flash a different design before the real one.
 */
export function useFunnelResolved(key: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => {
      if (!key) return true;
      if (getStore()[key]) return true;
      const status = funnelsKey.status();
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

/** Why the server last refused a funnel save (null when it did not). */
export const funnelSaveError = (): string | null => funnelsKey.lastError();

/** Remove page keys from the local store (e.g. a page name another workspace already owns). */
export function dropFunnelKeys(keys: string[]): void {
  if (typeof window === "undefined") return;
  const store = { ...getStore() };
  let changed = false;
  for (const k of keys) if (k in store) { delete store[k]; changed = true; }
  if (!changed) return;
  const raw = JSON.stringify(store);
  funnelsKey.set(raw);
  cacheRaw = raw;
  cacheStore = store; // keep the parsed copy in step, or the next save would bring the dropped keys back
  window.dispatchEvent(new Event(LOCAL_UPDATE_EVENT));
}

/** Save now and wait until the server has the latest copy. */
export async function saveFunnelNow(keys: string[], state: PageState): Promise<boolean> {
  saveFunnel(keys, state);
  const res = await funnelsKey.flush();
  return res.ok;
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
    funnelsKey.set(raw);
    cacheRaw = raw;
    window.dispatchEvent(new Event(LOCAL_UPDATE_EVENT));
  } catch {
    return;
  }
}

// ─── Lead-magnet list (created + deleted) ─────────────────────────────────────

export interface MagnetRecord {
  id: string;
  title: string;
  slug: string;
  status: "published" | "draft" | "unpublished";
  templateKey: string;
  createdAt: string;
}

const LIST_KEY = "cluvex:magnet-list";

function readList(): { created: MagnetRecord[]; deleted: string[] } {
  if (typeof window === "undefined") return { created: [], deleted: [] };
  try {
    const raw = JSON.parse(window.localStorage.getItem(LIST_KEY) || "{}") as { created?: MagnetRecord[]; deleted?: string[] };
    return { created: Array.isArray(raw.created) ? raw.created : [], deleted: Array.isArray(raw.deleted) ? raw.deleted : [] };
  } catch {
    return { created: [], deleted: [] };
  }
}

function writeList(list: { created: MagnetRecord[]; deleted: string[] }): void {
  try { window.localStorage.setItem(LIST_KEY, JSON.stringify(list)); } catch { /* storage unavailable */ }
}

export const readMagnetList = readList;

export function addMagnetRecord(rec: MagnetRecord): void {
  const list = readList();
  list.created = [rec, ...list.created.filter((m) => m.id !== rec.id)];
  list.deleted = list.deleted.filter((id) => id !== rec.id);
  writeList(list);
}

/** Delete a lead magnet: hide it from the list and remove its saved page. Lead data lives in the CRM and is kept. */
export function deleteMagnet(id: string, slug: string): void {
  const list = readList();
  list.created = list.created.filter((m) => m.id !== id);
  if (!list.deleted.includes(id)) list.deleted.push(id);
  writeList(list);
  dropFunnelKeys([id, slug].filter(Boolean));
}

/** Keep the lead-magnet list in step when its public URL name changes (the editor's "Edit URL"). */
export function renameMagnetRecordSlug(id: string, slug: string): void {
  const list = readList();
  if (!list.created.some((m) => m.id === id)) return;
  list.created = list.created.map((m) => (m.id === id ? { ...m, slug } : m));
  writeList(list);
}

export function getMagnetSlug(id: string): string | null {
  if (typeof window === "undefined" || !id) return null;
  try {
    const parsed: unknown = JSON.parse(slugKey.get() || "{}");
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
    const parsed: unknown = JSON.parse(slugKey.get() || "{}");
    const map: Record<string, string> =
      parsed && typeof parsed === "object" ? { ...(parsed as Record<string, string>) } : {};
    if (map[id] === slug) return;
    map[id] = slug;
    slugKey.set(JSON.stringify(map));
  } catch {
    return;
  }
}

export interface FunnelLead {
  id: string;
  name: string;
  at: number;
}

const EMPTY_LEADS: FunnelLead[] = [];

/**
 * The "recent signups" ticker is real data now: the server records a masked name ("Asha K.") whenever a lead is
 * captured from a page (see lib/crm/recent.ts), so there is nothing to record in the browser any more.
 */
export function recordLead(name: string): void {
  void name;
}

/** "/f/free-guide" -> "free-guide": the key signups are stored under. Empty for console / unknown pages. */
function pageKeyFromPath(path: string): string {
  const parts = path.split("/").filter(Boolean);
  return parts[0] === "f" && parts[1] ? parts[1] : "";
}

/** Masked recent signups for the landing page being viewed (refreshed every minute). */
export function useRecentLeads(): FunnelLead[] {
  const [leads, setLeads] = useState<FunnelLead[]>(EMPTY_LEADS);
  useEffect(() => {
    if (process.env.NODE_ENV === "test") return;
    const key = pageKeyFromPath(window.location.pathname);
    if (!key) return;
    let alive = true;
    const load = () =>
      fetch(`/api/public/recent-leads?key=${encodeURIComponent(key)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { leads?: FunnelLead[] } | null) => { if (alive && d?.leads) setLeads(d.leads); })
        .catch(() => { /* keep what we have */ });
    void load();
    const timer = window.setInterval(load, 60_000);
    return () => { alive = false; window.clearInterval(timer); };
  }, []);
  return leads;
}
