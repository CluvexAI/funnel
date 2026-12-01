// Client Portals — credits, billing and renewal (CP-8, §8).
//
// The ledger is the source of truth: every charge/renewal/refund/adjustment writes a
// `credit_ledger` row with `balance_after` and an idempotency key; `portal_billing` is
// derived state. Insufficient balance at creation → **Due** with a 30-day grace (D1),
// unpaid after grace → **Frozen**, and Pay restores instantly.

import { pushAudit } from "./audit";
import { liveBillingState } from "./billing-state";
export { liveBillingState };
import { pushNotification } from "./notifications";
import { activePricing, findBilling, findPortal, mutatePortalsDb, uid } from "./store";
import type { CreditLedgerEntry, LedgerType, PortalsDb, PortalBilling } from "./types";

export const GRACE_DAYS = 30;
const REMINDER_DAYS = [30, 7, 1] as const;

// ─── Ledger ─────────────────────────────────────────────────────────────────

export interface ChargeInput {
  agencyId: string;
  portalId: string | null;
  /** Positive number of credits to deduct. */
  amount: number;
  type: LedgerType;
  actorId: string;
  idempotencyKey: string;
  now: number;
  /** Top-ups/refunds add instead of deduct. */
  credit?: boolean;
}

export type ChargeResult =
  | { ok: true; entry: CreditLedgerEntry; existing: boolean }
  | { ok: false; error: string };

/**
 * Deduct credits with an idempotency key (row-lock analogue: one mutate cycle).
 * Replaying the same key returns the first ledger entry and never charges twice.
 */
export function chargeCredits(db: PortalsDb, input: ChargeInput): ChargeResult {
  const replay = db.creditLedger.find((e) => e.idempotencyKey === input.idempotencyKey);
  if (replay) return { ok: true, entry: replay, existing: true };

  const delta = input.credit ? Math.abs(input.amount) : -Math.abs(input.amount);
  if (!input.credit && db.creditBalance < Math.abs(delta)) {
    return { ok: false, error: "Insufficient Build Credits." };
  }
  const entry: CreditLedgerEntry = {
    id: uid("led"),
    agencyId: input.agencyId,
    portalId: input.portalId,
    amount: delta,
    type: input.type,
    balanceAfter: db.creditBalance + delta,
    idempotencyKey: input.idempotencyKey,
    actorId: input.actorId,
    createdAt: input.now,
  };
  db.creditBalance = entry.balanceAfter;
  db.creditLedger.push(entry);
  return { ok: true, entry, existing: false };
}

export function currentBalance(db: PortalsDb): number {
  return db.creditBalance;
}

// ─── Billing state transitions ──────────────────────────────────────────────

/** Create the portal_billing row: paid (term 1 year) or Due (grace 30 days). */
export function initBilling(
  db: PortalsDb,
  portalId: string,
  creditsAmount: number,
  now: number,
  paid: boolean,
): PortalBilling {
  const billing: PortalBilling = {
    portalId,
    creditsAmount,
    state: paid ? "paid" : "due",
    termStart: paid ? now : now,
    termEnd: paid ? now + 365 * 86_400_000 : now, // Due starts a term on payment
    graceEndsAt: paid ? null : now + GRACE_DAYS * 86_400_000,
    autoRenew: false,
    lastLedgerId: null,
    lastReminderAt: null,
    remindersSent: [],
  };
  db.billing.push(billing);
  return billing;
}

export type PayResult = { ok: true; billing: PortalBilling } | { ok: false; error: string };

/**
 * Pay a Due portal or renew within 60 days of term end (§5.3). Extends the term by
 * one year from the current term end (renewal) or from now (Due/Frozen recovery).
 */
export function payPortal(db: PortalsDb, portalId: string, actorId: string, now: number): PayResult {
  const portal = findPortal(db, portalId);
  const billing = findBilling(db, portalId);
  if (!portal || !billing) return { ok: false, error: "Portal not found." };
  if (billing.state === "cancelled") return { ok: false, error: "Billing is cancelled." };

  const pricing = activePricing(db, now);
  const charge = chargeCredits(db, {
    agencyId: portal.agencyId,
    portalId,
    amount: pricing.credits,
    type: billing.state === "paid" ? "renewal" : billing.graceEndsAt != null || billing.state === "frozen" ? "renewal" : "charge",
    actorId,
    idempotencyKey: `pay:${portalId}:${now}`,
    now,
  });
  if (!charge.ok) return charge;
  return { ok: true, billing: startPaidTerm(db, portal.id, actorId, now, pricing, charge.entry.id, charge.existing, `${pricing.credits} credits charged.`) };
}

/**
 * Pay a Due / Frozen portal, or renew it, with a VERIFIED MONEY PAYMENT to the platform instead of Build Credits. The state change is
 * the same as payPortal; no credits are deducted, and one zero-amount ledger entry records it. The idempotency key is the order id,
 * so a repeated call (browser verify and webhook together) changes nothing the second time.
 */
export function payPortalFunded(db: PortalsDb, portalId: string, actorId: string, now: number, orderId: string, paidRupees: number): PayResult & { already?: boolean } {
  const portal = findPortal(db, portalId);
  const billing = findBilling(db, portalId);
  if (!portal || !billing) return { ok: false, error: "Portal not found." };
  if (billing.state === "cancelled") return { ok: false, error: "Billing is cancelled." };
  const key = `sub:${orderId}`;
  const replay = db.creditLedger.find((e) => e.idempotencyKey === key);
  if (replay) return { ok: true, billing, already: true };

  const pricing = activePricing(db, now);
  const entry = chargeCredits(db, {
    agencyId: portal.agencyId, portalId, amount: 0, credit: true, actorId, idempotencyKey: key, now,
    type: billing.state === "paid" || billing.graceEndsAt != null || billing.state === "frozen" ? "renewal" : "charge",
  });
  if (!entry.ok) return entry;
  const money = `₹${paidRupees.toLocaleString("en-IN")} paid`;
  return { ok: true, billing: startPaidTerm(db, portal.id, actorId, now, pricing, entry.entry.id, false, money + ".", { paidRupees, orderId }) };
}

/** The shared state change: paid, a new term (from the current end when renewing early), grace cleared, an audit row and a notification. */
function startPaidTerm(
  db: PortalsDb, portalId: string, actorId: string, now: number, pricing: ReturnType<typeof activePricing>,
  ledgerId: string, replay: boolean, paidText: string, extra: Record<string, unknown> = {},
): PortalBilling {
  const portal = findPortal(db, portalId)!;
  const billing = findBilling(db, portalId)!;
  const wasFrozen = billing.state === "frozen";
  const base = billing.state === "paid" && billing.termEnd > now ? billing.termEnd : now;
  billing.state = "paid";
  billing.termStart = billing.state === "paid" && billing.termEnd > now ? billing.termStart : now;
  billing.termEnd = base + pricing.termMonths * 30 * 86_400_000;
  billing.graceEndsAt = null;
  billing.creditsAmount = pricing.credits;
  billing.lastLedgerId = ledgerId;
  billing.remindersSent = [];

  pushAudit(db, {
    portalId,
    agencyId: portal.agencyId,
    actorType: "agency",
    actorId,
    action: wasFrozen ? "billing.renewed" : "billing.charged",
    details: { credits: pricing.credits, termEnd: billing.termEnd, replay, ...extra },
    now,
  });
  pushNotification(db, {
    portalId,
    agencyId: portal.agencyId,
    channel: "inapp",
    template: "billing_paid",
    recipient: portal.agencyId,
    subject: `Payment received — ${portal.businessName}`,
    body: `${paidText} Service is active until ${new Date(billing.termEnd).toDateString()}.`,
    now,
  });
  return billing;
}

/** Admin-only credit adjustment (§8 — refunds/adjustments are never automatic). */
export function adjustCredits(
  db: PortalsDb,
  input: { agencyId: string; amount: number; credit: boolean; actorId: string; reason: string; now: number },
): ChargeResult {
  const result = chargeCredits(db, {
    agencyId: input.agencyId,
    portalId: null,
    amount: input.amount,
    type: "adjustment",
    actorId: input.actorId,
    idempotencyKey: `adj:${uid("adj")}`,
    now: input.now,
    credit: input.credit,
  });
  if (result.ok) {
    pushAudit(db, {
      portalId: null,
      agencyId: input.agencyId,
      actorType: "agency",
      actorId: input.actorId,
      action: "billing.adjustment",
      details: { amount: input.amount, credit: input.credit, reason: input.reason },
      now: input.now,
    });
  }
  return result;
}

// ─── Platform admin: a portal blocked (or due) for non-payment ─────────────────────────────────────────────────────

export type PortalAdminAction = "extend" | "unblock" | "block" | "mark-paid";
export const ADMIN_PORTAL_MAX_DAYS = 365;

/**
 * What the platform admin may do about a portal that was not paid for (it blocks itself when the grace days or the paid year run out):
 *   extend     more days from now: the portal is Due again until then, and blocks itself again if still unpaid. This is "extend the trial after it ended".
 *   unblock    the same, for a blocked portal (default 7 days)
 *   block      switch it off now
 *   mark-paid  a paid year from now, without taking credits
 * No credits move. The portal's audit trail records who did it and why.
 */
export function adminPortalBilling(db: PortalsDb, portalId: string, action: PortalAdminAction, days: number, adminId: string, reason: string, now: number): { ok: true; billing: PortalBilling } | { ok: false; error: string } {
  const portal = findPortal(db, portalId);
  const billing = findBilling(db, portalId);
  if (!portal || !billing) return { ok: false, error: "Portal not found." };
  if (billing.state === "cancelled") return { ok: false, error: "This portal has no subscription to manage." };
  const live = liveBillingState(billing, now);
  if (action === "extend" || action === "unblock") {
    if (!Number.isFinite(days) || days < 1 || days > ADMIN_PORTAL_MAX_DAYS) return { ok: false, error: `Enter between 1 and ${ADMIN_PORTAL_MAX_DAYS} days.` };
    if (live === "paid") return { ok: false, error: "This portal is paid and active: there is nothing to extend." };
    billing.state = "due";
    billing.graceEndsAt = Math.max(now, billing.graceEndsAt ?? 0) + Math.floor(days) * 86_400_000;
    billing.remindersSent = [];
  } else if (action === "block") {
    billing.state = "frozen";
  } else {
    billing.state = "paid";
    billing.termStart = now;
    billing.termEnd = now + 365 * 86_400_000;
    billing.graceEndsAt = null;
    billing.remindersSent = [];
  }
  pushAudit(db, { portalId, agencyId: portal.agencyId, actorType: "system", actorId: `admin:${adminId}`, action: action === "block" ? "billing.frozen" : action === "mark-paid" ? "billing.renewed" : "billing.due", details: { admin: true, action, reason, ...(action === "extend" || action === "unblock" ? { days, until: billing.graceEndsAt } : {}) }, now });
  return { ok: true, billing };
}

// ─── Billing jobs (§8 reminders, freeze, auto-renew) ────────────────────────

export interface BillingJobsSummary {
  frozen: number;
  renewed: number;
  reminders: number;
}

function reminderKey(kind: "grace" | "term", days: number): string {
  return `${kind}:${days}`;
}

function agencyReminder(
  db: PortalsDb,
  portalId: string,
  agencyId: string,
  subject: string,
  body: string,
  now: number,
): void {
  pushNotification(db, {
    portalId,
    agencyId,
    channel: "inapp",
    template: "billing_reminder",
    recipient: agencyId,
    subject,
    body,
    now,
  });
}

/**
 * Reminder schedule + freeze + auto-renew. Idempotent (reminder keys are recorded on
 * the billing row), so it can run lazily on every list call as well as from a cron.
 */
export function runBillingJobs(now: number = Date.now()): BillingJobsSummary {
  const summary: BillingJobsSummary = { frozen: 0, renewed: 0, reminders: 0 };
  mutateBillingJobs(now, summary);
  return summary;
}

function mutateBillingJobs(now: number, summary: BillingJobsSummary): void {
  mutatePortalsDb((db) => {
    for (const portal of db.portals) {
      if (portal.status === "deleted" || portal.status === "archived") continue;
      const billing = findBilling(db, portal.id);
      if (!billing || billing.state === "cancelled") continue;

      if (billing.state === "due") {
        for (const days of REMINDER_DAYS) {
          const key = reminderKey("grace", days);
          const left = billing.graceEndsAt != null ? billing.graceEndsAt - now : 0;
          if (left <= days * 86_400_000 && !billing.remindersSent.includes(key)) {
            billing.remindersSent.push(key);
            billing.lastReminderAt = now;
            summary.reminders++;
            agencyReminder(
              db,
              portal.id,
              portal.agencyId,
              `Portal Due — ${days} day${days === 1 ? "" : "s"} left`,
              `${portal.businessName}: pay ${billing.creditsAmount} credits before ${new Date(billing.graceEndsAt ?? now).toDateString()} or it freezes.`,
              now,
            );
          }
        }
        if (billing.graceEndsAt != null && billing.graceEndsAt <= now) {
          billing.state = "frozen";
          summary.frozen++;
          pushAudit(db, {
            portalId: portal.id,
            agencyId: portal.agencyId,
            actorType: "system",
            actorId: "billing-jobs",
            action: "billing.frozen",
            details: { reason: "grace_expired" },
            now,
          });
          agencyReminder(
            db,
            portal.id,
            portal.agencyId,
            `Portal frozen — ${portal.businessName}`,
            `The 30-day grace expired unpaid. The shop and owner dashboard are unavailable until ${billing.creditsAmount} credits are paid.`,
            now,
          );
          pushNotification(db, {
            portalId: portal.id,
            agencyId: portal.agencyId,
            channel: "email",
            template: "billing_frozen_owner",
            recipient: portal.email,
            subject: `${portal.businessName} — portal frozen for non-payment`,
            body: "Your portal is frozen and temporarily unavailable. Your agency can restore it instantly by paying the annual credits.",
            now,
          });
        }
      } else if (billing.state === "paid") {
        for (const days of REMINDER_DAYS) {
          const key = reminderKey("term", days);
          const left = billing.termEnd - now;
          if (left <= days * 86_400_000 && !billing.remindersSent.includes(key)) {
            billing.remindersSent.push(key);
            billing.lastReminderAt = now;
            summary.reminders++;
            agencyReminder(
              db,
              portal.id,
              portal.agencyId,
              `Renewal due — ${days} day${days === 1 ? "" : "s"}`,
              `${portal.businessName}: term ends ${new Date(billing.termEnd).toDateString()}. Renew for ${billing.creditsAmount} credits · 1 year.`,
              now,
            );
          }
        }
        if (billing.termEnd <= now) {
          if (billing.autoRenew) {
            const charge = chargeCredits(db, {
              agencyId: portal.agencyId,
              portalId: portal.id,
              amount: billing.creditsAmount,
              type: "renewal",
              actorId: "billing-jobs",
              idempotencyKey: `autorenew:${portal.id}:${billing.termEnd}`,
              now,
            });
            if (charge.ok) {
              billing.state = "paid";
              billing.termStart = now;
              billing.termEnd = now + 365 * 86_400_000;
              billing.remindersSent = [];
              billing.lastLedgerId = charge.entry.id;
              summary.renewed++;
              continue;
            }
          }
          billing.state = "frozen";
          summary.frozen++;
          pushAudit(db, {
            portalId: portal.id,
            agencyId: portal.agencyId,
            actorType: "system",
            actorId: "billing-jobs",
            action: "billing.frozen",
            details: { reason: "term_ended_unpaid" },
            now,
          });
        }
      }
    }
  });
}
