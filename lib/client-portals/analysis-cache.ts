// Client Portals — the 360° analysis the wizard just ran is remembered for a few minutes (keyed by the create
// request's idempotency key), so launching the portal reuses it instead of researching the business twice.

import type { BusinessProfile } from "./business-profile";

const TTL_MS = 10 * 60_000;
const g = globalThis as unknown as { __portalAnalysis?: Map<string, { at: number; profile: BusinessProfile }> };
const cache = (g.__portalAnalysis ??= new Map());

export function rememberAnalysis(key: string, profile: BusinessProfile, now = Date.now()): void {
  for (const [k, v] of cache) if (now - v.at > TTL_MS) cache.delete(k);
  cache.set(key, { at: now, profile });
}

export function takeAnalysis(key: string, now = Date.now()): BusinessProfile | null {
  const hit = cache.get(key);
  cache.delete(key);
  return hit && now - hit.at <= TTL_MS ? hit.profile : null;
}
