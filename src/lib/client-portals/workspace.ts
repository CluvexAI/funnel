// Client Portals — owner workspace data + mutations (CP-12, §10). Everything here is
// reached only through the code gate (/api/p/[slug]/* verifies the owner session).

import { liveBillingState } from "./billing-state";
import { cleanPayNote, safeQrUrl } from "./payment-qr";
import { imageForProduct, inferProductType } from "./ai-products";
import { sanitizeAppearance } from "./appearance";
import { transitionOrder } from "./orders";
import {
  findApp,
  findBilling,
  findSettings,
  findWhatsappStore,
  originOf,
  portalLinks,
} from "./store";
import type {
  ClientPortal,
  PortalApp,
  PortalCategory,
  PortalCustomer,
  PortalInquiry,
  PortalOrder,
  PortalProduct,
  PortalSettings,
  CheckoutSettings,
  PortalsDb,
  PortalWhatsappStore,
  WhatsappTemplate,
} from "./types";

export interface OwnerOrderView extends PortalOrder {
  customerName: string;
  customerPhone: string;
}

export interface OwnerWorkspace {
  portal: {
    id: string;
    businessName: string;
    niche: string;
    slug: string;
    contact: { ownerName: string; email: string; phone: string; website: string };
    address: { address: string; city: string; state: string; country: string; zip: string };
    status: ClientPortal["status"];
    billingState: string;
    /** True until the owner sets their own code — drives the first-login prompt (§4.3). */
    shouldChangeCode: boolean;
    timezone: string;
    accountType: string;
    /** Create-flow business type; absent for a custom type. */
    category?: string;
  };
  links: { shopUrl: string; ownerUrl: string };
  settings: PortalSettings | null;
  categories: PortalCategory[];
  products: PortalProduct[];
  orders: OwnerOrderView[];
  customers: PortalCustomer[];
  /** Enquiries sent from the shop's enquiry form, newest first. */
  inquiries: PortalInquiry[];
  whatsapp: {
    status: PortalWhatsappStore["status"];
    waNumber: string;
    wabaId: string;
    lastSyncAt: number | null;
    health: PortalWhatsappStore["health"];
    templates: WhatsappTemplate[];
  } | null;
  app: PortalApp | null;
  revenue: { total: number; orders: number; pending: number };
}

export function ownerWorkspaceData(db: PortalsDb, portal: ClientPortal): OwnerWorkspace {
  const billing = findBilling(db, portal.id);
  const orders = db.orders
    .filter((o) => o.portalId === portal.id)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map<OwnerOrderView>((o) => {
      const customer = db.customers.find((c) => c.id === o.customerId);
      return {
        ...o,
        customerName: customer?.name ?? "Guest",
        customerPhone: customer?.phone ?? "",
      };
    });
  const wa = findWhatsappStore(db, portal.id);
  const app = findApp(db, portal.id);
  return {
    portal: {
      id: portal.id,
      businessName: portal.businessName,
      niche: portal.niche,
      slug: portal.slug,
      contact: {
        ownerName: `${portal.firstName} ${portal.lastName}`.trim(),
        email: portal.email,
        phone: portal.phone,
        website: portal.website,
      },
      address: {
        address: portal.address,
        city: portal.city,
        state: portal.state,
        country: portal.country,
        zip: portal.zip,
      },
      status: portal.status,
      billingState: liveBillingState(billing),
      shouldChangeCode: portal.codeChangedAt == null,
      timezone: portal.timezone,
      accountType: portal.accountType,
      ...(portal.category ? { category: portal.category } : {}),
    },
    links: portalLinks(portal.slug, originOf()),
    settings: findSettings(db, portal.id),
    categories: db.categories.filter((c) => c.portalId === portal.id).sort((a, b) => a.position - b.position),
    products: db.products.filter((p) => p.portalId === portal.id).sort((a, b) => a.position - b.position),
    orders,
    customers: db.customers
      .filter((c) => c.portalId === portal.id)
      .sort((a, b) => b.createdAt - a.createdAt),
    inquiries: db.inquiries
      .filter((q) => q.portalId === portal.id)
      .sort((a, b) => b.createdAt - a.createdAt),
    whatsapp: wa
      ? {
          status: wa.status,
          waNumber: wa.waNumber,
          wabaId: wa.wabaId,
          lastSyncAt: wa.lastSyncAt,
          health: wa.health,
          templates: db.whatsappTemplates.filter((t) => t.portalId === portal.id),
        }
      : null,
    app: app ? { ...app, installUrl: app.installUrl || portalLinks(portal.slug, originOf()).shopUrl } : null,
    revenue: {
      total: orders.filter((o) => o.status !== "cancelled").reduce((sum, o) => sum + o.total, 0),
      orders: orders.length,
      pending: orders.filter((o) => o.status === "new" || o.status === "confirmed" || o.status === "preparing").length,
    },
  };
}

// ─── Mutations (routes call these inside one mutate cycle) ──────────────────

export interface ProfilePatch {
  businessName?: string;
  niche?: string;
  email?: string;
  phone?: string;
  website?: string;
  address?: string;
  city?: string;
  state?: string;
  country?: string;
  zip?: string;
  timezone?: string;
}

export function applyProfilePatch(portal: ClientPortal, patch: ProfilePatch): void {
  if (patch.businessName != null && patch.businessName.trim()) portal.businessName = patch.businessName.trim();
  if (patch.niche != null) portal.niche = patch.niche.trim();
  if (patch.email != null) portal.email = patch.email.trim();
  if (patch.phone != null) portal.phone = patch.phone.trim();
  if (patch.website != null) portal.website = patch.website.trim();
  if (patch.address != null) portal.address = patch.address.trim();
  if (patch.city != null) portal.city = patch.city.trim();
  if (patch.state != null) portal.state = patch.state.trim();
  if (patch.country != null) portal.country = patch.country.trim();
  if (patch.zip != null) portal.zip = patch.zip.trim();
  if (patch.timezone != null) portal.timezone = patch.timezone.trim();
  portal.updatedAt = Date.now();
}

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");
const num = (v: unknown, lo: number, hi: number): number => {
  const n = typeof v === "number" && Number.isFinite(v) ? v : 0;
  return Math.min(hi, Math.max(lo, n));
};

/** Whitelist + clamp the Checkout panel so arbitrary JSON never lands in settings. */
export function sanitizeCheckout(input: Partial<CheckoutSettings>): CheckoutSettings {
  const m = input.invoiceMethods ?? { upi: false, phonepe: false, bank: false, cod: false };
  const fulfillment = input.fulfillment;
  return {
    fulfillment: fulfillment === "pickup" || fulfillment === "digital" ? fulfillment : "delivery",
    questions: (Array.isArray(input.questions) ? input.questions : []).slice(0, 12).map((q) => ({
      id: str(q?.id, 40) || `q_${Math.random().toString(36).slice(2, 8)}`,
      label: str(q?.label, 120),
      required: q?.required === true,
    })),
    gstEnabled: input.gstEnabled === true,
    gstPercent: num(input.gstPercent, 0, 100),
    extraCharges: (Array.isArray(input.extraCharges) ? input.extraCharges : []).slice(0, 10).map((c) => ({
      id: str(c?.id, 40) || `c_${Math.random().toString(36).slice(2, 8)}`,
      label: str(c?.label, 60),
      type: c?.type === "percent" ? ("percent" as const) : ("flat" as const),
      value: num(c?.value, 0, c?.type === "percent" ? 100 : 1_000_000),
    })),
    paymentQrUrl: str(input.paymentQrUrl, 2000),
    paymentNote: str(input.paymentNote, 300),
    autoInvoice: input.autoInvoice !== false,
    invoiceMethods: { upi: m.upi === true, phonepe: m.phonepe === true, bank: m.bank === true, cod: m.cod === true },
    invoiceNote: str(input.invoiceNote, 300),
    showMap: input.showMap === true,
  };
}

export function applySettingsPatch(settings: PortalSettings, patch: Partial<PortalSettings>): void {
  if (patch.hours) settings.hours = patch.hours;
  if (patch.delivery) settings.delivery = { ...settings.delivery, ...patch.delivery };
  if (patch.checkout) settings.checkout = sanitizeCheckout(patch.checkout);
  if (patch.payments) {
    const next = { ...settings.payments, ...patch.payments };
    if (next.qrUrl !== undefined) next.qrUrl = safeQrUrl(next.qrUrl);
    if (next.note !== undefined) next.note = cleanPayNote(next.note);
    settings.payments = next;
  }
  if (patch.notifications) settings.notifications = { ...settings.notifications, ...patch.notifications };
  // Store ordering mode (Sell / Inquiry → Instant Cart / WhatsApp Inquiry).
  if (patch.ordering) settings.ordering = { ...settings.ordering, ...patch.ordering };
  // Enquiry form design (Sell / Inquiry → Inquiry form text & Form fields).
  if (patch.inquiry) settings.inquiry = { ...settings.inquiry, ...patch.inquiry };
  // AI Content Agent output (story + generated media). `null` clears it.
  if (patch.content !== undefined) {
    if (patch.content === null) delete settings.content;
    else settings.content = { ...settings.content, ...patch.content };
  }
  if (patch.branding) settings.branding = { ...settings.branding, ...patch.branding };
  // Storefront panel (hero, catalogue, status, contact, footer policies).
  if (patch.storefront) {
    settings.storefront = {
      ...settings.storefront,
      ...patch.storefront,
      policies: {
        ...(settings.storefront?.policies ?? { refund: "", terms: "", privacy: "" }),
        ...(patch.storefront.policies ?? {}),
      },
    };
  }
  // Design-token appearance (Store Studio → Appearance) — validated against
  // the registries so unknown ids can never inject raw CSS (plan §7).
  if (patch.appearance) settings.appearance = sanitizeAppearance(patch.appearance);
  // Google Business Profile connection — present = connect/replace, null = disconnect.
  if (patch.googleBusiness !== undefined) {
    if (patch.googleBusiness === null) delete settings.googleBusiness;
    else settings.googleBusiness = patch.googleBusiness;
  }
}

export interface ProductInput {
  id?: string;
  categoryId: string | null;
  name: string;
  description?: string;
  price: number;
  compareAtPrice?: number | null;
  type?: "menu_item" | "service" | "digital" | "physical";
  badges?: string[];
  source?: "manual" | "ai" | "whatsapp";
  status?: "draft" | "live";
  aiConfidence?: number | null;
  imageUrl?: string;
  /** Extra product photos (main photo stays imageUrl). */
  images?: string[];
  /** YouTube video URL for the product gallery. */
  videoUrl?: string;
  /** "Pay what you want" pricing range (Store Studio → Products). */
  payWhatYouWant?: { enabled: boolean; min: number; max: number };
  tags?: string[];
  stock?: number | null;
  isAvailable?: boolean;
}

export function upsertProduct(db: PortalsDb, portalId: string, input: ProductInput): PortalProduct {
  const existing = input.id ? db.products.find((p) => p.id === input.id && p.portalId === portalId) : null;
  // No type sent → infer from the name (a "Monthly Retainer" is a service, not
  // a dish); no image → the name-matched photo, never a blank card.
  const type = input.type ?? inferProductType(input.name);
  const product: PortalProduct = existing ?? {
    id: `prd_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
    portalId,
    categoryId: input.categoryId,
    name: input.name,
    description: input.description ?? "",
    price: input.price,
    compareAtPrice: input.compareAtPrice ?? null,
    type,
    badges: input.badges ?? [],
    source: input.source ?? "manual",
    status: input.status ?? "live",
    aiConfidence: input.aiConfidence ?? null,
    currency: "INR",
    imageUrl: input.imageUrl ?? imageForProduct(input.name, type),
    images: input.images ?? [],
    videoUrl: input.videoUrl ?? "",
    payWhatYouWant: input.payWhatYouWant ?? { enabled: false, min: 0, max: 0 },
    tags: input.tags ?? [],
    variants: [],
    stock: input.stock ?? null,
    isAvailable: input.isAvailable ?? true,
    position: db.products.filter((p) => p.portalId === portalId).length,
  };
  if (existing) {
    existing.categoryId = input.categoryId;
    existing.name = input.name;
    existing.description = input.description ?? existing.description;
    existing.price = input.price;
    if (input.compareAtPrice !== undefined) existing.compareAtPrice = input.compareAtPrice;
    if (input.type) existing.type = input.type;
    if (input.badges) existing.badges = input.badges;
    if (input.source) existing.source = input.source;
    if (input.status) existing.status = input.status;
    if (input.aiConfidence !== undefined) existing.aiConfidence = input.aiConfidence;
    existing.imageUrl = input.imageUrl ?? existing.imageUrl;
    if (input.images !== undefined) existing.images = input.images;
    if (input.videoUrl !== undefined) existing.videoUrl = input.videoUrl;
    if (input.payWhatYouWant !== undefined) existing.payWhatYouWant = input.payWhatYouWant;
    existing.tags = input.tags ?? existing.tags;
    existing.stock = input.stock ?? existing.stock;
    existing.isAvailable = input.isAvailable ?? existing.isAvailable;
  } else {
    db.products.push(product);
  }
  return product;
}

/**
 * Promote every draft product of a portal to live (Store Studio "Save & Publish",
 * plan §3 step 6: AI items stay draft until the owner publishes them).
 * Returns how many items went live.
 */
export function publishDrafts(db: PortalsDb, portalId: string): number {
  let published = 0;
  for (const product of db.products) {
    if (product.portalId === portalId && product.status === "draft") {
      product.status = "live";
      published++;
    }
  }
  return published;
}

export function upsertCategory(
  db: PortalsDb,
  portalId: string,
  input: { id?: string; name: string; position?: number },
): PortalCategory {
  const existing = input.id ? db.categories.find((c) => c.id === input.id && c.portalId === portalId) : null;
  if (existing) {
    existing.name = input.name;
    // Drag-to-reorder (Store Studio → Products → Categories): move the row to
    // its new index and resequence every position so order survives reloads.
    if (input.position != null && input.position >= 0) {
      const siblings = db.categories
        .filter((c) => c.portalId === portalId)
        .sort((a, b) => a.position - b.position)
        .filter((c) => c.id !== existing.id);
      siblings.splice(Math.min(input.position, siblings.length), 0, existing);
      siblings.forEach((c, i) => {
        c.position = i;
      });
    }
    return existing;
  }
  const category: PortalCategory = {
    id: `cat_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
    portalId,
    name: input.name,
    position: db.categories.filter((c) => c.portalId === portalId).length,
  };
  db.categories.push(category);
  return category;
}

export function removeCatalogItem(db: PortalsDb, portalId: string, id: string, kind: "product" | "category"): boolean {
  if (kind === "product") {
    const before = db.products.length;
    db.products = db.products.filter((p) => !(p.id === id && p.portalId === portalId));
    return db.products.length < before;
  }
  const before = db.categories.length;
  db.categories = db.categories.filter((c) => !(c.id === id && c.portalId === portalId));
  db.products = db.products.filter((p) => !(p.categoryId === id && p.portalId === portalId));
  return db.categories.length < before;
}

export { transitionOrder };
