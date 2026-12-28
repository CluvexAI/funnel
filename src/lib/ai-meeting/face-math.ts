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
export const jawDrop = (opening: number, faceHeight: number): number => clamp(opening, 0, 1) * faceHeight * 0.045;

/** Where the eyes are on the photo (fractions of its width and height): the point between them, and half the distance between them. */
export interface Eyes { x: number; y: number; gap: number }

/** Eyes the owner has placed, kept to sensible limits; anything unreadable gives null so the estimate from the mouth is used. */
export function cleanEyes(e: unknown): Eyes | null {
  const o = (e && typeof e === "object" ? e : {}) as { x?: unknown; y?: unknown; gap?: unknown };
  const x = Number(o.x), y = Number(o.y), gap = Number(o.gap);
  if (![x, y, gap].every(Number.isFinite)) return null;
  return { x: clamp(x, 0.2, 0.8), y: clamp(y, 0.1, 0.8), gap: clamp(gap, 0.02, 0.2) };
}

/** Where the eyes sit relative to the mouth when the owner has not placed them: a head-and-shoulders portrait has them about a fifth of the picture above the lips. */
export const EYES_ABOVE_MOUTH = 0.22;
/** Half the distance between the eyes as a fraction of the photo's width. */
export const EYE_HALF_GAP = 0.075;

export interface Motion {
  /** Pixels to move the picture sideways / down (on a 1280x720 camera). */
  dx: number; dy: number;
  /** Radians to tilt the head about the neck. */
  rot: number;
  /** 1 = normal size. */
  scale: number;
  /** 0 (eyes open) to 1 (shut). */
  blink: number;
}

/** A steady pseudo-random number from 0 to 1 for a whole number, so blinks come at uneven times but the same on every machine. */
const hash = (n: number): number => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

/** A quick bump that rises and falls once over `len` ms, starting at the beginning of each `every` ms, 0 the rest of the time. */
const bump = (t: number, every: number, len: number, shift = 0): number => { const d = ((t + shift) % every + every) % every; return d < len ? Math.sin((d / len) * Math.PI) : 0; };

/**
 * How the head moves, like a person on camera. At rest it breathes, sways a little and blinks at uneven times. While it speaks the head follows the
 * voice (it moves more when it is louder), turns slightly from side to side, and nods now and then to stress a point. While others speak it still gives
 * a slow, small nod now and then, as a listener does. Pure: the page and the tests share it.
 */
export function faceMotion(t: number, speaking: boolean, level: number): Motion {
  const l = clamp(level, 0, 1);
  const talk = speaking ? 1 : 0;
  const nod = speaking ? bump(t, 3300, 480) + 0.6 * bump(t, 5200, 420, 1700) : 0.55 * bump(t, 6800, 700, 2400);
  const turn = Math.sin(t / 1700) * 0.55 + Math.sin(t / 2900) * 0.45;
  const blinkEvery = 3400, k = Math.floor(t / blinkEvery);
  const since = t - (k * blinkEvery + hash(k) * 2600);
  const blink = since >= 0 && since < 150 ? Math.sin((since / 150) * Math.PI) : 0;
  return {
    dx: 2.4 * Math.sin(t / 2300) + 1.2 * Math.sin(t / 890) + talk * 7 * turn,
    dy: 1.8 * Math.sin(t / 1900) + 1.6 * Math.sin(t / 1400) + talk * l * 3.5 * Math.sin(t / 310) + nod * (speaking ? 9 : 5),
    rot: 0.005 * Math.sin(t / 3100) + talk * 0.014 * turn + nod * 0.012,
    scale: 1 + 0.004 * Math.sin(t / 1400) + talk * l * 0.006,
    blink,
  };
}

export interface MouthParts {
  /** 0 to 1: how much of the upper teeth show. None until the mouth is a little open. */
  upperTeeth: number;
  /** 0 to 1: how much of the lower teeth show. Only when it is open wide. */
  lowerTeeth: number;
  /** 0 to 1: how far the tongue shows (it lifts a little as the mouth opens). */
  tongue: number;
}

/** What is visible inside the mouth for an opening from 0 (shut) to 1 (wide): the upper teeth first, then the tongue, then the lower teeth. */
export function mouthParts(opening: number): MouthParts {
  const o = clamp(opening, 0, 1);
  const ramp = (from: number, to: number): number => clamp((o - from) / (to - from), 0, 1);
  return { upperTeeth: ramp(0.12, 0.4), tongue: ramp(0.18, 0.55), lowerTeeth: ramp(0.55, 0.9) };
}
