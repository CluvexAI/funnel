// Admin audit log: every admin action on an account, plus blocks and quota refusals. Append-only (the newest entries are
// kept, the oldest dropped past the cap). One InsForge document.

import { randomBytes } from "node:crypto";
import { docIO } from "@/lib/insforge/doc-store";

export interface AuditEntry {
  id: string;
  at: number;
  actorId: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  reason: string;
  details?: Record<string, unknown>;
}
interface Db { version: 1; entries: AuditEntry[] }

const io = docIO("admin-audit", "ADMIN_AUDIT_PATH", "admin-audit-store.json");
export const MAX_AUDIT = 10_000;

const load = (): Db => {
  const raw = io.read() as Partial<Db> | null;
  return { version: 1, entries: Array.isArray(raw?.entries) ? raw!.entries : [] };
};

export function recordAudit(e: Omit<AuditEntry, "id" | "at"> & { at?: number }): AuditEntry {
  const db = load();
  const entry: AuditEntry = { ...e, id: `aud_${randomBytes(6).toString("base64url")}`, at: e.at ?? Date.now(), reason: e.reason.slice(0, 500) };
  db.entries.push(entry);
  if (db.entries.length > MAX_AUDIT) db.entries = db.entries.slice(-MAX_AUDIT);
  io.write(db);
  return entry;
}

export interface AuditQuery { q?: string; action?: string; target?: string; limit?: number }

/** Newest first. `q` matches action, target, actor or reason. */
export function listAudit(query: AuditQuery = {}): AuditEntry[] {
  const q = query.q?.trim().toLowerCase();
  return load().entries
    .filter((e) => (!query.action || e.action === query.action) && (!query.target || e.targetId === query.target))
    .filter((e) => !q || [e.action, e.targetType, e.targetId, e.actorEmail, e.reason].some((v) => v.toLowerCase().includes(q)))
    .reverse()
    .slice(0, query.limit ?? 200);
}

const csv = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
export function auditToCsv(entries: AuditEntry[]): string {
  const head = ["time", "actor", "action", "target type", "target", "reason", "details"].join(",");
  return [head, ...entries.map((e) => [new Date(e.at).toISOString(), e.actorEmail, e.action, e.targetType, e.targetId, e.reason, e.details ? JSON.stringify(e.details) : ""].map(csv).join(","))].join("\n");
}
