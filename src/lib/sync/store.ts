// Server side of the browser "synced keys": small JSON documents the console used to keep in localStorage
// (landing-page drafts, builder pages, AI Ads data, UI preferences, agency logo, ...). Each is one InsForge
// document (`app_documents`, key "sync-<name>") holding the raw text the browser store used to keep, plus a
// revision for optimistic locking (a stale tab can never overwrite newer data).

import { docIO } from "@/lib/insforge/doc-store";
import { claimSlug, ownerOf, releaseSlug, RESERVED_SLUGS } from "@/lib/slugs/registry";
import { resellerWorkspaces, safeWs, type WorkspaceId } from "@/lib/workspace";

export interface SyncSpec {
  /** Max size of the stored text. */
  maxBytes: number;
  /** One document per signed-in user (UI preferences) instead of one shared by the agency. */
  perUser?: boolean;
  /** One document per reseller workspace (the agency keeps the original). Resellers may use these. */
  perWorkspace?: boolean;
}

export const SYNC_DOCS: Record<string, SyncSpec> = {
  funnels: { maxBytes: 6_000_000, perWorkspace: true },
  "magnet-slugs": { maxBytes: 200_000, perWorkspace: true },
  "builder-docs": { maxBytes: 8_000_000, perWorkspace: true },
  "builder-installs": { maxBytes: 300_000, perWorkspace: true },
  "ai-ads": { maxBytes: 6_000_000, perWorkspace: true },
  "ai-ads-onboarded": { maxBytes: 5_000, perUser: true },
  "ai-ads-account": { maxBytes: 5_000, perUser: true },
  "agency-logo": { maxBytes: 3_200_000, perWorkspace: true },
  "agency-brand": { maxBytes: 5_000, perWorkspace: true },
  "call-drafts": { maxBytes: 1_000_000, perUser: true },
  ui: { maxBytes: 100_000, perUser: true },
};

export interface SyncEnvelope { version: 1; rev: number; value: string | null; updatedAt: number }

const safe = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, "_");

function io(name: string, userId: string | null, ws: WorkspaceId = null) {
  const spec = SYNC_DOCS[name];
  const suffix = (spec?.perUser ? `-${safe(userId ?? "anon")}` : "") + (spec?.perWorkspace && ws ? `-ws_${safeWs(ws)}` : "");
  // The env var gives tests (and throw-away servers) their own file, like every other store.
  // Env var names allow only letters, digits and underscores: SYNC_PATH_BUILDER_DOCS, SYNC_PATH_UI_U1, ...
  const envName = `SYNC_PATH_${name}${suffix}`.replace(/[^A-Za-z0-9]/g, "_").toUpperCase();
  return docIO(`sync-${name}${suffix}`, envName, `sync-${safe(name)}${suffix}.json`);
}

/** Is this page key already published by a different workspace (the agency is the `null` workspace)? */
function pageOwnedElsewhere(key: string, ws: string): boolean {
  const w = workspaceOfPage(key);
  return w !== undefined && w !== ws;
}

/** Keys (page ids / slugs) of a stored page map. */
function keysOf(text: string | null): string[] {
  try {
    const m = JSON.parse(text ?? "{}") as unknown;
    return m && typeof m === "object" && !Array.isArray(m) ? Object.keys(m as object).slice(0, 5000) : [];
  } catch { return []; }
}

export const isSyncName = (name: string): boolean => Object.prototype.hasOwnProperty.call(SYNC_DOCS, name);

export function readSync(name: string, userId: string | null = null, ws: WorkspaceId = null): SyncEnvelope {
  const raw = io(name, userId, ws).read() as Partial<SyncEnvelope> | null;
  if (!raw || typeof raw.rev !== "number") return { version: 1, rev: 0, value: null, updatedAt: 0 };
  return { version: 1, rev: raw.rev, value: typeof raw.value === "string" ? raw.value : null, updatedAt: raw.updatedAt ?? 0 };
}

export type SyncWrite =
  | { ok: true; rev: number }
  | { ok: false; reason: "conflict"; rev: number; value: string | null }
  | { ok: false; reason: "invalid" | "unknown"; error: string };

export function writeSync(name: string, value: unknown, baseRev: number | null, userId: string | null = null, now = Date.now(), ws: WorkspaceId = null): SyncWrite {
  const spec = SYNC_DOCS[name];
  if (!spec) return { ok: false, reason: "unknown", error: "Unknown document." };
  if (typeof value !== "string") return { ok: false, reason: "invalid", error: "Value must be text." };
  if (Buffer.byteLength(value) > spec.maxBytes) return { ok: false, reason: "invalid", error: "That is too large to save." };
  const cur = readSync(name, userId, ws);
  if ((baseRev ?? 0) !== cur.rev) return { ok: false, reason: "conflict", rev: cur.rev, value: cur.value };
  // A reseller's pages need public names nobody else has (the agency's pages always win; see lib/slugs/registry.ts).
  const pageKeys = ws && (name === "funnels" || name === "builder-docs") ? keysOf(value) : null;
  if (ws && pageKeys) {
    const taken = pageKeys.filter((k) => RESERVED_SLUGS.has(k.toLowerCase()) || (ownerOf("page", k) ?? ws) !== ws || pageOwnedElsewhere(k, ws));
    if (taken.length === 1) return { ok: false, reason: "invalid", error: `The page name "${taken[0]}" is already used or reserved. Choose another.` };
    // Name every refused key at once so the editor can fix them all in one retry.
    if (taken.length > 1) return { ok: false, reason: "invalid", error: `The page names ${taken.slice(0, 10).map((k) => `"${k}"`).join(", ")} are already used or reserved. Choose another.` };
  }
  const rev = cur.rev + 1;
  io(name, userId, ws).write({ version: 1, rev, value, updatedAt: now } satisfies SyncEnvelope);
  if (ws && pageKeys) {
    const before = new Set(keysOf(cur.value));
    for (const k of pageKeys) claimSlug("page", k, ws);
    for (const k of before) if (!pageKeys.includes(k)) releaseSlug("page", k, ws);
  }
  return { ok: true, rev };
}

const pickPage = (name: string, key: string, ws: WorkspaceId): unknown | null => {
  try {
    const map = JSON.parse(readSync(name, null, ws).value ?? "{}") as Record<string, unknown>;
    return map && typeof map === "object" && Object.prototype.hasOwnProperty.call(map, key) ? map[key] : null;
  } catch {
    return null;
  }
};

/**
 * Which workspace published this page key (page id or slug)? The agency is checked first, so a reseller can never take
 * over a page the agency already owns. `undefined` = nobody has it.
 */
export function workspaceOfPage(key: string): WorkspaceId | undefined {
  if (!key) return undefined;
  for (const ws of [null, ...resellerWorkspaces()]) {
    if (pickPage("funnels", key, ws) || pickPage("builder-docs", key, ws)) return ws;
  }
  return undefined;
}

/** Public lookup for visitors: the landing page / builder page saved under a key (page id or slug), from whichever workspace owns it. */
export function publicPage(key: string): { funnel: unknown | null; builder: unknown | null } {
  const ws = workspaceOfPage(key);
  if (ws === undefined) return { funnel: null, builder: null };
  return { funnel: pickPage("funnels", key, ws), builder: pickPage("builder-docs", key, ws) };
}
