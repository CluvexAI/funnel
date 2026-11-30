// Unsaved call notes, one draft per lead, kept per signed-in user in InsForge (see lib/sync/remote-key.ts)
// instead of the browser. Old per-lead localStorage drafts ("cluvex:call-draft:<leadId>") are folded in once.

import { remoteKey } from "@/lib/sync/remote-key";

const LEGACY_PREFIX = "cluvex:call-draft:";
const key = remoteKey("call-drafts", null);
let migrated = false;

function parse(raw: string | null): Record<string, string> {
  if (!raw) return {};
  try {
    const v: unknown = JSON.parse(raw);
    if (!v || typeof v !== "object") return {};
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([, t]) => typeof t === "string" && t)) as Record<string, string>;
  } catch {
    return {};
  }
}

/** Fold old per-lead localStorage drafts into the map, once (they are removed from the browser). */
function migrateLegacy(map: Record<string, string>): boolean {
  if (migrated || typeof window === "undefined") return false;
  migrated = true;
  let changed = false;
  try {
    for (const k of Object.keys(window.localStorage)) {
      if (!k.startsWith(LEGACY_PREFIX)) continue;
      const id = k.slice(LEGACY_PREFIX.length);
      const text = window.localStorage.getItem(k);
      if (id && text && !map[id]) { map[id] = text; changed = true; }
      window.localStorage.removeItem(k);
    }
  } catch { /* storage unavailable */ }
  return changed;
}

export function readDraft(leadId: string): string {
  const map = parse(key.get());
  if (migrateLegacy(map)) key.set(JSON.stringify(map));
  return map[leadId] ?? "";
}

export function writeDraft(leadId: string, text: string): void {
  const map = parse(key.get());
  migrateLegacy(map);
  if (text) map[leadId] = text; else delete map[leadId];
  const next = JSON.stringify(map);
  if (next !== (key.get() ?? "{}")) key.set(next);
}

/** Be told when drafts change on another device. */
export const subscribeDrafts = (cb: () => void): (() => void) => key.subscribe(cb);
