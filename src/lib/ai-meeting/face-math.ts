// AI Meeting animated face: the maths that turns the loudness of the voice into how far the mouth opens. Pure, so the browser page and the tests share it.

export interface Mouth { x: number; y: number }
/** Where the mouth sits on the photo, as a fraction of its width and height, when the owner has not placed it. A head-and-shoulders portrait has it a little below two thirds of the way down. */
export const DEFAULT_MOUTH: Mouth = { x: 0.5, y: 0.66 };

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** A mouth position kept to the middle of the picture; anything unreadable gives the default. */
export function cleanMouth(m: unknown): Mouth {
  const o = (m && typeof m === "object" ? m : {}) as { x?: unknown; y?: unknown };
  const x = Number(o.x), y = Number(o.y);
  return { x: Number.isFinite(x) ? clamp(x, 0.2, 0.8) : DEFAULT_MOUTH.x, y: Number.isFinite(y) ? clamp(y, 0.15, 0.92) : DEFAULT_MOUTH.y };
}

/** How loud the voice is right now (0 to 1) from browser time-domain samples (bytes centred on 128). Quiet room noise counts as silence. */
export function levelFromSamples(samples: ArrayLike<number>): number {
  const n = samples.length;
  if (!n) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) { const v = (samples[i] - 128) / 128; sum += v * v; }
  const rms = Math.sqrt(sum / n);
  return clamp((rms - 0.02) * 5, 0, 1);
}

/** The mouth opens quickly and closes a little slower, so it follows syllables without flickering. `dtMs` is the time since the last frame. */
export function nextOpening(prev: number, level: number, dtMs: number): number {
  const tau = level > prev ? 40 : 120;
  return clamp(prev + (clamp(level, 0, 1) - prev) * (1 - Math.exp(-Math.max(0, dtMs) / tau)), 0, 1);
}

/** How far the lower face drops, in pixels, for an opening, on a picture `faceHeight` pixels tall. Small on purpose: a big drop looks like a puppet. */
export const jawDrop = (opening: number, faceHeight: number): number => clamp(opening, 0, 1) * faceHeight * 0.035;
