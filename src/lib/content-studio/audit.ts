// Content Studio — tamper-evident audit log (plan §12). Append-only hash chain over the
// Content Studio events: generation, edits, approvals, publishes, deletions, connection
// changes and kill-switch flips. Server-side, so sha256 (not the client FNV digest used
// in components/ai-ads/audit.ts) is the chain primitive.

import { createHash } from "node:crypto";
import { uid } from "./store";
import type { AuditActorType, CsAuditEntry, CsDb } from "./types";

export const GENESIS_HASH = "0".repeat(64);

export type CsAuditAction =
  | "brand_profile.updated"
  | "settings.updated"
  | "connection.connected"
  | "connection.disconnected"
  | "connection.reconnect_needed"
  | "research.run"
  | "idea.created"
  | "idea.drafted"
  | "idea.dismissed"
  | "item.created"
  | "item.updated"
  | "item.rescheduled"
  | "item.deleted"
  | "item.paused"
  | "item.resumed"
  | "variant.updated"
  | "variant.approved"
  | "variant.rejected"
  | "variant.scheduled"
  | "variant.published"
  | "variant.rollback"
  | "media.uploaded"
  | "media.generated"
  | "job.retry"
  | "job.cancelled"
  | "job.failed"
  | "policy.flagged"
  | "kill_switch.on"
  | "kill_switch.off"
  | "pause_all.on"
  | "pause_all.off"
  | "analytics.synced"
  | "learnings.updated"
  | "flyer.created"
  | "flyer.updated"
  | "flyer.generated"
  | "flyer.regenerated"
  | "flyer.exported"
  | "flyer.attached"
  | "flyer.deleted";

export interface CsAuditInput {
  portalId: string;
  actor: string;
  actorType: AuditActorType;
  action: CsAuditAction;
  entity?: string;
  before?: unknown;
  after?: unknown;
  now?: number;
}

export function entryHash(prevHash: string, entry: Omit<CsAuditEntry, "hash" | "prevHash">): string {
  return createHash("sha256")
    .update(
      JSON.stringify([
        prevHash,
        entry.id,
        entry.portalId,
        entry.actor,
        entry.actorType,
        entry.action,
        entry.entity,
        entry.before ?? null,
        entry.after ?? null,
        entry.createdAt,
      ]),
    )
    .digest("hex");
}

export function chainEntry(
  prev: CsAuditEntry | null,
  entry: Omit<CsAuditEntry, "hash" | "prevHash">,
): CsAuditEntry {
  const prevHash = prev ? prev.hash : GENESIS_HASH;
  return { ...entry, prevHash, hash: entryHash(prevHash, entry) };
}

/** Append inside an already-open mutation (never nests store writes). */
export function pushAudit(db: CsDb, input: CsAuditInput): CsAuditEntry {
  const portalEntries = db.audit.filter((a) => a.portalId === input.portalId);
  const prev = portalEntries.length > 0 ? portalEntries[portalEntries.length - 1] : null;
  const entry = chainEntry(prev, {
    id: uid("aud"),
    portalId: input.portalId,
    actor: input.actor,
    actorType: input.actorType,
    action: input.action,
    entity: input.entity ?? "",
    before: input.before ?? null,
    after: input.after ?? null,
    createdAt: input.now ?? Date.now(),
  });
  db.audit.push(entry);
  return entry;
}

export interface ChainVerdict {
  ok: boolean;
  checked: number;
  brokenAt: string | null;
}

/** Re-walk a portal's chain and confirm every hash still matches its content. */
export function verifyChain(entries: CsAuditEntry[]): ChainVerdict {
  let prevHash = GENESIS_HASH;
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

/** Oldest-first chain for a portal (verification walks forward). */
export function portalChain(db: CsDb, portalId: string): CsAuditEntry[] {
  return db.audit.filter((a) => a.portalId === portalId).sort((a, b) => a.createdAt - b.createdAt);
}
