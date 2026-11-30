// Client Portals — lifecycle + access-code management (CP-4, §5.3).
//
// Action rules from the portal card: Archive only after Pause, Delete (soft, 30-day
// recovery) only from Paused/Archived, code change/reset invalidates every owner
// session, reveal is permissioned and audit-logged.

import { ALLOWED_CODE_DIGITS, generateCode, hashCode, isWeakCode, DEFAULT_CODE_DIGITS } from "./codes";
import { decrypt, encrypt } from "./crypto";
import { pushAudit } from "./audit";
import { pushNotification } from "./notifications";
import { revokePortalSessions } from "./sessions";
import { findPortal, findSettings, mutatePortalsDb } from "./store";
import type { ClientPortal, PortalsDb } from "./types";

export const SOFT_DELETE_DAYS = 30;

export type ActionResult = { ok: true; portal: ClientPortal; message: string } | { ok: false; error: string };

function notifyOwner(db: PortalsDb, portal: ClientPortal, subject: string, body: string, now: number): void {
  pushNotification(db, {
    portalId: portal.id,
    agencyId: portal.agencyId,
    channel: "email",
    template: "portal_lifecycle",
    recipient: portal.email,
    subject,
    body,
    now,
  });
}

export function pausePortal(db: PortalsDb, portalId: string, actorId: string, now: number): ActionResult {
  const portal = findPortal(db, portalId);
  if (!portal || portal.status === "deleted") return { ok: false, error: "Portal not found." };
  if (portal.status !== "active") return { ok: false, error: "Only an active portal can be paused." };
  portal.status = "paused";
  portal.updatedAt = now;
  revokePortalSessions(db, portalId, now);
  pushAudit(db, {
    portalId,
    agencyId: portal.agencyId,
    actorType: "agency",
    actorId,
    action: "portal.paused",
    details: {},
    now,
  });
  notifyOwner(db, portal, `${portal.businessName} — service paused`, "Your shop is temporarily closed. Your agency can resume it any time.", now);
  return { ok: true, portal, message: "Portal paused. The shop shows a maintenance notice." };
}

export function resumePortal(db: PortalsDb, portalId: string, actorId: string, now: number): ActionResult {
  const portal = findPortal(db, portalId);
  if (!portal || portal.status === "deleted") return { ok: false, error: "Portal not found." };
  if (portal.status !== "paused") return { ok: false, error: "Only a paused portal can be resumed." };
  portal.status = "active";
  portal.updatedAt = now;
  pushAudit(db, {
    portalId,
    agencyId: portal.agencyId,
    actorType: "agency",
    actorId,
    action: "portal.resumed",
    details: {},
    now,
  });
  notifyOwner(db, portal, `${portal.businessName} — back online`, "Your shop and dashboard are available again.", now);
  return { ok: true, portal, message: "Portal resumed." };
}

export function archivePortal(db: PortalsDb, portalId: string, actorId: string, now: number): ActionResult {
  const portal = findPortal(db, portalId);
  if (!portal || portal.status === "deleted") return { ok: false, error: "Portal not found." };
  if (portal.status !== "paused") return { ok: false, error: "Archive is available only after Pause." };
  portal.status = "archived";
  portal.updatedAt = now;
  revokePortalSessions(db, portalId, now);
  pushAudit(db, {
    portalId,
    agencyId: portal.agencyId,
    actorType: "agency",
    actorId,
    action: "portal.archived",
    details: {},
    now,
  });
  return { ok: true, portal, message: "Portal archived. Restore brings it back as paused." };
}

export function restorePortal(db: PortalsDb, portalId: string, actorId: string, now: number): ActionResult {
  const portal = findPortal(db, portalId);
  if (!portal) return { ok: false, error: "Portal not found." };
  if (portal.status !== "archived" && portal.status !== "deleted") return { ok: false, error: "Only an archived or deleted portal can be restored." };
  const fromBin = portal.status === "deleted";
  portal.status = "paused";
  portal.deletedAt = null;
  portal.updatedAt = now;
  pushAudit(db, {
    portalId,
    agencyId: portal.agencyId,
    actorType: "agency",
    actorId,
    action: "portal.restored",
    details: {},
    now,
  });
  return { ok: true, portal, message: fromBin ? "Portal restored from the Bin as paused." : "Portal restored as paused." };
}

/** Delete = move to the Bin (from any state; the confirm-by-name step is the safeguard). Links die now; the Bin keeps it 30 days. */
export function deletePortal(db: PortalsDb, portalId: string, actorId: string, now: number): ActionResult {
  const portal = findPortal(db, portalId);
  if (!portal || portal.status === "deleted") return { ok: false, error: "Portal not found." };
  portal.status = "deleted";
  portal.deletedAt = now;
  portal.updatedAt = now;
  revokePortalSessions(db, portalId, now);
  pushAudit(db, {
    portalId,
    agencyId: portal.agencyId,
    actorType: "agency",
    actorId,
    action: "portal.deleted",
    details: { purgeAfter: now + SOFT_DELETE_DAYS * 86_400_000, refund: false },
    now,
  });
  return { ok: true, portal, message: `Moved to the Bin. You can restore it within ${SOFT_DELETE_DAYS} days.` };
}

/**
 * Delete forever (from the Bin): the portal and everything that belongs to it — products, orders, customers,
 * sessions, billing, apps, settings … — is removed and its link name is freed. Only the audit trail and the
 * credit ledger are kept (financial history).
 */
export function purgePortal(db: PortalsDb, portalId: string, actorId: string, now: number): ActionResult {
  const portal = findPortal(db, portalId);
  if (!portal) return { ok: false, error: "Portal not found." };
  if (portal.status !== "deleted") return { ok: false, error: "Only a portal in the Bin can be deleted forever." };
  const snapshot = { ...portal };
  const KEEP = new Set(["audit", "creditLedger"]);
  const store = db as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(store)) {
    if (KEEP.has(key)) continue;
    if (Array.isArray(value)) {
      store[key] = value.filter((row) => {
        if (!row || typeof row !== "object") return true;
        const r = row as { id?: string; portalId?: string | null };
        return key === "portals" ? r.id !== portalId : r.portalId !== portalId;
      });
    } else if (key === "idempotency" && value && typeof value === "object") {
      for (const [k, v] of Object.entries(value as Record<string, { portalId?: string }>)) {
        if (v?.portalId === portalId) delete (value as Record<string, unknown>)[k];
      }
    }
  }
  pushAudit(db, { portalId, agencyId: portal.agencyId, actorType: "agency", actorId, action: "portal.purged", details: { permanent: true }, now });
  return { ok: true, portal: snapshot, message: "Portal deleted forever." };
}

/** Empties Bin items older than 30 days. Called when the portal list loads. */
export function purgeExpiredBin(now: number = Date.now()): number {
  const cutoff = now - SOFT_DELETE_DAYS * 86_400_000;
  let n = 0;
  mutatePortalsDb((db) => {
    for (const p of [...db.portals]) {
      if (p.status === "deleted" && p.deletedAt != null && p.deletedAt <= cutoff && purgePortal(db, p.id, "system", now).ok) n++;
    }
  });
  return n;
}

// ─── Access code management (CP-3, CP-4, §9) ────────────────────────────────

export interface CodeChangeInput {
  portalId: string;
  /** Explicit new code (agency-chosen); omit to generate one. */
  newCode?: string;
  digits?: number;
  actorType: "agency" | "owner";
  actorId: string;
  now?: number;
}

export type CodeResult =
  | { ok: true; portal: ClientPortal; code: string; message: string }
  | { ok: false; error: string };

export function changeCode(db: PortalsDb, input: CodeChangeInput): CodeResult {
  const now = input.now ?? Date.now();
  const portal = findPortal(db, input.portalId);
  if (!portal || portal.status === "deleted") return { ok: false, error: "Portal not found." };

  const digits = input.digits ?? portal.codeDigits ?? DEFAULT_CODE_DIGITS;
  if (!ALLOWED_CODE_DIGITS.includes(digits as 4 | 6)) return { ok: false, error: "Access code must be 4 or 6 digits." };

  const code = input.newCode ?? generateCode(digits);
  if (!new RegExp(`^\\d{${digits}}$`).test(code)) return { ok: false, error: `The code must be exactly ${digits} digits.` };
  if (isWeakCode(code)) return { ok: false, error: "That code is too easy to guess — avoid repeats and sequences." };

  portal.accessCodeHash = hashCode(code);
  portal.accessCodeEnc = encrypt(code);
  portal.codeDigits = digits;
  portal.codeChangedAt = now;
  portal.updatedAt = now;
  // Changing the code invalidates every owner session (CP-5).
  revokePortalSessions(db, portal.id, now);

  pushAudit(db, {
    portalId: portal.id,
    agencyId: portal.agencyId,
    actorType: input.actorType,
    actorId: input.actorId,
    action: input.actorType === "owner" ? "code.changed" : "code.reset",
    details: { digits },
    now,
  });
  if (input.actorType === "owner") {
    notifyOwner(db, portal, `${portal.businessName} — your access code was changed`, "Your dashboard access code was updated and all sessions were signed out.", now);
  }
  return {
    ok: true,
    portal,
    code,
    message: "Access code updated. Every owner session was signed out.",
  };
}

/**
 * Agency reveal (eye icon) — permissioned and audit-logged; the plaintext never leaves
 * this call and is never written to logs or notifications (CP-4, §9).
 */
export type RevealResult = { ok: true; code: string } | { ok: false; error: string };

export function revealCode(
  db: PortalsDb,
  input: { portalId: string; actorId: string; canReveal: boolean; now?: number },
): RevealResult {
  const now = input.now ?? Date.now();
  const portal = findPortal(db, input.portalId);
  if (!portal || portal.status === "deleted") return { ok: false, error: "Portal not found." };
  const settings = findSettings(db, portal.id);
  if (!input.canReveal || !portal.agencyCanReveal || settings?.exclusiveOwnerControl) {
    return { ok: false, error: "You don't have permission to reveal this code." };
  }
  let code: string;
  try {
    code = decrypt(portal.accessCodeEnc);
  } catch {
    return { ok: false, error: "The stored code can't be decrypted — reset it instead." };
  }
  pushAudit(db, {
    portalId: portal.id,
    agencyId: portal.agencyId,
    actorType: "agency",
    actorId: input.actorId,
    action: "code.revealed",
    details: {}, // the code itself is never logged
    now,
  });
  return { ok: true, code };
}

/** Owner takes exclusive control: agency may reset but never reveal (§9). */
export function setExclusiveControl(
  db: PortalsDb,
  input: { portalId: string; exclusive: boolean; actorId: string; now?: number },
): { ok: boolean } {
  const now = input.now ?? Date.now();
  const settings = findSettings(db, input.portalId);
  if (!settings) return { ok: false };
  settings.exclusiveOwnerControl = input.exclusive;
  pushAudit(db, {
    portalId: input.portalId,
    agencyId: db.portals.find((p) => p.id === input.portalId)?.agencyId ?? "",
    actorType: "owner",
    actorId: input.actorId,
    action: "code.changed",
    details: { exclusiveOwnerControl: input.exclusive },
    now,
  });
  return { ok: true };
}

// ─── Standalone wrappers for routes ─────────────────────────────────────────

export function runLifecycleAction(
  action: "pause" | "resume" | "archive" | "restore" | "delete" | "purge",
  portalId: string,
  actorId: string,
  now: number = Date.now(),
): ActionResult {
  let result!: ActionResult;
  mutatePortalsDb((db) => {
    const fn =
      action === "pause"
        ? pausePortal
        : action === "resume"
          ? resumePortal
          : action === "archive"
            ? archivePortal
            : action === "restore"
              ? restorePortal
              : action === "purge"
                ? purgePortal
                : deletePortal;
    result = fn(db, portalId, actorId, now);
  });
  return result;
}
