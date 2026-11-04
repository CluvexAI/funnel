// AI Ads Portal — tamper-evident action log (plan §8.2 audit, §11 ad_action_log):
// append-only hash chain. Pure functions only.

import type { ActionLogEntry } from "./types";

const GENESIS = "0000000000000000000000000000000000000000000000000000000000000000";

/** Deterministic FNV-1a style digest — enough to detect tampering in a client-side demo log. */
export function digest(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i++) {
    h1 = Math.imul(h1 ^ input.charCodeAt(i), 0x01000193);
    h2 = Math.imul(h2 + input.charCodeAt(i), 0x85ebca6b);
  }
  const a = (h1 >>> 0).toString(16).padStart(8, "0");
  const b = (h2 >>> 0).toString(16).padStart(8, "0");
  return (a + b + a.split("").reverse().join("") + b.split("").reverse().join("")).slice(0, 64);
}

export function entryHash(prevHash: string, entry: Omit<ActionLogEntry, "hash" | "prevHash">): string {
  // `undone` is derived display state — the undo itself is recorded as its own append-only
  // "action.undo" entry, so it stays outside the hashed payload and cannot break the chain.
  const payload = JSON.stringify([
    prevHash,
    entry.id,
    entry.accountId,
    entry.actorType,
    entry.actorId,
    entry.actionType,
    entry.entityRef,
    entry.before,
    entry.after,
    entry.inverse,
    entry.riskTier,
    entry.idempotencyKey,
    entry.createdAt,
  ]);
  return digest(payload);
}

export function chainEntry(
  prev: ActionLogEntry | null,
  entry: Omit<ActionLogEntry, "hash" | "prevHash">,
): ActionLogEntry {
  const prevHash = prev ? prev.hash : GENESIS;
  return { ...entry, prevHash, hash: entryHash(prevHash, entry) };
}

export interface ChainVerdict {
  ok: boolean;
  checked: number;
  brokenAt: string | null;
}

/** Re-walk the chain and confirm every hash still matches its content (plan §18.12). */
export function verifyChain(entries: ActionLogEntry[]): ChainVerdict {
  let prevHash = GENESIS;
  let checked = 0;
  for (const e of entries) {
    checked++;
    if (e.prevHash !== prevHash) return { ok: false, checked, brokenAt: e.id };
    const expected = entryHash(e.prevHash, e);
    if (expected !== e.hash) return { ok: false, checked, brokenAt: e.id };
    prevHash = e.hash;
  }
  return { ok: true, checked, brokenAt: null };
}

export const GENESIS_HASH = GENESIS;
