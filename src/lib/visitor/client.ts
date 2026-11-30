// Browser helper for /api/visitor: the replacement for localStorage on public pages.
//
//   const v = await visitorGet("fav:course1", "cluvex:fav:course1");  // 2nd arg = old localStorage key to migrate
//   visitorSet("fav:course1", "1");                                    // null deletes
//   visitorId();                                                       // stable anonymous id (after the first get)
//
// Reads in the same tick are batched into one request. Under test, or if the request fails, it behaves like an
// empty store; everything kept here is a convenience, never the only copy of something important.

const cache = new Map<string, string | null>();
let publicId: string | null = null;
type Waiter = { resolve: (v: string | null) => void; legacy?: string };
let queue = new Map<string, Waiter[]>();
let scheduled = false;

const live = (): boolean => typeof window !== "undefined" && process.env.NODE_ENV !== "test";

/** Stable anonymous id for this browser (analytics "unique visitors"); "anon" until the first request completes. */
export const visitorId = (): string => publicId ?? "anon";

function readLegacy(key?: string): string | null {
  if (!key || typeof window === "undefined") return null;
  try { return window.localStorage.getItem(key); } catch { return null; }
}
function dropLegacy(key?: string): void {
  if (!key) return;
  try { window.localStorage.removeItem(key); } catch { /* ignore */ }
}

async function flush(): Promise<void> {
  const batch = queue;
  queue = new Map();
  scheduled = false;
  const keys = [...batch.keys()];
  let values: Record<string, string> = {};
  let ok = false;
  try {
    const res = await fetch(`/api/visitor?keys=${encodeURIComponent(keys.join(","))}`, { cache: "no-store" });
    if (res.ok) {
      const r = (await res.json()) as { id?: string; values?: Record<string, string> };
      if (typeof r.id === "string") publicId = r.id;
      values = r.values ?? {};
      ok = true;
    }
  } catch { /* offline: resolve as empty, don't cache */ }
  for (const [key, waiters] of batch) {
    let value: string | null = key in values ? values[key] : null;
    if (ok) cache.set(key, value);
    for (const w of waiters) {
      // One-time migration: an old localStorage value moves to the server the first time it is asked for.
      if (value === null && w.legacy) {
        const old = readLegacy(w.legacy);
        if (old !== null) {
          value = old;
          cache.set(key, old);
          void visitorSet(key, old).then(() => dropLegacy(w.legacy));
        }
      }
      w.resolve(value);
    }
  }
}

export function visitorGet(key: string, legacyKey?: string): Promise<string | null> {
  if (!live()) return Promise.resolve(cache.get(key) ?? null);
  if (cache.has(key)) return Promise.resolve(cache.get(key) ?? null);
  return new Promise((resolve) => {
    const list = queue.get(key) ?? [];
    list.push({ resolve, legacy: legacyKey });
    queue.set(key, list);
    if (!scheduled) { scheduled = true; setTimeout(() => { void flush(); }, 0); }
  });
}

export async function visitorSet(key: string, value: string | null): Promise<boolean> {
  cache.set(key, value);
  if (!live()) return true;
  try {
    const res = await fetch("/api/visitor", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key, value }),
      keepalive: true,
    });
    if (res.ok) {
      const r = (await res.json()) as { id?: string };
      if (typeof r.id === "string") publicId = r.id;
    }
    return res.ok;
  } catch {
    return false;
  }
}

/** Resolves to the anonymous id once the server has identified this browser. */
export async function visitorIdReady(): Promise<string> {
  if (!publicId && live()) await visitorGet("exit:__id__").catch(() => null);
  return visitorId();
}
