// Online Store: only the shop part of a Client Portal. A shop link, products, and orders that reach the owner as a WhatsApp message on
// their own number. It is a portal record flagged `storeOnly` (so the shop, Store Studio and poster are shared), but it is made here, not
// by the Client Portal launch pipeline. It does ONLY what a shop needs: no credits or billing, no access code or owner emails, no
// notifications, no CRM "portal won" record, no mobile app, no 26-feature parity gate. The shop starts with the chosen template's sample
// categories and products when the seller asks for them (Products in Store Studio, where they can edit, delete or add their own, with
// AI Products); a blank template, or leaving the box unticked, gives an empty shop.

import { cleanPhone } from "@/lib/phone";
import { pushAudit } from "./audit";
import type { PreparedCatalogue } from "./catalogue";
import { ALLOWED_CODE_DIGITS, DEFAULT_CODE_DIGITS, generateCode, hashCode } from "./codes";
import { categoryById, classifyCategory } from "./categories";
import { encrypt } from "./crypto";
import { provisionAll } from "./parity";
import { slugify, uniqueSlug } from "./slugs";
import { applySnapshot, findSnapshot } from "./snapshots";
import { findPortal, findSettings, toPortalCard, uid } from "./store";
import type { ClientPortal, PortalCard, PortalsDb } from "./types";

export interface CreateOnlineStoreInput {
  /** The chosen template (a snapshot id); blank when none was picked. */
  snapshotId: string;
  storeName: string;
  /** What it sells (the business type); optional. */
  sells: string;
  city: string;
  address?: string;
  state?: string;
  country?: string;
  zip?: string;
  /** Start with products: the prepared catalogue when there is one, else the template's own samples (a blank template has none). */
  includeSampleData?: boolean;
  /** Starter products prepared from what the shop sells (see online-store-catalogue.ts): categories, photos, prices, badges. */
  preparedCatalogue?: PreparedCatalogue | null;
  /** The WhatsApp number that receives the orders, "+<country code><number>". */
  whatsapp: string;
  /** The seller's own name and email: they are the shop's owner. */
  ownerName: string;
  email: string;
  idempotencyKey: string;
  agencyId: string;
  actorId: string;
  now?: number;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateOnlineStoreInput(input: CreateOnlineStoreInput): string[] {
  const errors: string[] = [];
  if (!input.storeName || input.storeName.trim().length < 2) errors.push("Give the store a name.");
  if (!cleanPhone(input.whatsapp)) errors.push("Enter the WhatsApp number that receives the orders, with its country code.");
  if (!input.email || !EMAIL_RE.test(input.email)) errors.push("A valid email is required.");
  if (!input.ownerName || !input.ownerName.trim()) errors.push("Your name is required.");
  if (!input.idempotencyKey) errors.push("An idempotency key is required.");
  return errors;
}

export type CreateOnlineStoreResult = { ok: true; portal: ClientPortal; card: PortalCard; replay: boolean } | { ok: false; errors: string[] };

/** In-mutation creation. Safe to call twice with the same key: the second call returns the first store. */
export function createOnlineStore(db: PortalsDb, input: CreateOnlineStoreInput): CreateOnlineStoreResult {
  const now = input.now ?? Date.now();
  const errors = validateOnlineStoreInput(input);
  if (errors.length) return { ok: false, errors };

  const replayed = db.idempotency[input.idempotencyKey];
  if (replayed) {
    const existing = findPortal(db, replayed.portalId);
    if (existing) return { ok: true, portal: existing, card: toPortalCard(db, existing, now), replay: true };
  }

  const snapshot = findSnapshot(db, input.snapshotId || "snap_blank");
  if (!snapshot || (snapshot.type !== "system" && snapshot.ownerId !== input.agencyId)) return { ok: false, errors: ["That template isn't available."] };

  // A link name unique across live names and the old names still redirecting.
  const taken = new Set<string>();
  for (const p of db.portals) {
    if (p.status === "deleted") continue;
    taken.add(p.slug);
    for (const prev of p.previousSlugs) if (prev.until > now) taken.add(prev.slug);
  }
  const slug = uniqueSlug(slugify(input.storeName, `store-${Date.now().toString(36).slice(-5)}`), taken);

  const [first, ...rest] = input.ownerName.trim().split(/\s+/);
  const niche = (input.sells ?? "").trim();
  const whatsapp = cleanPhone(input.whatsapp);
  // The portal record needs an access code. A store is opened by its owner's sign-in, so this one is never shown or sent.
  const code = generateCode(ALLOWED_CODE_DIGITS.includes(DEFAULT_CODE_DIGITS as 4 | 6) ? DEFAULT_CODE_DIGITS : 6);
  const portal: ClientPortal = {
    id: uid("cp"),
    storeOnly: true,
    agencyId: input.agencyId,
    snapshotId: snapshot.id,
    snapshotVersion: snapshot.schemaVersion,
    firstName: first ?? "",
    lastName: rest.join(" "),
    email: input.email.trim(),
    businessName: input.storeName.trim(),
    niche,
    phone: whatsapp,
    website: "",
    timezone: "Asia/Kolkata",
    address: (input.address ?? "").trim(),
    city: (input.city ?? "").trim(),
    state: (input.state ?? "").trim(),
    country: (input.country ?? "").trim() || "India",
    zip: (input.zip ?? "").trim(),
    lat: null,
    lng: null,
    googlePlaceId: null,
    includeSampleData: input.includeSampleData === true && (snapshot.id !== "snap_blank" || !!input.preparedCatalogue),
    accountType: "business",
    slug,
    category: categoryById(classifyCategory(niche, input.storeName))?.id,
    previousSlugs: [],
    status: "active",
    accessCodeHash: hashCode(code),
    accessCodeEnc: encrypt(code),
    codeDigits: 6,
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

  applySnapshot(db, portal, snapshot, input.preparedCatalogue ?? null); // the template's look and settings; the prepared catalogue, else its samples
  provisionAll(db, portal, now);

  // Customers fill in the shop's forms (the cart checkout for Sell, the enquiry form for Inquire) and the shop then opens WhatsApp to this number
  // with the details filled in. The template keeps its own ordering style. "One-tap" (skip the forms and open WhatsApp at once) is the owner's choice.
  const settings = findSettings(db, portal.id);
  if (settings) {
    settings.ordering = { mode: settings.ordering?.mode ?? "instant", whatsappOneTap: false };
    if (settings.storefront) settings.storefront.whatsapp = whatsapp;
  }

  pushAudit(db, {
    portalId: portal.id, agencyId: portal.agencyId, actorType: "agency", actorId: input.actorId,
    action: "portal.created", details: { storeOnly: true, snapshot: snapshot.id, slug, idempotencyKey: input.idempotencyKey }, now,
  });
  db.idempotency[input.idempotencyKey] = { portalId: portal.id, createdAt: now };

  return { ok: true, portal, card: toPortalCard(db, portal, now), replay: false };
}
