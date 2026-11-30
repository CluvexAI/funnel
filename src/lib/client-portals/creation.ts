// Client Portals — creation transaction (CP-1, §7.3).
//
// Validate → idempotency replay → credit charge (or **Due** when balance < price, D1) →
// slug + access-code generation → snapshot clone → commit. Everything runs inside ONE
// store mutation; notifications are queued on the same commit and any failure rolls the
// whole thing back (nothing is charged).

import { encrypt } from "./crypto";
import { generateCode, hashCode, ALLOWED_CODE_DIGITS, DEFAULT_CODE_DIGITS } from "./codes";
import { queuePortalWon } from "@/lib/crm/store";
import { chargeCredits, initBilling } from "./billing";
import { pushAudit } from "./audit";
import { queuePortalNotifications } from "./notifications";
import { applySnapshot, findSnapshot } from "./snapshots";
import { categoryById } from "./categories";
import type { PreparedCatalogue } from "./catalogue";
import { checkParity, provisionAll, type ParityExternal, type ParityReport } from "./parity";
import { pruneSlugs, retireSlug, slugify, uniqueSlug, validateSlug } from "./slugs";
import {
  activePricing,
  findBilling,
  findPortal,
  mutatePortalsDb,
  originOf,
  toPortalCard,
  uid,
} from "./store";
import type { ClientPortal, PortalsDb, PortalCard } from "./types";

export interface CreatePortalInput {
  snapshotId: string;
  firstName: string;
  lastName: string;
  email: string;
  businessName: string;
  niche: string;
  phone: string;
  website: string;
  timezone: string;
  address: string;
  city: string;
  state: string;
  country: string;
  zip: string;
  includeSampleData: boolean;
  accountType: string;
  /** Create-flow category id (lib/client-portals/categories.ts). */
  category?: string;
  /** Hold the portal-ready links back (the caller queues them after its own live checks). */
  deferNotifications?: boolean;
  /** AI-prepared catalogue (magic create) — replaces the snapshot's template catalogue. */
  preparedCatalogue?: PreparedCatalogue | null;
  /** Optional explicit link name; defaults to the slugified business name. */
  slug?: string;
  /** 4 or 6 digits (agency setting) — default 6 (D5). */
  codeDigits?: number;
  idempotencyKey: string;
  agencyId: string;
  actorId: string;
  /** Never draw Build Credits: the portal is created as Due (a reseller does not spend the admin's credit pool). */
  dueOnly?: boolean;
  ip?: string;
  now?: number;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[\d\s\-()]{7,20}$/;

export function validateCreateInput(input: CreatePortalInput): string[] {
  const errors: string[] = [];
  if (!input.businessName || input.businessName.trim().length < 2) errors.push("Business name is required.");
  if (!input.firstName || input.firstName.trim().length < 1) errors.push("First name is required.");
  if (!input.email || !EMAIL_RE.test(input.email)) errors.push("A valid client email is required.");
  if (input.phone && !PHONE_RE.test(input.phone)) errors.push("Phone looks invalid.");
  if (input.slug) {
    const v = validateSlug(input.slug);
    if (!v.ok) errors.push(v.reason);
  }
  if (input.codeDigits != null && !ALLOWED_CODE_DIGITS.includes(input.codeDigits as 4 | 6)) {
    errors.push("Access code must be 4 or 6 digits.");
  }
  if (!input.snapshotId) errors.push("Pick a snapshot to continue.");
  return errors;
}

export type CreateResult =
  | { ok: true; portal: ClientPortal; card: PortalCard; replay: boolean; charged: number; billingState: string; parity: ParityReport }
  | { ok: false; errors: string[] };

/** In-mutation creation — returns the fresh portal or throws via ok:false. */
export function createPortal(db: PortalsDb, input: CreatePortalInput): CreateResult {
  const now = input.now ?? Date.now();
  const errors = validateCreateInput(input);
  if (errors.length > 0) return { ok: false, errors };

  // Idempotent replay: the same key returns the first result and charges nothing new.
  const replayed = db.idempotency[input.idempotencyKey];
  if (replayed) {
    const existing = findPortal(db, replayed.portalId);
    if (existing) {
      return {
        ok: true,
        portal: existing,
        card: toPortalCard(db, existing, now),
        replay: true,
        charged: 0,
        billingState: findBilling(db, existing.id)?.state ?? "paid",
        parity: checkParity(db, existing),
      };
    }
  }

  const snapshot = findSnapshot(db, input.snapshotId);
  // Template snapshots are shared; imported / saved snapshots belong to the agency that made them.
  if (!snapshot || (snapshot.type !== "system" && snapshot.ownerId !== input.agencyId)) return { ok: false, errors: ["Snapshot not found or not accessible."] };

  const pricing = activePricing(db, now);
  const digits = input.codeDigits ?? DEFAULT_CODE_DIGITS;

  // 1. Credits — deduct when the balance covers the price, otherwise create Due (D1).
  //    The charge is idempotent on `create:<key>` so a retry can never double-charge.
  let charged = false;
  const charge = input.dueOnly
    ? ({ ok: false, error: "Insufficient Build Credits." } as ReturnType<typeof chargeCredits>)
    : chargeCredits(db, {
        agencyId: input.agencyId,
        portalId: null,
        amount: pricing.credits,
        type: "charge",
        actorId: input.actorId,
        idempotencyKey: `create:${input.idempotencyKey}`,
        now,
      });
  if (charge.ok && !charge.existing) charged = true;
  if (!charge.ok && charge.error !== "Insufficient Build Credits.") {
    return { ok: false, errors: [charge.error] };
  }
  const paid = charge.ok;

  // 2. Slug — unique across live slugs AND redirecting old slugs (CP-2).
  const taken = new Set<string>();
  for (const p of db.portals) {
    if (p.status === "deleted") continue;
    taken.add(p.slug);
    for (const prev of p.previousSlugs) if (prev.until > now) taken.add(prev.slug);
  }
  const base = input.slug ? input.slug : slugify(input.businessName, `portal-${Date.now().toString(36).slice(-5)}`);
  const slug = uniqueSlug(base, taken);

  // 3. Access code — CSPRNG, hashed + encrypted copy (CP-3, CP-4).
  const code = generateCode(digits);
  const portal: ClientPortal = {
    id: uid("cp"),
    agencyId: input.agencyId,
    snapshotId: snapshot.id,
    snapshotVersion: snapshot.schemaVersion,
    firstName: input.firstName.trim(),
    lastName: (input.lastName ?? "").trim(),
    email: input.email.trim(),
    businessName: input.businessName.trim(),
    niche: (input.niche ?? "").trim(),
    phone: (input.phone ?? "").trim(),
    website: (input.website ?? "").trim(),
    timezone: input.timezone || "Asia/Kolkata",
    address: (input.address ?? "").trim(),
    city: (input.city ?? "").trim(),
    state: (input.state ?? "").trim(),
    country: (input.country ?? "").trim(),
    zip: (input.zip ?? "").trim(),
    lat: null,
    lng: null,
    googlePlaceId: null,
    includeSampleData: Boolean(input.includeSampleData),
    accountType: input.accountType || "business",
    slug,
    category: categoryById(input.category)?.id,
    previousSlugs: [],
    status: "active",
    accessCodeHash: hashCode(code),
    accessCodeEnc: encrypt(code),
    codeDigits: digits,
    codeChangedAt: null,
    codeFailedAttempts: 0,
    codeLockedUntil: null,
    ownerFirstLoginAt: null,
    agencyCanReveal: true,
    clientId: null,
    createdBy: input.actorId,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
  db.portals.push(portal);

  // 4. Billing + snapshot clone + sample data (CP-9).
  const billing = initBilling(db, portal.id, pricing.credits, now, paid);
  if (charge.ok) {
    billing.lastLedgerId = charge.entry.id;
    // Re-key the ledger row to the portal now that it exists.
    charge.entry.portalId = portal.id;
  }
  applySnapshot(db, portal, snapshot, input.preparedCatalogue ?? null);
  // Parity: every module the reference portal has (idempotent, fill-missing only).
  provisionAll(db, portal, now);

  // 5. Audit + notification queue — all inside the same commit (CP-1, CP-10).
  pushAudit(db, {
    portalId: portal.id,
    agencyId: portal.agencyId,
    actorType: "agency",
    actorId: input.actorId,
    action: paid ? "portal.created" : "billing.due",
    details: {
      snapshot: snapshot.id,
      slug,
      charged: paid ? pricing.credits : 0,
      billingState: billing.state,
      idempotencyKey: input.idempotencyKey,
    },
    ip: input.ip ?? "",
    now,
  });
  if (!paid) {
    pushAudit(db, {
      portalId: portal.id,
      agencyId: portal.agencyId,
      actorType: "agency",
      actorId: input.actorId,
      action: "portal.created",
      details: { snapshot: snapshot.id, slug, billingState: "due", idempotencyKey: input.idempotencyKey },
      ip: input.ip ?? "",
      now,
    });
  }
  // The gate runs after the audit entries exist (F-05) — a portal is only ready when all 26 pass.
  const parity = checkParity(db, portal);
  if (!parity.ready) portal.status = "setup_incomplete";
  if (!parity.ready) {
    pushAudit(db, {
      portalId: portal.id,
      agencyId: portal.agencyId,
      actorType: "system",
      actorId: "parity",
      action: "portal.setup_incomplete",
      details: { failures: parity.failures },
      now,
    });
  } else if (!input.deferNotifications) {
    // Links go out only once the portal is genuinely complete.
    queuePortalNotifications(db, portal, now, originOf());
  }

  db.idempotency[input.idempotencyKey] = { portalId: portal.id, createdAt: now };

  // The business has converted: a Sales Pipeline lead for it moves to Won (the console files the event). Never fails a creation.
  try { queuePortalWon({ id: portal.id, agencyId: portal.agencyId, businessName: portal.businessName, phone: portal.phone, email: portal.email, website: portal.website, city: portal.city, googlePlaceId: portal.googlePlaceId }, now); } catch { /* the portal is created either way */ }
  return {
    ok: true,
    portal,
    card: toPortalCard(db, portal, now),
    replay: false,
    charged: paid && charged ? pricing.credits : 0,
    billingState: billing.state,
    parity,
  };
}

/**
 * Re-runs the idempotent provisioners and the parity check. A `setup_incomplete`
 * portal that now passes becomes active and its portal-ready links are queued
 * (once). Safe to call any number of times.
 */
export function repairPortal(db: PortalsDb, portalId: string, now: number, ext: ParityExternal = { brandProfile: true }, extraFailures: { id: string; reason: string }[] = []): { ok: true; portal: ClientPortal; parity: ParityReport; activated: boolean } | { ok: false; error: string } {
  const portal = findPortal(db, portalId);
  if (!portal || portal.status === "deleted") return { ok: false, error: "Portal not found." };
  provisionAll(db, portal, now);
  const base = checkParity(db, portal, ext);
  // Live-probe failures count like data failures: they block activation until fixed.
  const parity: ParityReport = extraFailures.length === 0 ? base : { ...base, ready: false, passed: Math.max(0, base.passed - extraFailures.length), failures: [...base.failures, ...extraFailures.map((f) => ({ id: f.id as ParityReport["failures"][number]["id"], reason: f.reason }))] };
  let activated = false;
  if (parity.ready && portal.status === "setup_incomplete") {
    portal.status = "active";
    portal.updatedAt = now;
    activated = true;
    pushAudit(db, { portalId, agencyId: portal.agencyId, actorType: "system", actorId: "parity", action: "portal.repaired", details: { features: parity.total }, now });
    if (!db.notifications.some((n) => n.portalId === portalId && n.template === "portal_ready_links")) {
      queuePortalNotifications(db, portal, now, originOf());
    }
  }
  return { ok: true, portal, parity, activated };
}

export function createPortalStandalone(input: CreatePortalInput): CreateResult {
  let result!: CreateResult;
  mutatePortalsDb((db) => {
    result = createPortal(db, input);
  });
  return result;
}

// ─── Edits (details + custom link name, §5.3) ──────────────────────────────

export interface PortalPatch {
  firstName?: string;
  lastName?: string;
  email?: string;
  businessName?: string;
  niche?: string;
  phone?: string;
  website?: string;
  timezone?: string;
  address?: string;
  city?: string;
  state?: string;
  country?: string;
  zip?: string;
  includeSampleData?: boolean;
  accountType?: string;
  slug?: string;
}

export type PatchResult =
  | { ok: true; portal: ClientPortal; slugChanged: boolean; redirectTo?: string }
  | { ok: false; errors: string[] };

export function patchPortal(db: PortalsDb, portalId: string, patch: PortalPatch, now: number): PatchResult {
  const portal = findPortal(db, portalId);
  if (!portal || portal.status === "deleted") return { ok: false, errors: ["Portal not found."] };

  if (patch.email != null && !EMAIL_RE.test(patch.email)) return { ok: false, errors: ["A valid client email is required."] };
  if (patch.phone && !PHONE_RE.test(patch.phone)) return { ok: false, errors: ["Phone looks invalid."] };
  if (patch.businessName != null && patch.businessName.trim().length < 2) {
    return { ok: false, errors: ["Business name is required."] };
  }

  let slugChanged = false;
  if (patch.slug != null && patch.slug !== portal.slug) {
    const v = validateSlug(patch.slug);
    if (!v.ok) return { ok: false, errors: [v.reason] };
    const taken = new Set<string>();
    for (const p of db.portals) {
      if (p.status === "deleted" || p.id === portal.id) continue;
      taken.add(p.slug);
      for (const prev of p.previousSlugs) if (prev.until > now) taken.add(prev.slug);
    }
    if (taken.has(patch.slug)) return { ok: false, errors: ["That link name is already taken."] };
    portal.previousSlugs = retireSlug(pruneSlugs(portal.previousSlugs, now), portal.slug, now);
    portal.slug = patch.slug;
    slugChanged = true;
    pushAudit(db, {
      portalId,
      agencyId: portal.agencyId,
      actorType: "agency",
      actorId: portal.createdBy,
      action: "portal.slug_changed",
      details: { from: portal.previousSlugs.at(-1)?.slug, to: patch.slug },
      now,
    });
    // QR / app install URL follow the new slug (§5.3).
    const app = db.apps.find((a) => a.portalId === portal.id);
    if (app) {
      app.installUrl = "";
      app.qrCodeUrl = "";
    }
  }

  const fields: (keyof PortalPatch)[] = [
    "firstName",
    "lastName",
    "email",
    "businessName",
    "niche",
    "phone",
    "website",
    "timezone",
    "address",
    "city",
    "state",
    "country",
    "zip",
    "includeSampleData",
    "accountType",
  ];
  for (const f of fields) {
    if (patch[f] != null) (portal as unknown as Record<string, unknown>)[f] = patch[f];
  }
  portal.updatedAt = now;

  pushAudit(db, {
    portalId,
    agencyId: portal.agencyId,
    actorType: "agency",
    actorId: portal.createdBy,
    action: "portal.updated",
    details: { fields: Object.keys(patch) },
    now,
  });

  return {
    ok: true,
    portal,
    slugChanged,
    redirectTo: slugChanged ? portal.slug : undefined,
  };
}
