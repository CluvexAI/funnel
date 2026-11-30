// Client Portals — record types. Mirrors migrations/003_client_portals.sql exactly so the
// file-backed repository in store.ts can be swapped for a DB without touching the routes.

// ─── Lifecycle & billing ─────────────────────────────────────────────────────

/** Lifecycle status of a portal (billing state lives on PortalBilling). */
/**
 * `setup_incomplete`: created, but the parity check found a missing module —
 * the portal is not marked ready and no links are sent until a repair passes.
 */
export type PortalStatus = "active" | "paused" | "archived" | "deleted" | "setup_incomplete";

/** Billing state — Due keeps service during grace, Frozen stops it (§8). */
export type BillingState = "paid" | "due" | "frozen" | "cancelled";

export type LedgerType = "charge" | "renewal" | "refund" | "adjustment" | "topup";

// ─── Core records ────────────────────────────────────────────────────────────

export interface PreviousSlug {
  slug: string;
  /** Old slug keeps redirecting until this timestamp (90 days, CP-2). */
  until: number;
}

import type { StoreAppearance } from "./appearance";

export interface ClientPortal {
  id: string;
  /** Made from Apps → Online Store: only the shop and its WhatsApp ordering, not the whole Client Portal. Such portals live under Online Store, not under Client Portals. */
  storeOnly?: boolean;
  agencyId: string;
  snapshotId: string;
  snapshotVersion: number;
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
  lat: number | null;
  lng: number | null;
  googlePlaceId: string | null;
  includeSampleData: boolean;
  accountType: string;
  slug: string;
  previousSlugs: PreviousSlug[];
  status: PortalStatus;
  /** Create-flow category id (lib/client-portals/categories.ts). `niche` stays the display text. */
  category?: string;
  /** sha256(salt$code) — validation only (CP-4). */
  accessCodeHash: string;
  /** AES-256-GCM copy for the agency reveal control (CP-4). */
  accessCodeEnc: string;
  codeDigits: number;
  codeChangedAt: number | null;
  codeFailedAttempts: number;
  codeLockedUntil: number | null;
  ownerFirstLoginAt: number | null;
  agencyCanReveal: boolean;
  clientId: string | null;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface PortalBilling {
  portalId: string;
  creditsAmount: number;
  state: BillingState;
  termStart: number;
  termEnd: number;
  graceEndsAt: number | null;
  autoRenew: boolean;
  lastLedgerId: string | null;
  lastReminderAt: number | null;
  /** Idempotent reminder keys already sent, e.g. "grace:30", "term:7". */
  remindersSent: string[];
}

export interface CreditLedgerEntry {
  id: string;
  agencyId: string;
  portalId: string | null;
  /** Negative for charges, positive for top-ups/refunds. */
  amount: number;
  type: LedgerType;
  balanceAfter: number;
  idempotencyKey: string;
  actorId: string;
  createdAt: number;
}

export interface PortalPricing {
  id: string;
  name: string;
  credits: number;
  termMonths: number;
  effectiveFrom: number;
  effectiveTo: number | null;
}

export interface PortalSession {
  id: string;
  portalId: string;
  deviceHash: string;
  ip: string;
  userAgent: string;
  remember: boolean;
  createdAt: number;
  expiresAt: number;
  revokedAt: number | null;
  /** Set when a client account opened this session (no access code typed): the account and its sign-in session. */
  authUserId?: string | null;
  authSessionId?: string | null;
}

export interface PortalAuditEntry {
  id: string;
  portalId: string | null;
  agencyId: string;
  actorType: "agency" | "owner" | "system";
  actorId: string;
  action: string;
  details: Record<string, unknown>;
  ip: string;
  createdAt: number;
}

export interface PortalDomain {
  id: string;
  portalId: string;
  hostname: string;
  type: "shop" | "owner";
  verificationToken: string;
  status: "pending" | "verified" | "failed";
  sslStatus: "none" | "issuing" | "active";
  verifiedAt: number | null;
  createdAt: number;
  /** Owner contact for the admin's final setup step (Store Studio → Domain). */
  contactName?: string;
  contactPhone?: string;
}

// ─── WhatsApp store (Cloud API adapter records) ─────────────────────────────

export interface PortalWhatsappStore {
  portalId: string;
  waNumber: string;
  wabaId: string;
  phoneNumberId: string;
  catalogId: string;
  /** AES-256-GCM access token — server-side only. */
  tokenEnc: string;
  status: "disconnected" | "connected" | "error";
  configJson: {
    greeting?: string;
    flow?: string[];
    closedReply?: string;
  };
  lastSyncAt: number | null;
  health: {
    ok: boolean;
    message: string;
    checkedAt: number;
  } | null;
}

export interface WhatsappTemplate {
  id: string;
  portalId: string;
  name: string;
  category: string;
  language: string;
  body: string;
  status: "approved" | "pending" | "rejected";
  rejectionReason: string | null;
}

// ─── Business app (PWA) ─────────────────────────────────────────────────────

export interface PortalApp {
  portalId: string;
  appName: string;
  iconUrl: string;
  themeJson: { primary: string; background: string };
  manifestJson: Record<string, unknown> | null;
  installUrl: string;
  qrCodeUrl: string;
  posterUrl: string;
  publishedAt: number | null;
  version: number;
}

// ─── Android mobile app (Store Studio ▸ Mobile App) ─────────────────────────
// Mirrors migrations/005_mobile_apps.sql (plan §12). The app is a templated
// WebView/TWA shell around the live shop; builds and artifacts are produced by
// lib/client-portals/android-build.ts.

export type MobileAppStatus = "draft" | "building" | "ready" | "failed" | "revoked";
export type AppBuildStatus = "queued" | "building" | "verifying" | "ready" | "failed";
export type AppArtifactType = "apk" | "studio_zip" | "play_kit" | "build_report" | "keystore";

/**
 * The store's launcher mark (plan §5.2 icon). Never a lock or placeholder
 * glyph: either the owner's uploaded logo or an auto-generated monogram on the
 * brand gradient. Rendered by lib/client-portals/app-icon.ts.
 */
export interface AppIconConfig {
  /** gradient | solid | outline — the owner's "Choose style" pick. */
  style: "gradient" | "solid" | "outline";
  /** Brand colour (theme primary) — background base. */
  background: string;
  /** Gradient end colour — derived violet by default. */
  secondary: string;
  /** Monogram / ring colour. */
  foreground: string;
  /** 1–2 character monogram, e.g. "KG". */
  monogram: string;
  /** Uploaded logo (PNG in /uploads), when the owner provided one. */
  logoUrl: string | null;
  /** Deterministic variation seed — "Regenerate" bumps it. */
  seed: number;
}

export interface MobileApp {
  id: string;
  portalId: string;
  platform: "android";
  /** Shell flavour — `webview` today; `twa` reserved for the Phase-2 shell. */
  mode: "webview" | "twa";
  /** applicationId — `com.cluvex.shop.{segment}`, locked after first publish. */
  packageName: string;
  appName: string;
  shortName: string;
  startUrl: string;
  originHost: string;
  icon: AppIconConfig;
  splash: { background: string };
  colors: { primary: string; background: string; statusBar: string };
  features: {
    callWhatsapp: boolean;
    appShortcuts: boolean;
    offlineNotice: boolean;
  };
  versionName: string;
  versionCode: number;
  status: MobileAppStatus;
  distribution: {
    /** "direct_apk" | "play" | "both" — what the Install App button offers. */
    channel: "direct_apk" | "play" | "both";
    playUrl: string | null;
    showInstallButton: boolean;
  };
  playAppSigning: boolean;
  keyCustody: "platform" | "owner";
  /** Hash of the native-affecting inputs of the last successful build (§5.2). */
  builtInputHash: string | null;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
  /** Package id becomes immutable once the app is published to Google Play (§5.2). */
  lockedPackageAt: number | null;
}

export interface AppBuild {
  id: string;
  appId: string;
  portalId: string;
  versionName: string;
  versionCode: number;
  trigger: "manual" | "auto_rebuild" | "rollback" | "on_demand";
  status: AppBuildStatus;
  startedAt: number | null;
  finishedAt: number | null;
  templateVersion: string;
  sdkVersions: { buildTools: string; platform: string };
  inputHash: string;
  /** Step-by-step build log (tail shown in Studio). */
  log: string[];
  error: { step?: string; message: string } | null;
  checks: Record<string, "pass" | "warn" | "fail">;
  builtBy: string;
  creditsCharged: number;
  createdAt: number;
}

export interface AppArtifact {
  id: string;
  buildId: string;
  appId: string;
  portalId: string;
  type: AppArtifactType;
  /** Path relative to .data/app-artifacts — never leaves the server raw. */
  storageKey: string;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  minSdk: number;
  targetSdk: number;
  /** Signing certificate SHA-256 fingerprint(s), hex (§7/§8). */
  certSha256: string[];
  createdAt: number;
  revokedAt: number | null;
  revokedReason: string | null;
}

export interface AppSigningKey {
  id: string;
  appId: string;
  purpose: "upload" | "direct_apk";
  alias: string;
  /** Keystore file path under .data/app-keys (platform-managed custody). */
  keystoreRef: string;
  /** AES-256-GCM keystore password (lib/client-portals/crypto.ts). */
  passwordEnc: string;
  certSha256: string;
  algorithm: string;
  createdAt: number;
  rotatedAt: number | null;
  exportedAt: number | null;
  exportedBy: string | null;
}

export interface AppInstallEvent {
  id: string;
  portalId: string;
  appId: string | null;
  event:
    | "install_button_view"
    | "install_click"
    | "apk_download"
    | "play_click"
    | "pwa_prompt_accepted"
    | "app_launch_first";
  /** android | ios | desktop — resolved from the user agent. */
  platform: string;
  androidVersion: string | null;
  /** shop | preview | install_page */
  source: string;
  createdAt: number;
}

export interface AppAssetLink {
  host: string;
  packageName: string;
  sha256Fingerprints: string[];
  updatedAt: number;
}

// ─── Owner workspace data ───────────────────────────────────────────────────

export interface PortalCategory {
  id: string;
  portalId: string;
  name: string;
  position: number;
}

export interface PortalProductVariant {
  name: string;
  options: string[];
}

export interface PortalProduct {
  id: string;
  portalId: string;
  categoryId: string | null;
  name: string;
  description: string;
  price: number;
  compareAtPrice?: number | null;
  type?: "menu_item" | "service" | "digital" | "physical";
  badges?: string[];
  source?: "manual" | "ai" | "whatsapp" | "template";
  status?: "draft" | "live";
  /** Confidence (0–1) of the AI generator that produced this item, when source is "ai". */
  aiConfidence?: number | null;
  currency: string;
  imageUrl: string;
  /** Extra product photos (the main photo is imageUrl — first photo wins). */
  images?: string[];
  /** YouTube video URL shown with the product (Store Studio ▸ Photos & Videos). */
  videoUrl?: string;
  /** "Pay what you want" pricing — buyers pick their own price in a range. */
  payWhatYouWant?: { enabled: boolean; min: number; max: number };
  tags: string[];
  variants: PortalProductVariant[];
  stock: number | null;
  isAvailable: boolean;
  position: number;
}

export interface PortalCustomer {
  id: string;
  portalId: string;
  name: string;
  phone: string;
  /** WhatsApp number when the buyer keeps one separate from their phone. */
  whatsapp?: string;
  email: string;
  channel: "web" | "whatsapp" | "app" | "table_qr" | "manual";
  optedIn: boolean;
  notes: string;
  createdAt: number;
}

export interface PortalOrderItem {
  productId: string;
  name: string;
  qty: number;
  price: number;
  notes?: string;
}

export type OrderStatus = "new" | "confirmed" | "preparing" | "ready" | "delivered" | "cancelled";
export type OrderChannel = "web" | "whatsapp" | "app" | "table_qr";
export type FulfillmentType = "delivery" | "pickup" | "dine_in";
export type PaymentMethod = "cod" | "upi" | "link" | "card";

export interface PortalOrder {
  id: string;
  portalId: string;
  customerId: string | null;
  channel: OrderChannel;
  items: PortalOrderItem[];
  subtotal: number;
  tax: number;
  deliveryFee: number;
  total: number;
  paymentMethod: PaymentMethod;
  paymentStatus: "pending" | "paid" | "failed";
  fulfillmentType: FulfillmentType;
  address: { line1?: string; city?: string; zip?: string; phone?: string } | null;
  status: OrderStatus;
  notes: string;
  createdAt: number;
  updatedAt: number;
}

/**
 * A configurable enquiry-form field (Store Studio → Sell / Inquiry → Form
 * fields). The product name is always included automatically and is not part
 * of this list.
 */
export interface InquiryField {
  id: string;
  label: string;
  type: "name" | "phone" | "email" | "date" | "time" | "text" | "textarea";
  required: boolean;
  enabled: boolean;
}

export type InquiryStatus = "new" | "contacted" | "closed";

/**
 * An enquiry a buyer sent from the shop's enquiry form (Store Studio → Sell / Inquiry).
 * `answers` is a snapshot of what they filled in, labelled as the form showed it, so the owner
 * still sees the right labels even if the form is redesigned later.
 */
export interface PortalInquiry {
  id: string;
  portalId: string;
  customerId: string | null;
  productId: string;
  productName: string;
  name: string;
  phone: string;
  email: string;
  answers: { fieldId: string; label: string; type: InquiryField["type"]; value: string }[];
  status: InquiryStatus;
  createdAt: number;
  updatedAt: number;
}

/** Store Studio → Checkout: fulfilment, extra questions, taxes, QR, invoices, map. */
export interface CheckoutSettings {
  fulfillment: "delivery" | "pickup" | "digital";
  questions: { id: string; label: string; required: boolean }[];
  gstEnabled: boolean;
  gstPercent: number;
  extraCharges: { id: string; label: string; type: "flat" | "percent"; value: number }[];
  paymentQrUrl: string;
  paymentNote: string;
  autoInvoice: boolean;
  invoiceMethods: { upi: boolean; phonepe: boolean; bank: boolean; cod: boolean };
  invoiceNote: string;
  showMap: boolean;
}

export interface PortalSettings {
  portalId: string;
  hours: Record<string, { open: string; close: string; closed: boolean }>;
  /** Store Studio → Checkout panel (absent = defaults). */
  checkout?: CheckoutSettings;
  delivery: {
    enabled: boolean;
    fee: number;
    radiusKm: number;
    freeAbove: number | null;
    /** Minimum order value (Store Studio → Checkout). */
    minOrder?: number;
  };
  payments: {
    cod: boolean;
    upi: boolean;
    upiId: string;
    links: boolean;
    /** Accept cards/netbanking via the configured gateway (Store Studio → Payment). */
    card?: boolean;
    /** Hosted payment-link provider. Absent/"none" = UPI links only. */
    gateway?: "none" | "razorpay" | "stripe";
    /**
     * Gateway API credentials (Store Studio → Payment). Server-side only —
     * createPaymentLink uses them to mint hosted links; they are never part of
     * the public ShopCatalog (locked by shop-isolation.test.ts).
     */
    /** A UPI / PhonePe / GPay QR code image the buyer scans to pay (Store Studio → Payment). */
    qrUrl?: string;
    /** A short note shown with the payment details ("Scan to pay, then send a screenshot on WhatsApp"). */
    note?: string;
    razorpayKeyId?: string;
    razorpayKeySecret?: string;
    stripePublishableKey?: string;
    stripeSecretKey?: string;
  };
  notifications: {
    email: boolean;
    whatsapp: boolean;
    newOrderAlerts: boolean;
  };
  /**
   * Store ordering mode (Store Studio → Sell / Inquiry): "instant" lets buyers
   * add products/services and checkout — a payment link is shared on WhatsApp;
   * "inquiry" turns every CTA into a WhatsApp enquiry. Absent = "instant".
   */
  ordering?: {
    mode: "instant" | "inquiry";
    /** WhatsApp One-Tap Order: pre-fill items & total in the message. */
    whatsappOneTap: boolean;
  };
  /**
   * Enquiry form design (Store Studio → Sell / Inquiry): the CTA label and the
   * form shown when a buyer opens a product in Inquiry mode. Absent = defaults.
   */
  inquiry?: {
    /** CTA label on product cards ("Inquire"). */
    buttonLabel: string;
    /** Form heading ("Send an enquiry"). */
    formTitle: string;
    /** Form subheading ("Fill in your details and we'll get back to you shortly."). */
    formSubtitle: string;
    /** Submit button label ("Send enquiry"). */
    submitLabel: string;
    /** Shown after submit ("Thanks! We've received your enquiry…"). */
    successMessage: string;
    /** Enabled fields, in display order (product name is always included). */
    fields: InquiryField[];
  };
  /**
   * AI Content Agent output (Store Studio → AI Content Agent): the buyer-facing
   * story and media. Absent = the shop falls back to defaults. `null` in a
   * settings patch clears it.
   */
  content?: {
    /** Short slogan shown under the store name. */
    tagline: string;
    /** About / story paragraph shown on the shop. */
    story: string;
    /** Selling-point chips ("Family recipes since 1998"). */
    highlights: string[];
    /** AI-generated hero/cover art (/api/uploads/… or https://). */
    coverImageUrl: string;
    /** AI-generated brand video (/api/uploads/… or https://). */
    videoUrl: string;
    /** Which engine wrote the copy ("claude" | "builtin"). */
    engine: string;
    generatedAt: number;
  } | null;
  /**
   * Storefront editor output (Store Studio → Storefront): hero messaging,
   * shoppable catalogue photos, the "Open for orders" switch, contact handles
   * and footer policies. Absent = defaults.
   */
  storefront?: {
    /** Hero heading above the catalogue ("Shop Our Digital Products"). */
    heroHeading: string;
    /** Hero subheading ("Simple digital tools, templates, and software…"). */
    heroSubheading: string;
    /** Shoppable catalogue photos (carousel — tag products on top). */
    catalogueImages: string[];
    /** "Open for orders" master switch — false pauses ordering on the shop. */
    openForOrders: boolean;
    /** WhatsApp number buyers order / message to. */
    whatsapp: string;
    /** Footer & policies copy — clear expectations build buyer trust. */
    policies: { refund: string; terms: string; privacy: string };
  };
  /**
   * Design-token appearance (Store Studio → Appearance): palette, layout,
   * finish, background, fonts and sizes — validated against the registries in
   * lib/client-portals/appearance.ts. Absent = template defaults.
   */
  appearance?: StoreAppearance;
  branding: {
    primary: string;
    logoUrl: string | null;
    tagline: string;
    /**
     * Store canvas background (Store Studio → Appearance → BACKGROUND):
     * "template", a STORE_BACKGROUNDS id, or "custom:#RRGGBB". Absent = template.
     */
    background?: string;
    /**
     * Store template look id (Store Studio → Appearance → TEMPLATE), one of
     * STORE_TEMPLATES in lib/client-portals/store-templates.ts. Absent = the
     * default first template.
     */
    templateKey?: string;
  };
  /** Owner took exclusive code control — agency may reset but never reveal (§9). */
  exclusiveOwnerControl: boolean;
  /**
   * Connected Google Business Profile (Store Studio → Google Reviews). Only the
   * Place ID and public listing name are stored — no tokens, no owner PII. When
   * set, the reviews widget pulls the listing's real reviews and shows the
   * 5-star ones automatically. `null` in a settings patch means disconnect.
   */
  googleBusiness?: {
    placeId: string;
    name: string;
    address: string;
    connectedAt: number;
  } | null;
}

// ─── Notifications ──────────────────────────────────────────────────────────

export type NotificationChannel = "email" | "whatsapp" | "inapp";
export type NotificationStatus = "queued" | "sent" | "delivered" | "failed";

export interface NotificationLogEntry {
  id: string;
  portalId: string | null;
  agencyId: string;
  channel: NotificationChannel;
  template: string;
  recipient: string;
  subject: string;
  body: string;
  status: NotificationStatus;
  providerMessageId: string | null;
  error: string | null;
  createdAt: number;
  deliveredAt: number | null;
  /** Real email sends tried so far (retried by the cron tick up to 3 times). */
  attempts?: number;
}

// ─── Snapshots ──────────────────────────────────────────────────────────────

export type SnapshotType = "system" | "mine" | "imported";

export interface SnapshotCatalogItem {
  name: string;
  description: string;
  price: number;
  image?: string;
  tags?: string[];
}

export interface SnapshotConfig {
  schemaVersion: number;
  name: string;
  category: string;
  thumbnail: string;
  setupGuideUrl: string;
  shop: {
    theme: { primary: string; background: string; accent: string; style: string };
    pages: string[];
    layout: { hero: string; sections: string[]; showPrices: boolean };
  };
  app: {
    name: string;
    icon: string;
    theme: { primary: string; background: string };
    home: string[];
  };
  whatsapp: {
    greeting: string;
    flow: string[];
    templates: { name: string; body: string }[];
  };
  /** Sample data — only seeded when "Include sample data" is on (CP-9). */
  catalog?: {
    categories: { name: string; items: SnapshotCatalogItem[] }[];
  };
  variables: string[];
}

export interface SnapshotRecord {
  id: string;
  name: string;
  category: string;
  thumbnailUrl: string;
  setupGuideUrl: string;
  type: SnapshotType;
  ownerId: string | null;
  schemaVersion: number;
  configJson: SnapshotConfig;
  isActive: boolean;
  createdAt: number;
  updatedAt: number;
}

// ─── Presented (API) shapes ─────────────────────────────────────────────────

export interface PortalCardLinks {
  shopUrl: string;
  ownerUrl: string;
}

export interface PortalNotificationSummary {
  email: NotificationStatus | null;
  whatsapp: NotificationStatus | null;
  failed: number;
}

/** Everything the portal card renders — never includes the code itself. */
export interface PortalCard {
  id: string;
  /** An Online Store (see ClientPortal.storeOnly). */
  storeOnly: boolean;
  businessName: string;
  initials: string;
  niche: string;
  slug: string;
  previousSlugs: PreviousSlug[];
  status: PortalStatus;
  /** When it was moved to the Bin (null otherwise). */
  deletedAt: number | null;
  billing: {
    state: BillingState;
    creditsAmount: number;
    termStart: number;
    termEnd: number;
    graceEndsAt: number | null;
    autoRenew: boolean;
    daysLeft: number | null;
  };
  /** "due" | "frozen" | "paused" | "archived" | "deleted" | "active" */
  displayState: string;
  links: PortalCardLinks;
  codeDigits: number;
  codeChangedAt: number | null;
  agencyCanReveal: boolean;
  exclusiveOwnerControl: boolean;
  notifications: PortalNotificationSummary;
  lastOwnerLoginAt: number | null;
  health: {
    whatsapp: boolean;
    appPublished: boolean;
    products: number;
  };
  contact: {
    ownerName: string;
    email: string;
    phone: string;
    website: string;
  };
  address: {
    address: string;
    city: string;
    state: string;
    country: string;
    zip: string;
  };
  includeSampleData: boolean;
  accountType: string;
  snapshotId: string;
  createdAt: number;
  updatedAt: number;
}

export interface OwnerSessionInfo {
  portalId: string;
  slug: string;
  businessName: string;
  firstLogin: boolean;
  expiresAt: number;
}

// ─── Store shape ────────────────────────────────────────────────────────────

// ─── Owner invoicing ("InvoiceFlow") ────────────────────────────────────────

export type InvoiceStatus = "unpaid" | "partial" | "overdue" | "paid";

export interface InvoiceLineItem {
  description: string;
  qty: number;
  /** Unit of measure: pcs, kg, ton, litre, … (absent on older invoices). */
  unit?: string;
  rate: number;
  /** Per-item GST %; falls back to the invoice-level rate. */
  gstPercent?: number;
  /** HSN / SAC code. */
  hsn?: string;
}

export type InvoicePaymentMode = "cash" | "online";

export interface PortalInvoice {
  id: string;
  portalId: string;
  number: string;
  customerName: string;
  customerPhone: string;
  customerBusiness?: string;
  customerGstin?: string;
  customerEmail?: string;
  customerAddress?: string;
  /** How the customer pays / paid. */
  paymentMode?: InvoicePaymentMode;
  /** UPI / transaction reference for online payments. */
  paymentRef?: string;
  items: InvoiceLineItem[];
  gstPercent: number;
  gstMode: "cgst_sgst" | "igst";
  subtotal: number;
  gstAmount: number;
  total: number;
  paidAmount: number;
  issueDate: number;
  dueDate: number;
  notes: string;
  createdAt: number;
  updatedAt: number;
}

export interface PortalExpense {
  id: string;
  portalId: string;
  title: string;
  amount: number;
  category: string;
  date: number;
  note: string;
  createdAt: number;
}

export interface InvoiceSettings {
  portalId: string;
  businessName: string;
  gstin: string;
  defaultGst: number;
  gstFormat: "cgst_sgst" | "igst";
  prefix: string;
  address: string;
  phone: string;
  email: string;
  reminderTone: "friendly" | "formal" | "urgent";
  nextNumber: number;
}

// ─── Owner offers (Offer tab: VIP · Pay What You Want · Giveaway · LeadFlow) ──

export interface VipMember {
  id: string;
  name: string;
  phone: string;
  /** The unlock code the member enters on the store. */
  code: string;
  joinedAt: number;
}
export interface VipClaim {
  id: string;
  memberId: string;
  memberName: string;
  reward: string;
  claimedAt: number;
}
export interface VipOffer {
  active: boolean;
  price: number;
  discountPct: number;
  cardTitle: string;
  cardSubtitle: string;
  validThru: string;
  note: string;
  perks: string[];
  /** Claimable "member journey" rewards. */
  rewards: string[];
  members: VipMember[];
  claims: VipClaim[];
}

export interface PwywOffer {
  active: boolean;
  bannerTitle: string;
  bannerMessage: string;
}

export interface GiveawayAction {
  id: string;
  kind: "instagram" | "facebook" | "share" | "refer" | "visit" | "buy" | "feedback";
  label: string;
  points: number;
  link: string;
}
export interface GiveawayEntry {
  id: string;
  name: string;
  phone: string;
  answers: Record<string, string>;
  /** Ids of the earn-actions this entrant completed. */
  done: string[];
  points: number;
  createdAt: number;
}
export interface GiveawayOffer {
  active: boolean;
  prize: string;
  title: string;
  photoUrl: string;
  actions: GiveawayAction[];
  questions: { id: string; label: string }[];
  cadence: "daily" | "weekly" | "monthly";
  /** datetime-local value, e.g. 2026-11-04T20:00 */
  announceAt: string;
  consolation: { mode: "code" | "auto"; label: string; code: string; validUntil: string };
  launchedAt: number | null;
  entries: GiveawayEntry[];
  winner: { entryId: string; name: string; phone: string; points: number; pickedAt: number } | null;
}

export interface LeadCampaign {
  id: string;
  name: string;
  /** ₹ a referrer earns per qualified lead. */
  leadPrice: number;
  fields: string[];
  active: boolean;
  createdAt: number;
}
export interface LeadReferrer {
  id: string;
  name: string;
  phone: string;
  /** Tracking code used in the referrer's unique link. */
  code: string;
  createdAt: number;
}
export interface LeadRecord {
  id: string;
  campaignId: string;
  referrerId: string | null;
  name: string;
  phone: string;
  email: string;
  city: string;
  message: string;
  status: "new" | "qualified" | "converted" | "rejected";
  createdAt: number;
}
export interface LeadPayout {
  id: string;
  referrerId: string;
  amount: number;
  note: string;
  paidAt: number;
}
export interface LeadflowOffer {
  campaigns: LeadCampaign[];
  referrers: LeadReferrer[];
  leads: LeadRecord[];
  payouts: LeadPayout[];
}

export interface PortalOffers {
  portalId: string;
  vip: VipOffer;
  pwyw: PwywOffer;
  giveaway: GiveawayOffer;
  leadflow: LeadflowOffer;
}

// ─── Portal creation jobs (real build progress) ─────────────────────────────

export type CreateStageStatus = "pending" | "running" | "done" | "failed";
export interface CreateStage {
  id: string;
  label: string;
  status: CreateStageStatus;
  /** Parity-contract features provisioned by this stage. */
  featureIds: string[];
  at: number | null;
  /** What actually happened, e.g. catalogue: "ai" | "template-fallback: <reason>". */
  detail?: string;
}
export interface CreateJob {
  id: string;
  agencyId: string;
  idempotencyKey: string;
  prompt: string;
  category: string | null;
  status: "running" | "done" | "failed" | "needs_category" | "setup_incomplete";
  stages: CreateStage[];
  portalId: string | null;
  parity: { total: number; passed: number; failures: { id: string; reason: string }[] } | null;
  error: string | null;
  /** Live route probe results (after activation) — see parity-probe.ts. */
  probe?: { featureId: string; url: string; status: number; ok: boolean; ms: number; note?: string }[];
  /** The fixed amount added to the due balance (or charged) — never animated. */
  dueCredits: number;
  createdAt: number;
  finishedAt: number | null;
}

export interface PortalsDb {
  version: 1;
  creditBalance: number;
  creditLedger: CreditLedgerEntry[];
  pricing: PortalPricing[];
  portals: ClientPortal[];
  billing: PortalBilling[];
  sessions: PortalSession[];
  audit: PortalAuditEntry[];
  domains: PortalDomain[];
  whatsappStores: PortalWhatsappStore[];
  whatsappTemplates: WhatsappTemplate[];
  apps: PortalApp[];
  mobileApps: MobileApp[];
  appBuilds: AppBuild[];
  appArtifacts: AppArtifact[];
  appSigningKeys: AppSigningKey[];
  appInstallEvents: AppInstallEvent[];
  appAssetLinks: AppAssetLink[];
  categories: PortalCategory[];
  products: PortalProduct[];
  customers: PortalCustomer[];
  orders: PortalOrder[];
  /** Enquiries sent from the shop's enquiry form (Inquiry ordering mode). */
  inquiries: PortalInquiry[];
  settings: PortalSettings[];
  invoices: PortalInvoice[];
  expenses: PortalExpense[];
  invoiceSettings: InvoiceSettings[];
  offers: PortalOffers[];
  createJobs: CreateJob[];
  notifications: NotificationLogEntry[];
  snapshots: SnapshotRecord[];
  idempotency: Record<string, { portalId: string; createdAt: number }>;
  /** Resend rate-limit bookkeeping (5 per portal per hour, §13). */
  resendEvents: { portalId: string; at: number }[];
}
