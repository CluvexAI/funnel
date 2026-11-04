// Client Portals — creation transaction (CP-1, §7.3).
//
// Validate → idempotency replay → credit charge (or **Due** when balance < price, D1) →
// slug + access-code generation → snapshot clone → commit. Everything runs inside ONE
// store mutation; notifications are queued on the same commit and any failure rolls the
// whole thing back (nothing is charged).

import { encrypt } from "./crypto";
import { generateCode, hashCode, ALLOWED_CODE_DIGITS, DEFAULT_CODE_DIGITS } from "./codes";
import { chargeCredits, initBilling } from "./billing";
import { pushAudit } from "./audit";
import { queuePortalNotifications } from "./notifications";
import { applySnapshot, findSnapshot } from "./snapshots";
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
  /** Optional explicit link name; defaults to the slugified business name. */
  slug?: string;
  /** 4 or 6 digits (agency setting) — default 6 (D5). */
  codeDigits?: number;
  idempotencyKey: string;
  agencyId: string;
  actorId: string;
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
  | { ok: true; portal: ClientPortal; card: PortalCard; replay: boolean; charged: number; billingState: string }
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
      };
    }
  }

  const snapshot = findSnapshot(db, input.snapshotId);
  if (!snapshot) return { ok: false, errors: ["Snapshot not found or not accessible."] };

  const pricing = activePricing(db, now);
  const digits = input.codeDigits ?? DEFAULT_CODE_DIGITS;

  // 1. Credits — deduct when the balance covers the price, otherwise create Due (D1).
  //    The charge is idempotent on `create:<key>` so a retry can never double-charge.
  let charged = false;
  const charge = chargeCredits(db, {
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
  applySnapshot(db, portal, snapshot);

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
  queuePortalNotifications(db, portal, now, originOf());

  db.idempotency[input.idempotencyKey] = { portalId: portal.id, createdAt: now };

  return {
    ok: true,
    portal,
    card: toPortalCard(db, portal, now),
    replay: false,
    charged: paid && charged ? pricing.credits : 0,
    billingState: billing.state,
  };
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
