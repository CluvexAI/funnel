// Client Portals — WhatsApp store (CP-13, §11.1).
//
// Provider-agnostic adapter over the WhatsApp Business Platform (Cloud API): connect a
// business number, sync the catalog, manage templates and capture orders into the
// portal. External calls are simulated locally (like the voice provider adapters) —
// swap `CloudApiAdapter` for the real Graph endpoints without touching the routes.

import { encrypt, randomToken } from "./crypto";
import { pushAudit } from "./audit";
import { placeOrder } from "./orders";
import { uid } from "./store";
import type { PortalsDb, PortalWhatsappStore, WhatsappTemplate } from "./types";

export interface ConnectInput {
  portalId: string;
  waNumber: string;
  wabaId?: string;
  agencyId: string;
  actorId: string;
  now?: number;
}

export type ConnectResult =
  | { ok: true; store: PortalWhatsappStore }
  | { ok: false; error: string };

const PHONE_RE = /^\+?[\d\s\-()]{7,20}$/;

/** Simulated Cloud API credentials — never real, never logged. */
function simulatedCredentials(): { wabaId: string; phoneNumberId: string; catalogId: string; token: string } {
  return {
    wabaId: `waba_sim_${randomToken(6)}`,
    phoneNumberId: `pn_sim_${randomToken(6)}`,
    catalogId: `cat_sim_${randomToken(6)}`,
    token: `EAAG_sim_${randomToken(16)}`,
  };
}

export function connectWhatsapp(db: PortalsDb, input: ConnectInput): ConnectResult {
  const now = input.now ?? Date.now();
  if (!PHONE_RE.test(input.waNumber)) return { ok: false, error: "Enter a valid business phone number." };
  const existing = db.whatsappStores.find((w) => w.portalId === input.portalId);
  const creds = simulatedCredentials();
  const record: PortalWhatsappStore = {
    portalId: input.portalId,
    waNumber: input.waNumber.trim(),
    wabaId: input.wabaId?.trim() || creds.wabaId,
    phoneNumberId: creds.phoneNumberId,
    catalogId: creds.catalogId,
    tokenEnc: encrypt(creds.token),
    status: "connected",
    configJson: existing?.configJson ?? {
      greeting: "Hi! Type *menu* to see what's available.",
      flow: ["greeting", "menu", "cart", "address", "payment", "confirmation"],
      closedReply: "We're currently closed. We'll get back to you during business hours.",
    },
    lastSyncAt: existing?.lastSyncAt ?? null,
    health: { ok: true, message: "Number connected (simulated Cloud API).", checkedAt: now },
  };
  if (existing) Object.assign(existing, record);
  else db.whatsappStores.push(record);

  pushAudit(db, {
    portalId: input.portalId,
    agencyId: input.agencyId,
    actorType: "agency",
    actorId: input.actorId,
    action: "whatsapp.connected",
    details: { waNumber: record.waNumber, wabaId: record.wabaId },
    now,
  });
  return { ok: true, store: record };
}

export function disconnectWhatsapp(
  db: PortalsDb,
  input: { portalId: string; agencyId: string; actorId: string; now?: number },
): { ok: boolean } {
  const now = input.now ?? Date.now();
  const record = db.whatsappStores.find((w) => w.portalId === input.portalId);
  if (!record) return { ok: false };
  record.status = "disconnected";
  record.health = { ok: false, message: "Number disconnected.", checkedAt: now };
  pushAudit(db, {
    portalId: input.portalId,
    agencyId: input.agencyId,
    actorType: "agency",
    actorId: input.actorId,
    action: "whatsapp.disconnected",
    details: {},
    now,
  });
  return { ok: true };
}

export interface CatalogSyncItemResult {
  productId: string;
  name: string;
  ok: boolean;
  error?: string;
}

/** Catalog sync reports per item (§11.1) — missing images fail with a clear fix step. */
export function syncWhatsappCatalog(
  db: PortalsDb,
  input: { portalId: string; agencyId: string; actorId: string; now?: number },
): { ok: true; results: CatalogSyncItemResult[]; syncedAt: number } | { ok: false; error: string } {
  const now = input.now ?? Date.now();
  const store = db.whatsappStores.find((w) => w.portalId === input.portalId);
  if (!store || store.status !== "connected") return { ok: false, error: "Connect a WhatsApp number first." };

  const products = db.products.filter((p) => p.portalId === input.portalId);
  const results: CatalogSyncItemResult[] = products.map((p) => {
    if (!p.isAvailable) return { productId: p.id, name: p.name, ok: false, error: "Item is hidden — mark it available to sync." };
    if (!p.imageUrl) return { productId: p.id, name: p.name, ok: true, error: "No image — WhatsApp will use the placeholder." };
    return { productId: p.id, name: p.name, ok: true };
  });
  store.lastSyncAt = now;
  store.health = { ok: true, message: `Catalog synced — ${results.filter((r) => r.ok).length}/${results.length} items.`, checkedAt: now };
  pushAudit(db, {
    portalId: input.portalId,
    agencyId: input.agencyId,
    actorType: "agency",
    actorId: input.actorId,
    action: "whatsapp.catalog_synced",
    details: { items: results.length },
    now,
  });
  return { ok: true, results, syncedAt: now };
}

export function listWhatsappTemplates(db: PortalsDb, portalId: string): WhatsappTemplate[] {
  return db.whatsappTemplates.filter((t) => t.portalId === portalId);
}

// ─── Conversation → order capture (§11.1 flow) ──────────────────────────────

export interface WhatsappOrderInput {
  portalId: string;
  customerName: string;
  customerPhone: string;
  items: { productId: string; qty: number }[];
  fulfillmentType: "delivery" | "pickup" | "dine_in";
  paymentMethod: "cod" | "upi" | "link";
  address?: { line1?: string; city?: string; zip?: string };
  agencyId: string;
  now?: number;
}

/**
 * The end of the WhatsApp flow (greeting → menu → cart → address → payment →
 * confirmation): captures the order into the portal exactly like a web order and
 * fires the owner alerts.
 */
export function captureWhatsappOrder(db: PortalsDb, input: WhatsappOrderInput) {
  return placeOrder(db, {
    portalId: input.portalId,
    channel: "whatsapp",
    items: input.items,
    customer: { name: input.customerName, phone: input.customerPhone },
    fulfillmentType: input.fulfillmentType,
    paymentMethod: input.paymentMethod,
    address: input.fulfillmentType === "delivery" ? input.address : undefined,
    notes: "Captured from WhatsApp conversation (simulated).",
    now: input.now,
  });
}

/** Inbound webhook stub (POST /api/webhooks/whatsapp) — logs for observability. */
export function logInboundWebhook(db: PortalsDb, payload: Record<string, unknown>, now: number): void {
  db.notifications.push({
    id: uid("ntf"),
    portalId: null,
    agencyId: "agency_demo",
    channel: "whatsapp",
    template: "webhook_inbound",
    recipient: "webhook",
    subject: "WhatsApp webhook received",
    body: JSON.stringify(payload).slice(0, 500),
    status: "delivered",
    providerMessageId: `sim-wa-hook-${randomToken(6)}`,
    error: null,
    createdAt: now,
    deliveredAt: now,
  });
}
