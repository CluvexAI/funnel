// Browser-side data belongs to whoever used this browser last. Some tools still read leftovers from localStorage (older data that is
// copied up to the server once), so a different account signing in on the same browser must not inherit them: a white-label client
// would otherwise open its fresh workspace and find the reseller's own pages and leads moved into it.

export const OWNER_STAMP = "cluvex.owner";

/** Removes every Cluvex key this browser holds (except the owner stamp). Safe to call anywhere; does nothing on the server. */
export function purgeBrowserData(): void {
  if (typeof window === "undefined") return;
  for (const store of [window.localStorage, window.sessionStorage]) {
    try {
      for (const k of Object.keys(store)) if ((k.startsWith("cluvex:") || k.startsWith("cluvex.")) && k !== OWNER_STAMP) store.removeItem(k);
    } catch { /* storage can be blocked */ }
  }
}

export function setOwner(userId: string): void {
  try { window.localStorage.setItem(OWNER_STAMP, userId); } catch { /* ignore */ }
}
export function ownerOf(): string | null {
  try { return window.localStorage.getItem(OWNER_STAMP); } catch { return null; }
}
