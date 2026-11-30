// Client Portals — immutable audit log (CP-16, §9). Every lifecycle, billing, code and
// link event lands here with actor, IP and details. Entries are append-only.

import { mutatePortalsDb, uid } from "./store";
import type { PortalsDb, PortalAuditEntry } from "./types";

export type AuditAction =
  | "portal.created"
  | "portal.updated"
  | "portal.slug_changed"
  | "portal.paused"
  | "portal.resumed"
  | "portal.archived"
  | "portal.restored"
  | "portal.deleted"
  | "portal.purged"
  | "code.changed"
  | "code.reset"
  | "code.revealed"
  | "code.lockout"
  | "billing.charged"
  | "billing.due"
  | "billing.frozen"
  | "billing.renewed"
  | "billing.adjustment"
  | "notification.resent"
  | "snapshot.imported"
  | "snapshot.exported"
  | "snapshot.saved_from_portal"
  | "whatsapp.connected"
  | "whatsapp.disconnected"
  | "whatsapp.catalog_synced"
  | "app.published"
  | "app.config_updated"
  | "app.build"
  | "app.download"
  | "app.revoked"
  | "domain.added"
  | "domain.verified"
  | "domain.removed"
  | "owner.login"
  | "owner.logout"
  | "owner.first_login"
  | "portal.setup_incomplete"
  | "portal.repaired"
  | "parity.probe";

export interface AuditInput {
  portalId: string | null;
  agencyId: string;
  actorType: PortalAuditEntry["actorType"];
  actorId: string;
  action: AuditAction;
  details?: Record<string, unknown>;
  ip?: string;
  now?: number;
}

/** Append an entry to an already-open mutation (never nests store writes). */
export function pushAudit(db: PortalsDb, input: AuditInput): PortalAuditEntry {
  const entry: PortalAuditEntry = {
    id: uid("aud"),
    portalId: input.portalId,
    agencyId: input.agencyId,
    actorType: input.actorType,
    actorId: input.actorId,
    action: input.action,
    details: input.details ?? {},
    ip: input.ip ?? "",
    createdAt: input.now ?? Date.now(),
  };
  db.audit.push(entry);
  return entry;
}

/** Standalone append (outside a larger mutation). */
export function logAudit(input: AuditInput): PortalAuditEntry {
  let entry!: PortalAuditEntry;
  mutatePortalsDb((db) => {
    entry = pushAudit(db, input);
  });
  return entry;
}

export function listAudit(db: PortalsDb, portalId: string | null, limit = 100): PortalAuditEntry[] {
  return db.audit
    .filter((a) => (portalId == null ? true : a.portalId === portalId))
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, limit);
}
