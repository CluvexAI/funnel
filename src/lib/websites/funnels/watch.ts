// What "watched" means. A video is cut into 100 parts; a part counts once the moment in its middle has actually played, so skipping over it
// adds nothing and watching it again adds nothing more. Pure functions: the player in the browser and the server share them.

export const PARTS = 100;
export const MAX_DURATION_S = 6 * 3600;
const MAX_RANGES = 200;

/** [from, to] in seconds of video. */
export type Range = [number, number];

/** Only well-formed stretches inside the video; anything else a browser sends is dropped. */
export function cleanRanges(raw: unknown, duration: number): Range[] {
  if (!Array.isArray(raw) || !(duration > 0)) return [];
  return raw.slice(0, MAX_RANGES).flatMap((r): Range[] => {
    if (!Array.isArray(r)) return [];
    const [from, to] = r as unknown[];
    if (typeof from !== "number" || typeof to !== "number" || !Number.isFinite(from) || !Number.isFinite(to)) return [];
    // A second of slack: players round the length differently from the last position they report.
    if (from < 0 || to <= from || to > duration + 1) return [];
    return [[from, Math.min(to, duration)]];
  });
}

/** The 100 parts as a string of 0s and 1s, ready for a bit(100) column. */
export function partsOf(ranges: readonly Range[], duration: number): string {
  let out = "";
  for (let i = 0; i < PARTS; i++) {
    const middle = ((i + 0.5) * duration) / PARTS;
    out += ranges.some(([from, to]) => from <= middle && middle <= to) ? "1" : "0";
  }
  return out;
}

export const mergeParts = (a: string, b: string): string => Array.from({ length: PARTS }, (_, i) => (a[i] === "1" || b[i] === "1" ? "1" : "0")).join("");
export const percentOf = (parts: string): number => Math.round((parts.split("1").length - 1) * (100 / PARTS));

/** Turns a player's position reports into the stretches that really played. A jump (a seek) starts a new stretch instead of filling the gap. */
export function rangeTracker() {
  let ranges: Range[] = [];
  let last: number | null = null;
  let open = false;
  return {
    tick(time: number, rate = 1) {
      const step = last === null ? 0 : time - last;
      if (step > 0 && step <= 1.5 * Math.max(rate, 1)) {
        if (open) ranges[ranges.length - 1][1] = time;
        else { ranges.push([last!, time]); open = true; }
      } else if (step !== 0) open = false;
      last = time;
    },
    /** An embedded player is first seen a moment after it starts: count that opening moment from the beginning. */
    begin(time: number): void {
      if (last !== null || !(time > 0 && time <= 3)) return;
      ranges.push([0, time]);
      open = true;
      last = time;
    },
    /** The player is about to jump: forget where it was. */
    cut(): void { last = null; open = false; },
    seconds: (): number => ranges.reduce((sum, [from, to]) => sum + (to - from), 0),
    /** Hands over what has played since the last call, and carries on from the same position. */
    take(): Range[] {
      const out = ranges;
      ranges = [];
      open = false;
      return out;
    },
  };
}
