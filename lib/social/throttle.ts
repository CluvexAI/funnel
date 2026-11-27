// Social Media app: a small in-memory limit for the calls that cost money or can be guessed at (AI generation, the public invite link).
// It resets when the server restarts, which is fine for a brake; it is not an accounting system.

const hits = new Map<string, number[]>();

/** True when `key` has made `max` calls in the last `windowMs`; otherwise the call is counted. */
export function tooMany(key: string, max: number, windowMs: number, now = Date.now()): boolean {
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) { hits.set(key, recent); return true; }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k);
  return false;
}

export const resetThrottle = (): void => hits.clear();
