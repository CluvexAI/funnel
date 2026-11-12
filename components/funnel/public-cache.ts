// Visitors don't have the builder's browser data. When a landing page isn't in the local store, this loads it from
// the server once (GET /api/public/page/<key>) and keeps it in memory.

export interface PublicPage { funnel: unknown | null; builder: unknown | null }

const pages = new Map<string, PublicPage>();
const asked = new Set<string>();
const listeners = new Set<() => void>();

export const getPublicPage = (key: string): PublicPage | undefined => pages.get(key);

/** True once the server has answered for this page (even with "no such page"). */
export const isPublicPageSettled = (key: string): boolean => pages.has(key);

export function requestPublicPage(key: string): void {
  if (typeof window === "undefined" || !key || asked.has(key) || process.env.NODE_ENV === "test") return;
  asked.add(key);
  void fetch(`/api/public/page/${encodeURIComponent(key)}`)
    .then((r) => (r.ok ? (r.json() as Promise<PublicPage>) : null))
    .then((page) => {
      // An error answer still settles the page (nothing published under that name), so the visitor sees the default.
      pages.set(key, { funnel: page?.funnel ?? null, builder: page?.builder ?? null });
      for (const l of [...listeners]) l();
    })
    .catch(() => { asked.delete(key); }); // network hiccup: allow another try
}

export function subscribePublicPages(cb: () => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}
