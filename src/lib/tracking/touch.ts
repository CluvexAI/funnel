// Pure helpers: clean a browser-supplied touch / attribution before it is stored. Unknown keys are dropped, values are capped.
import { TOUCH_KEYS, type Attribution, type Touch } from "./types";

const clip = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");

export function sanitizeTouch(raw: unknown): Touch {
  const r = (raw ?? {}) as Record<string, unknown>;
  const out: Touch = {};
  for (const k of TOUCH_KEYS) { const v = clip(r[k], k === "landing" || k === "referrer" ? 500 : 200); if (v) (out as Record<string, unknown>)[k] = v; }
  if (typeof r.at === "number" && Number.isFinite(r.at)) out.at = r.at;
  return out;
}

export function sanitizeAttribution(raw: unknown): Attribution | undefined {
  const r = (raw ?? {}) as Record<string, unknown>;
  const first = sanitizeTouch(r.firstTouch), last = sanitizeTouch(r.lastTouch);
  const a: Attribution = {};
  if (Object.keys(first).length) a.firstTouch = first;
  if (Object.keys(last).length) a.lastTouch = last;
  return a.firstTouch || a.lastTouch ? a : undefined;
}
