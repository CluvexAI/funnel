// Client Portals — persistence. File-backed today, with the exact record shape of
// migrations/003_client_portals.sql so it can be swapped for a DB repository without
// touching the routes. Every mutation goes through `mutatePortalsDb` (one read →
// mutate → write cycle per call, mirroring the row-locked transactions of CP-8).

import { liveBillingState } from "./billing-state";
import { docIO } from "@/lib/insforge/doc-store";
import { categoryForTemplate } from "./categories";
import type {
  AppArtifact,
  AppAssetLink,
  AppBuild,
  AppInstallEvent,
  AppSigningKey,
  ClientPortal,
  CreateJob,
  CreditLedgerEntry,
  MobileApp,
  NotificationLogEntry,
  PortalsDb,
  PortalApp,
  PortalBilling,
  PortalCategory,
  PortalCustomer,
  PortalDomain,
  PortalInquiry,
  PortalOrder,
  PortalProduct,
  PortalSession,
  PortalSettings,
  PortalInvoice,
  PortalExpense,
  InvoiceSettings,
  PortalOffers,
  PortalWhatsappStore,
  PortalPricing,
  PortalAuditEntry,
  PortalCard,
  PortalCardLinks,
  PortalNotificationSummary,
  SnapshotRecord,
  WhatsappTemplate,
} from "./types";

// Seeded to 1,240 Build Credits — the balance shown across the console, which is why a
// first portal is created **Due** until the agency tops up (plan §2/§8, D1).
export const SEED_CREDIT_BALANCE = 1240;

export const DEFAULT_PRICING: PortalPricing = {
  id: "pricing-portal-year",
  name: "Client Portal — 1 year",
  credits: 1500,
  termMonths: 12,
  effectiveFrom: 0,
  effectiveTo: null,
};

export function emptyPortalsDb(): PortalsDb {
  const now = Date.now();
  return {
    version: 1,
    creditBalance: SEED_CREDIT_BALANCE,
    creditLedger: [
      {
        id: "led_seed",
        agencyId: "agency_demo",
        portalId: null,
        amount: SEED_CREDIT_BALANCE,
        type: "topup",
        balanceAfter: SEED_CREDIT_BALANCE,
        idempotencyKey: "seed-topup",
        actorId: "system",
        createdAt: now,
      },
    ],
    pricing: [{ ...DEFAULT_PRICING }],
    portals: [],
    billing: [],
    sessions: [],
    audit: [],
    domains: [],
    whatsappStores: [],
    whatsappTemplates: [],
    apps: [],
    mobileApps: [],
    appBuilds: [],
    appArtifacts: [],
    appSigningKeys: [],
    appInstallEvents: [],
    appAssetLinks: [],
    categories: [],
    products: [],
    customers: [],
    orders: [],
    inquiries: [],
    settings: [],
    invoices: [],
    expenses: [],
    invoiceSettings: [],
    offers: [],
    createJobs: [],
    notifications: [],
    snapshots: [],
    idempotency: {},
    resendEvents: [],
  };
}

// ─── Low-level file IO (env seam doubles as the test seam) ──────────────────

const io = docIO("client-portals", "PORTALS_STORE_PATH", "client-portals-store.json");

/** The first record for each key; a repeat of the same id (a record saved twice) is dropped so lists and keys stay unique. */
function uniqueBy<T>(list: T[], key: (x: T) => string): T[] {
  const seen = new Set<string>();
  return list.filter((x) => { const k = key(x); if (seen.has(k)) return false; seen.add(k); return true; });
}

function sanitize(raw: unknown): PortalsDb {
  const base = emptyPortalsDb();
  if (!raw || typeof raw !== "object") return base;
  const src = raw as Partial<PortalsDb>;
  const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
  return {
    version: 1,
    creditBalance: typeof src.creditBalance === "number" ? src.creditBalance : base.creditBalance,
    creditLedger: arr<CreditLedgerEntry>(src.creditLedger),
    pricing: arr<PortalPricing>(src.pricing).length > 0 ? arr<PortalPricing>(src.pricing) : base.pricing,
    portals: uniqueBy(arr<ClientPortal>(src.portals), (p) => p.id),
    billing: uniqueBy(arr<PortalBilling>(src.billing), (b) => b.portalId),
    sessions: arr<PortalSession>(src.sessions),
    audit: arr<PortalAuditEntry>(src.audit),
    domains: arr<PortalDomain>(src.domains),
    whatsappStores: arr<PortalWhatsappStore>(src.whatsappStores),
    whatsappTemplates: arr<WhatsappTemplate>(src.whatsappTemplates),
    apps: arr<PortalApp>(src.apps),
    mobileApps: arr<MobileApp>(src.mobileApps),
    appBuilds: arr<AppBuild>(src.appBuilds),
    appArtifacts: arr<AppArtifact>(src.appArtifacts),
    appSigningKeys: arr<AppSigningKey>(src.appSigningKeys),
    appInstallEvents: arr<AppInstallEvent>(src.appInstallEvents),
    appAssetLinks: arr<AppAssetLink>(src.appAssetLinks),
    categories: arr<PortalCategory>(src.categories),
    products: arr<PortalProduct>(src.products),
    customers: arr<PortalCustomer>(src.customers),
    orders: arr<PortalOrder>(src.orders),
    inquiries: arr<PortalInquiry>(src.inquiries),
    settings: arr<PortalSettings>(src.settings),
    invoices: arr<PortalInvoice>(src.invoices),
    expenses: arr<PortalExpense>(src.expenses),
    invoiceSettings: arr<InvoiceSettings>(src.invoiceSettings),
    offers: arr<PortalOffers>(src.offers),
    createJobs: arr<CreateJob>(src.createJobs),
    notifications: arr<NotificationLogEntry>(src.notifications),
    snapshots: arr<SnapshotRecord>(src.snapshots),
    idempotency:
      src.idempotency && typeof src.idempotency === "object" ? src.idempotency : {},
    resendEvents: arr<{ portalId: string; at: number }>(src.resendEvents),
  };
}

export function getPortalsDb(): PortalsDb {
  try {
    const raw = io.read();
    return raw == null ? emptyPortalsDb() : sanitize(raw);
  } catch {
    return emptyPortalsDb();
  }
}

function writePortalsDb(db: PortalsDb): void {
  io.write(db);
}

/** Single mutation gateway: read → mutate → write (row-lock analogue, CP-8).
 *  Returns whatever the mutator returns so callers can capture results atomically. */
export function mutatePortalsDb<T>(mutator: (db: PortalsDb) => T): T {
  const db = getPortalsDb();
  const result = mutator(db);
  writePortalsDb(db);
  return result;
}

/** Test seam — drop every record back to the seed. */
export function resetPortalsStore(): void {
  writePortalsDb(emptyPortalsDb());
}

// ─── IDs ────────────────────────────────────────────────────────────────────

export function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

// ─── Record accessors ───────────────────────────────────────────────────────

export function findPortal(db: PortalsDb, id: string): ClientPortal | null {
  return db.portals.find((p) => p.id === id) ?? null;
}

/** Live slug lookup — deleted portals never resolve. */
export function findPortalBySlug(db: PortalsDb, slug: string): ClientPortal | null {
  return db.portals.find((p) => p.slug === slug && p.status !== "deleted") ?? null;
}

/** Old-slug lookup inside the 90-day redirect window (CP-2). */
export function findPortalByPreviousSlug(db: PortalsDb, slug: string, now: number): ClientPortal | null {
  return (
    db.portals.find(
      (p) =>
        p.status !== "deleted" &&
        p.previousSlugs.some((s) => s.slug === slug && s.until > now),
    ) ?? null
  );
}

export function findBilling(db: PortalsDb, portalId: string): PortalBilling | null {
  return db.billing.find((b) => b.portalId === portalId) ?? null;
}

export function findSettings(db: PortalsDb, portalId: string): PortalSettings | null {
  return db.settings.find((s) => s.portalId === portalId) ?? null;
}

export function findApp(db: PortalsDb, portalId: string): PortalApp | null {
  return db.apps.find((a) => a.portalId === portalId) ?? null;
}

// ─── Android mobile app records (Store Studio ▸ Mobile App) ─────────────────

export function findMobileApp(db: PortalsDb, portalId: string): MobileApp | null {
  return db.mobileApps.find((a) => a.portalId === portalId) ?? null;
}

export function listAppBuilds(db: PortalsDb, appId: string): AppBuild[] {
  return db.appBuilds.filter((b) => b.appId === appId).sort((a, b) => b.createdAt - a.createdAt);
}

export function listAppArtifacts(db: PortalsDb, appId: string): AppArtifact[] {
  return db.appArtifacts.filter((a) => a.appId === appId).sort((a, b) => b.createdAt - a.createdAt);
}

/** The APK buyers download — newest non-revoked one wins (§10). */
export function latestApkArtifact(db: PortalsDb, appId: string): AppArtifact | null {
  return (
    db.appArtifacts
      .filter((a) => a.appId === appId && a.type === "apk" && a.revokedAt == null)
      .sort((a, b) => b.createdAt - a.createdAt)[0] ?? null
  );
}

export function findAppBuild(db: PortalsDb, buildId: string): AppBuild | null {
  return db.appBuilds.find((b) => b.id === buildId) ?? null;
}

export function findAppArtifact(db: PortalsDb, artifactId: string): AppArtifact | null {
  return db.appArtifacts.find((a) => a.id === artifactId) ?? null;
}

export function findSigningKey(db: PortalsDb, appId: string): AppSigningKey | null {
  return db.appSigningKeys.find((k) => k.appId === appId) ?? null;
}

export function findWhatsappStore(db: PortalsDb, portalId: string): PortalWhatsappStore | null {
  return db.whatsappStores.find((w) => w.portalId === portalId) ?? null;
}

export function activePricing(db: PortalsDb, now: number): PortalPricing {
  const eligible = db.pricing
    .filter((p) => p.effectiveFrom <= now && (p.effectiveTo == null || p.effectiveTo > now))
    .sort((a, b) => a.effectiveFrom - b.effectiveFrom);
  return eligible[eligible.length - 1] ?? db.pricing[0] ?? DEFAULT_PRICING;
}

export function listNotificationLog(db: PortalsDb, portalId: string): NotificationLogEntry[] {
  return db.notifications
    .filter((n) => n.portalId === portalId)
    .sort((a, b) => b.createdAt - a.createdAt);
}

/** Latest per-channel delivery status for the portal card chips. */
export function notificationSummary(db: PortalsDb, portalId: string): PortalNotificationSummary {
  const log = listNotificationLog(db, portalId);
  const last = (channel: "email" | "whatsapp") =>
    log.find((n) => n.channel === channel)?.status ?? null;
  return {
    email: last("email"),
    whatsapp: last("whatsapp"),
    failed: log.filter((n) => n.status === "failed").length,
  };
}

// ─── Presentation (routes may see this; codes never appear here) ────────────

export function originOf(): string {
  return (
    process.env.APP_ORIGIN ||
    process.env.NEXT_PUBLIC_APP_ORIGIN ||
    "http://localhost:3000"
  );
}

export function portalLinks(slug: string, origin = originOf()): PortalCardLinks {
  return {
    shopUrl: `${origin}/shop/${slug}`,
    ownerUrl: `${origin}/p/${slug}`,
  };
}

export function initialsOf(portal: ClientPortal): string {
  const a = (portal.businessName || portal.firstName || "?").trim().charAt(0).toUpperCase();
  const b = (portal.businessName || "").trim().split(/\s+/)[1]?.charAt(0)?.toUpperCase() || "";
  return `${a}${b}`.slice(0, 2) || "?";
}

/** Combined badge state — billing wins over lifecycle for "active" portals. */
export function displayStateOf(portal: ClientPortal, billing: PortalBilling | null, now: number): string {
  if (portal.status === "deleted") return "deleted";
  if (portal.status === "archived") return "archived";
  if (portal.status === "paused") return "paused";
  if (!billing) return "active";
  const live = liveBillingState(billing, now);
  if (live === "frozen") return "frozen";
  if (live === "due") {
    const daysLeft =
      billing.graceEndsAt != null ? Math.max(0, Math.ceil((billing.graceEndsAt - now) / 86_400_000)) : 0;
    return `due:${daysLeft}`;
  }
  return "active";
}

export function toPortalCard(db: PortalsDb, portal: ClientPortal, now: number): PortalCard {
  const billing = findBilling(db, portal.id);
  const settings = findSettings(db, portal.id);
  return {
    id: portal.id,
    storeOnly: portal.storeOnly === true,
    businessName: portal.businessName,
    initials: initialsOf(portal),
    niche: portal.niche,
    slug: portal.slug,
    previousSlugs: portal.previousSlugs.filter((s) => s.until > now),
    status: portal.status,
    deletedAt: portal.deletedAt ?? null,
    billing: {
      state: liveBillingState(billing, now),
      creditsAmount: billing?.creditsAmount ?? activePricing(db, now).credits,
      termStart: billing?.termStart ?? portal.createdAt,
      termEnd: billing?.termEnd ?? portal.createdAt,
      graceEndsAt: billing?.graceEndsAt ?? null,
      autoRenew: billing?.autoRenew ?? false,
      daysLeft:
        billing?.graceEndsAt != null
          ? Math.max(0, Math.ceil((billing.graceEndsAt - now) / 86_400_000))
          : billing?.termEnd != null
            ? Math.max(0, Math.ceil((billing.termEnd - now) / 86_400_000))
            : null,
    },
    displayState: displayStateOf(portal, billing, now),
    links: portalLinks(portal.slug),
    codeDigits: portal.codeDigits,
    codeChangedAt: portal.codeChangedAt,
    agencyCanReveal: portal.agencyCanReveal,
    exclusiveOwnerControl: settings?.exclusiveOwnerControl ?? false,
    notifications: notificationSummary(db, portal.id),
    lastOwnerLoginAt: portal.ownerFirstLoginAt,
    health: {
      whatsapp: findWhatsappStore(db, portal.id)?.status === "connected",
      appPublished: findApp(db, portal.id)?.publishedAt != null,
      products: db.products.filter((p) => p.portalId === portal.id).length,
    },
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
    includeSampleData: portal.includeSampleData,
    accountType: portal.accountType,
    snapshotId: portal.snapshotId,
    createdAt: portal.createdAt,
    updatedAt: portal.updatedAt,
  };
}

/** The snapshot record shape used by the picker (system + mine + imported). */
export function toSnapshotPublic(s: SnapshotRecord): Omit<SnapshotRecord, "configJson"> & {
  icon: string;
  hasSampleData: boolean;
  /** Create-flow business category this template belongs to (null = ask for the business type). */
  businessCategory: string | null;
} {
  return {
    id: s.id,
    name: s.name,
    category: s.category,
    thumbnailUrl: s.thumbnailUrl,
    setupGuideUrl: s.setupGuideUrl,
    type: s.type,
    ownerId: s.ownerId,
    schemaVersion: s.schemaVersion,
    isActive: s.isActive,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    icon: s.configJson?.app?.icon ?? "",
    hasSampleData: Boolean(s.configJson?.catalog),
    businessCategory: s.id === "snap_blank" ? null : categoryForTemplate(s.name, s.category),
  };
}
