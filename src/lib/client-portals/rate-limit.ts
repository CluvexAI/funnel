// Tiny in-memory fixed-window limiter for portal routes that hit paid upstreams (resets on server restart).

export function makeLimiter(max: number, windowMs: number) {
  const slots = new Map<string, { count: number; resetAt: number }>();
  return (key: string, now: number = Date.now()): { ok: true } | { ok: false; retryInMs: number } => {
    const cur = slots.get(key);
    const slot = cur && now < cur.resetAt ? cur : { count: 0, resetAt: now + windowMs };
    if (slot.count >= max) return { ok: false, retryInMs: slot.resetAt - now };
    slot.count += 1;
    slots.set(key, slot);
    return { ok: true };
  };
}
