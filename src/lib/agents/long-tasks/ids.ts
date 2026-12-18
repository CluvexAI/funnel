// Unique ids for long tasks. One kind of id for each thing that must never be mixed up:
//   job_…  a job in the queue          att_…  one attempt by one worker at that job (the first try, a retry, a takeover after a stop)
//   cmp_…  the completion of a job: issued once, when the job succeeds, and never again
//   evt_…  an application event waiting for an agent     wke_…  one wake-up of an agent (heartbeat, schedule, event)
// An id is a prefix and a 26-character ULID: 48 bits of time (so ids sort by when they were made) and 80 bits from the operating system's secure random
// source (so two ids made at the same moment, on any server, do not collide). Several ids made in the same millisecond still go up in order.
// Server only.

import { randomBytes } from "node:crypto";

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // Crockford base32: no I, L, O, U, so an id read aloud or copied by hand is not misread
export type IdKind = "job" | "att" | "cmp" | "evt" | "wke" | "ntf" | "msg";
const PREFIX: Record<IdKind, string> = { job: "job", att: "att", cmp: "cmp", evt: "evt", wke: "wke", ntf: "ntf", msg: "msg" };
const SHAPE = /^(job|att|cmp|evt|wke|ntf|msg)_[0-9A-HJKMNP-TV-Z]{26}$/;

let lastTime = -1;
let lastRandom: number[] = [];

const encodeTime = (ms: number): string => {
  let out = "";
  for (let i = 0; i < 10; i++) { out = ALPHABET[ms % 32] + out; ms = Math.floor(ms / 32); }
  return out;
};

/** 16 random 5-bit digits (80 bits). In the same millisecond as the last id, the previous digits plus one, so the order is kept and a repeat is impossible. */
function randomDigits(now: number): number[] {
  if (now === lastTime && lastRandom.length === 16) {
    const next = [...lastRandom];
    for (let i = 15; i >= 0; i--) { if (next[i] < 31) { next[i]++; break; } next[i] = 0; }
    lastRandom = next;
    return next;
  }
  const bytes = randomBytes(16);
  lastTime = now;
  lastRandom = Array.from(bytes, (b) => b & 31);
  return lastRandom;
}

/** A new id of this kind. `taken` lets the caller refuse an id it already has (it never happens in practice; it is a guard, not a plan). */
export function newId(kind: IdKind, now: number = Date.now(), taken?: (id: string) => boolean): string {
  for (let tries = 0; tries < 8; tries++) {
    const id = `${PREFIX[kind]}_${encodeTime(Math.max(0, Math.floor(now)))}${randomDigits(Math.max(0, Math.floor(now))).map((d) => ALPHABET[d]).join("")}`;
    if (!taken?.(id)) return id;
    lastTime = -1; // taken: start from fresh random digits
  }
  throw new Error("Could not make a unique id.");
}

export const isId = (v: unknown, kind?: IdKind): v is string => typeof v === "string" && SHAPE.test(v) && (!kind || v.startsWith(`${PREFIX[kind]}_`));

/** When an id was made, from the id itself. Null for an id of another shape (for example a job made before these ids existed). */
export function idTime(id: string): number | null {
  if (!SHAPE.test(id)) return null;
  let ms = 0;
  for (const ch of id.slice(4, 14)) ms = ms * 32 + ALPHABET.indexOf(ch);
  return ms;
}
