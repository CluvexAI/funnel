// Client Portals — typed fetch helpers for the console and public pages.

import type {
  CreditLedgerEntry,
  InvoiceSettings,
  PortalOffers,
  PortalExpense,
  PortalInvoice,
  NotificationLogEntry,
  PortalApp,
  PortalAuditEntry,
  PortalCard,
  PortalCategory,
  PortalCustomer,
  PortalInquiry,
  PortalOrder,
  PortalPricing,
  PortalProduct,
  PortalSettings,
  SnapshotRecord,
} from "@/lib/client-portals/types";
import type { ShopCatalog } from "@/lib/client-portals/shop";
import type { PlaceSuggestion } from "@/lib/client-portals/places";

export class ApiError extends Error {
  code: string;
  status: number;
  payload: Record<string, unknown>;
  constructor(message: string, code: string, status: number, payload: Record<string, unknown> = {}) {
    super(message);
    this.code = code;
    this.status = status;
    this.payload = payload;
  }
}

async function api<T extends Record<string, unknown>>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  let payload: Record<string, unknown> = {};
  try {
    payload = (await res.json()) as Record<string, unknown>;
  } catch {
    payload = {};
  }
  if (!res.ok || payload.ok === false) {
    throw new ApiError(
      String(payload.error ?? `Request failed (${res.status})`),
      String(payload.code ?? "error"),
      res.status,
      payload,
    );
  }
  return payload as T;
}

// ─── Places autocomplete (create wizard — Find Address) ──────────────────────

export interface PlacesSearchResponse extends Record<string, unknown> {
  configured: boolean;
  suggestions: PlaceSuggestion[];
  error?: string;
}

export function searchPlaces(q: string): Promise<PlacesSearchResponse> {
  return api<PlacesSearchResponse>(`/api/places?q=${encodeURIComponent(q)}`);
}

// ─── Agency console ─────────────────────────────────────────────────────────

export interface PortalsResponse extends Record<string, unknown> {
  portals: PortalCard[];
  /** Deleted portals (30 days, then removed for good). */
  bin: PortalCard[];
  creditBalance: number;
}

export function listPortals(): Promise<PortalsResponse> {
  return api<PortalsResponse>("/api/client-portals");
}

export interface OverviewResponse extends Record<string, unknown> {
  creditBalance: number;
  pricing: PortalPricing;
  ledger: CreditLedgerEntry[];
  notifications: NotificationLogEntry[];
  audit: PortalAuditEntry[];
}

export function fetchOverview(): Promise<OverviewResponse> {
  return api<OverviewResponse>("/api/client-portals/overview");
}

export interface CreatePortalPayload extends Record<string, unknown> {
  snapshotId: string;
  firstName: string;
  lastName: string;
  email: string;
  businessName: string;
  niche: string;
  /** Create-flow category id; omitted when the business type is custom ("Other"). */
  category?: string;
  /** The snapshot template's name — extra context for the AI agent. */
  templateName?: string;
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
  slug?: string;
  codeDigits?: number;
  idempotencyKey: string;
}

export function createPortal(input: CreatePortalPayload): Promise<{ portal: PortalCard; charged: number; billingState: string }> {
  return api("/api/client-portals", { method: "POST", body: JSON.stringify(input) });
}

export function patchPortal(id: string, patch: Record<string, unknown>): Promise<{ portal: PortalCard; slugChanged: boolean }> {
  return api(`/api/client-portals/${id}`, { method: "PATCH", body: JSON.stringify(patch) });
}

export function lifecycleAction(
  id: string,
  action: "pause" | "resume" | "archive" | "restore" | "delete" | "purge",
  confirmName?: string,
): Promise<{ message: string; portal: PortalCard | null }> {
  return api(`/api/client-portals/${id}/lifecycle`, {
    method: "POST",
    body: JSON.stringify({ action, confirmName }),
  });
}

export function payPortal(id: string): Promise<{ billing: unknown; portal: PortalCard }> {
  return api(`/api/client-portals/${id}/pay`, { method: "POST", body: "{}" });
}

export function resendLinks(id: string): Promise<{ message: string }> {
  return api(`/api/client-portals/${id}/resend-links`, { method: "POST", body: "{}" });
}

export function codeAction(id: string, action: "change" | "reset" | "reveal", newCode?: string): Promise<{ code?: string; message?: string; autoHideMs?: number }> {
  return api(`/api/client-portals/${id}/code`, { method: "POST", body: JSON.stringify({ action, newCode }) });
}

export function fetchPortalLog(id: string): Promise<{ notifications: NotificationLogEntry[]; audit: PortalAuditEntry[] }> {
  return api(`/api/client-portals/${id}`);
}

export function runBillingJobs(): Promise<{ frozen: number; renewed: number; reminders: number }> {
  return api("/api/client-portals/billing-jobs", { method: "POST", body: "{}" });
}

// ─── Snapshots ──────────────────────────────────────────────────────────────

export interface SnapshotPublic extends Record<string, unknown> {
  id: string;
  name: string;
  category: string;
  type: SnapshotRecord["type"];
  thumbnailUrl: string;
  icon: string;
  hasSampleData: boolean;
  businessCategory?: string | null;
  setupGuideUrl: string;
}

export function listSnapshots(tab: string, q: string): Promise<{ snapshots: SnapshotPublic[] }> {
  const params = new URLSearchParams({ tab, q });
  return api(`/api/snapshots?${params.toString()}`);
}

export function fetchSnapshot(id: string): Promise<{ snapshot: SnapshotPublic; guide: { steps: string[] } }> {
  return api(`/api/snapshots/${id}`);
}

export function importSnapshot(json: string, fileName: string): Promise<{ snapshot: SnapshotPublic; warnings: string[] }> {
  return api("/api/snapshots/import", { method: "POST", body: JSON.stringify({ json, fileName }) });
}

export function savePortalAsSnapshot(portalId: string): Promise<{ snapshot: SnapshotPublic }> {
  return api(`/api/snapshots/from-portal/${portalId}`, { method: "POST", body: "{}" });
}

export function exportSnapshotUrl(id: string): string {
  return `/api/snapshots/${id}/export`;
}

// ─── Owner workspace ────────────────────────────────────────────────────────

export interface WorkspaceResponse extends Record<string, unknown> {
  workspace: {
    portal: {
      id: string;
      businessName: string;
      niche: string;
      slug: string;
      contact: { ownerName: string; email: string; phone: string; website: string };
      address: { address: string; city: string; state: string; country: string; zip: string };
      status: string;
      billingState: string;
      shouldChangeCode: boolean;
      timezone: string;
      accountType: string;
      category?: string;
    };
    links: { shopUrl: string; ownerUrl: string };
    settings: PortalSettings | null;
    categories: PortalCategory[];
    products: PortalProduct[];
    orders: (PortalOrder & { customerName: string; customerPhone: string })[];
    customers: PortalCustomer[];
    inquiries: PortalInquiry[];
    whatsapp: {
      status: string;
      waNumber: string;
      wabaId: string;
      lastSyncAt: number | null;
      health: { ok: boolean; message: string; checkedAt: number } | null;
      templates: { id: string; name: string; body: string; status: string }[];
    } | null;
    app: PortalApp | null;
    revenue: { total: number; orders: number; pending: number };
  };
}

export function fetchWorkspace(slug: string): Promise<WorkspaceResponse> {
  return api(`/api/p/${slug}/workspace`);
}

export function patchWorkspace(slug: string, body: Record<string, unknown>): Promise<WorkspaceResponse & { message: string }> {
  return api(`/api/p/${slug}/workspace`, { method: "PATCH", body: JSON.stringify(body) });
}

export function ownerAuth(
  slug: string,
  body: { code?: string; remember?: boolean; captchaAnswer?: number },
): Promise<Record<string, unknown>> {
  return api(`/api/p/${slug}/auth`, { method: "POST", body: JSON.stringify(body) });
}

export function ownerAuthStatus(slug: string): Promise<Record<string, unknown>> {
  return api(`/api/p/${slug}/auth`);
}

export function ownerLogout(slug: string): Promise<Record<string, unknown>> {
  return api(`/api/p/${slug}/auth`, { method: "DELETE" });
}

export function whatsappAction(slug: string, body: Record<string, unknown>): Promise<WorkspaceResponse & { message: string; results?: unknown[]; orderId?: string }> {
  return api(`/api/p/${slug}/whatsapp`, { method: "POST", body: JSON.stringify(body) });
}

export function publishApp(slug: string, body: Record<string, unknown> = {}): Promise<WorkspaceResponse & { message: string }> {
  return api(`/api/p/${slug}/app`, { method: "POST", body: JSON.stringify(body) });
}

/**
 * Owner-authenticated download of the Android Studio project for a portal.
 * Plain same-origin URL so it can be an <a href> — the browser sends the code
 * gate session cookie and the Content-Disposition header triggers the download.
 */
export function androidProjectUrl(slug: string): string {
  return `/api/p/${slug}/android-project`;
}

// ─── Store Studio ▸ Mobile App (Android APK pipeline) ──────────────────────

export interface MobileAppBuildView extends Record<string, unknown> {
  id: string;
  versionName: string;
  versionCode: number;
  trigger: string;
  status: "queued" | "building" | "verifying" | "ready" | "failed";
  startedAt: number | null;
  finishedAt: number | null;
  error: { step?: string; message: string } | null;
  checks: Record<string, "pass" | "warn" | "fail">;
  builtBy: string;
  log: string[];
  createdAt: number;
}

export interface MobileAppArtifactView extends Record<string, unknown> {
  id: string;
  buildId: string;
  type: "apk" | "studio_zip" | "play_kit" | "build_report" | "keystore";
  fileName: string;
  sizeBytes: number;
  sha256: string;
  minSdk: number;
  targetSdk: number;
  certSha256: string[];
  revokedAt: number | null;
  createdAt: number;
  downloadUrl: string;
}

export interface MobileAppChecklistItem extends Record<string, unknown> {
  id: string;
  label: string;
  state: "done" | "todo" | "warn";
  hint: string;
}

export interface MobileAppIconView extends Record<string, unknown> {
  style: "gradient" | "solid" | "outline";
  background: string;
  secondary: string;
  foreground: string;
  monogram: string;
  logoUrl: string | null;
  seed: number;
}

export interface StorefrontView extends Record<string, unknown> {
  kind: "custom_domain" | "subdomain" | "shared";
  host: string;
  origin: string;
  /** The public launch URL the app opens (storefront home — never an owner path). */
  launchUrl: string;
  configuredLaunchUrl: string;
  valid: boolean;
  errors: string[];
  dedicated: boolean;
  assetlinksUrl: string;
  verification: { status: "verified" | "skipped" | "failed" | "pending"; message: string };
  originHealth: { reachable: boolean; tlsValid: boolean; message: string };
}

export interface MobileAppResponse extends Record<string, unknown> {
  app: {
    id: string;
    packageName: string;
    appName: string;
    shortName: string;
    versionName: string;
    versionCode: number;
    startUrl: string;
    status: "draft" | "building" | "ready" | "failed" | "revoked";
    icon: MobileAppIconView;
    features: { callWhatsapp: boolean; appShortcuts: boolean; offlineNotice: boolean };
    distribution: { channel: "direct_apk" | "play" | "both"; playUrl: string | null; showInstallButton: boolean };
    keyCustody: "platform" | "owner";
    lockedPackageAt: number | null;
  };
  needsRebuild: boolean;
  currentInputHash: string;
  building: boolean;
  storefront: StorefrontView;
  builds: MobileAppBuildView[];
  artifacts: MobileAppArtifactView[];
  checklist: MobileAppChecklistItem[];
  urls: { shopUrl: string; installPageUrl: string; apkUrl: string; privacyUrl: string };
}

export function fetchMobileApp(slug: string): Promise<MobileAppResponse> {
  return api<MobileAppResponse>(`/api/p/${slug}/studio/mobile-app`);
}

export function saveMobileApp(slug: string, patch: Record<string, unknown>): Promise<MobileAppResponse & { message: string }> {
  return api(`/api/p/${slug}/studio/mobile-app`, { method: "PUT", body: JSON.stringify(patch) });
}

export function startMobileAppBuild(slug: string, body: { reason?: string; versionName?: string } = {}): Promise<{ buildId: string; status: string }> {
  return api(`/api/p/${slug}/studio/mobile-app/build`, { method: "POST", body: JSON.stringify(body) });
}

export interface AppBuildResponse extends Record<string, unknown> {
  build: MobileAppBuildView;
  running: boolean;
  artifacts: { id: string; type: string; fileName: string; sizeBytes: number; sha256: string; downloadUrl: string }[];
}

export function fetchMobileAppBuild(slug: string, buildId: string): Promise<AppBuildResponse> {
  return api<AppBuildResponse>(`/api/p/${slug}/studio/mobile-app/builds/${buildId}`);
}

/** Public APK download — same-origin so a plain <a download> triggers the file. */
export function appApkUrl(slug: string): string {
  return `/app/${slug}/android.apk`;
}

// ─── Google Business Profile reviews (Store Studio → Google Reviews) ─────────
// Google has no API to create reviews — "Write a review" deep-links to Google's
// own review dialog; this connection only READS reviews and filters to 5-star.

export interface GoogleBusinessInfo {
  placeId: string;
  name: string;
  address?: string;
  connectedAt?: number;
}

export interface GoogleReviewItem {
  author: string;
  authorUrl: string;
  rating: number;
  text: string;
  publishTime: string | null;
}

export interface GoogleReviewsState extends Record<string, unknown> {
  ok: boolean;
  connected: boolean;
  business?: GoogleBusinessInfo;
  writeReviewUrl: string | null;
  configured?: boolean;
  place?: { name: string; rating: number | null; reviewCount: number | null; googleMapsUri: string } | null;
  reviews?: GoogleReviewItem[];
  totalFetched?: number;
  error?: string;
}

export interface BusinessMatch {
  placeId: string;
  name: string;
  address: string;
  rating: number | null;
  reviewCount: number | null;
  googleMapsUri: string;
}

export function fetchGoogleReviews(slug: string): Promise<GoogleReviewsState> {
  return api(`/api/p/${slug}/google-reviews`);
}

export function googleReviewsAction(
  slug: string,
  body: { action: "search"; query: string } | { action: "connect"; placeId: string; name?: string; address?: string } | { action: "disconnect" },
): Promise<GoogleReviewsState & { matches?: BusinessMatch[]; message?: string }> {
  return api(`/api/p/${slug}/google-reviews`, { method: "POST", body: JSON.stringify(body) });
}

// ─── Invoicing (Owner dashboard → Invoice) ──────────────────────────────────

export interface InvoicingState extends Record<string, unknown> {
  ok: boolean;
  settings: InvoiceSettings;
  invoices: PortalInvoice[];
  expenses: PortalExpense[];
  message?: string;
}

export function fetchInvoicing(slug: string): Promise<InvoicingState> {
  return api(`/api/p/${slug}/invoicing`);
}

export function invoicingAction(slug: string, body: Record<string, unknown>): Promise<InvoicingState & { invoice?: PortalInvoice }> {
  return api(`/api/p/${slug}/invoicing`, { method: "POST", body: JSON.stringify(body) });
}

// ─── Offers (Owner dashboard → Offer) ───────────────────────────────────────

export interface OffersState extends Record<string, unknown> {
  ok: boolean;
  offers: PortalOffers;
  message?: string;
}

export function fetchOffers(slug: string): Promise<OffersState> {
  return api(`/api/p/${slug}/offers`);
}

export function offersAction(slug: string, body: Record<string, unknown>): Promise<OffersState> {
  return api(`/api/p/${slug}/offers`, { method: "POST", body: JSON.stringify(body) });
}

// ─── Custom domain (Store Studio → Domain) ──────────────────────────────────

export interface DomainView {
  id: string;
  hostname: string;
  status: "pending" | "verified" | "failed";
  sslStatus: "none" | "issuing" | "active";
  verifiedAt: number | null;
  contactName: string;
  contactPhone: string;
  records: { type: "CNAME" | "TXT"; name: string; value: string; purpose: string }[];
  cnameTarget: string;
}

export function fetchDomain(slug: string): Promise<{ ok: boolean; domain: DomainView | null }> {
  return api(`/api/p/${slug}/domain`);
}

export function domainAction(
  slug: string,
  body:
    | { action: "connect"; hostname: string; contactName?: string; contactPhone?: string }
    | { action: "verify" }
    | { action: "remove" },
): Promise<{ ok: boolean; domain: DomainView | null; verified?: boolean; problems?: string[]; message?: string }> {
  return api(`/api/p/${slug}/domain`, { method: "POST", body: JSON.stringify(body) });
}

// ─── Public shop ────────────────────────────────────────────────────────────

export function fetchShop(slug: string): Promise<{ catalog: ShopCatalog }> {
  return api(`/api/shop/${slug}`);
}

export interface CheckoutPayload extends Record<string, unknown> {
  /** `amount`: the price chosen for a pay-what-you-want item (the server checks it is inside the range). */
  items: { productId: string; qty: number; notes?: string; amount?: number }[];
  customer: { name: string; phone: string; whatsapp?: string; email?: string };
  fulfillmentType: "delivery" | "pickup" | "dine_in";
  paymentMethod: "cod" | "upi" | "link" | "card";
  address?: { line1?: string; city?: string; zip?: string; phone?: string };
  notes?: string;
}

export function submitCheckout(slug: string, payload: CheckoutPayload): Promise<{ order: Record<string, unknown> }> {
  return api(`/api/shop/${slug}/checkout`, { method: "POST", body: JSON.stringify(payload) });
}

/** Enquiry form (Inquiry mode): sends one enquiry about a product. `values` is fieldId → what the buyer typed. */
export function submitInquiry(slug: string, payload: { productId: string; values: Record<string, string> }): Promise<{ message: string }> {
  return api(`/api/shop/${slug}/inquiry`, { method: "POST", body: JSON.stringify(payload) });
}

/** Checkout payment link (Store Studio → Payment): hosted gateway link or UPI deep link. */
export interface ShopPaymentLink extends Record<string, unknown> {
  url: string;
  method: "razorpay" | "stripe" | "upi" | "shop";
}

export function createShopPaymentLink(
  slug: string,
  payload: { amount: number; note?: string },
): Promise<ShopPaymentLink> {
  return api(`/api/shop/${slug}/payment-link`, { method: "POST", body: JSON.stringify(payload) });
}

// ─── AI Content Agent (Store Studio → AI Content Agent) ─────────────────────

export interface AiContentProductCopy extends Record<string, unknown> {
  name: string;
  description: string;
  badges: string[];
}

export interface AiContentCopyDraft extends Record<string, unknown> {
  tagline: string;
  story: string;
  highlights: string[];
  engine: "claude" | "builtin";
  productCopy: AiContentProductCopy[];
}

export interface AiMediaResult extends Record<string, unknown> {
  url: string | null;
  engine?: string;
}

/** One call per phase: copy, product/cover image, or brand video. */
export function aiContentAction(
  slug: string,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  return api(`/api/p/${slug}/ai-content`, { method: "POST", body: JSON.stringify(body) });
}

export interface CategoryOption { id: string; label: string }
export function fetchCategories(): Promise<{ categories: CategoryOption[] }> {
  return api("/api/client-portals/categories");
}

export interface BusinessLookupResponse extends Record<string, unknown> {
  found: boolean;
  name: string;
  categoryId: string | null;
  categorySource: "google" | "name" | null;
  error?: string;
  gmbCategory: string;
  phone: string;
  website: string;
  address: string;
  city: string;
  state: string;
  zip: string;
}

/** Google Business Profile lookup — prefills the wizard's Company Details. */
export function lookupBusiness(q: string): Promise<BusinessLookupResponse> {
  return api<BusinessLookupResponse>(`/api/client-portals/lookup?q=${encodeURIComponent(q)}`);
}

export type StepStatus = "pending" | "running" | "done" | "skipped" | "failed";

export interface AnalysisStageView {
  id: string;
  label: string;
  status: "pending" | "running" | "done" | "skipped";
  detail: string;
}

/** The 360° analysis job (poll GET /api/client-portals/analyze/:jobId). */
export interface AnalysisJobView {
  id: string;
  businessName: string;
  city: string;
  status: "running" | "done";
  stages: AnalysisStageView[];
  badges: { gmbCategory: string; rating: number | null; reviews: number | null; hasPhone: boolean; hasWebsite: boolean } | null;
  gaps: string[];
  competitors: { count: number; averageRating: number | null } | null;
  offerings: string[];
  notOffered: string[];
  summary: string;
  confidence: number;
  verdict?: { level: "go" | "warn" | "needs_owner"; label: string; reasons: string[] } | null;
}

/** Starts the 360° analysis shown before a portal launches (Google listing + website + web + competitors). */
export function analyzeBusiness(input: { businessName: string; city: string; niche: string; category?: string; idempotencyKey: string }): Promise<{ jobId: string }> {
  return api<{ jobId: string }>("/api/client-portals/analyze", { method: "POST", body: JSON.stringify(input) });
}

export function getAnalysisJob(jobId: string): Promise<{ job: AnalysisJobView }> {
  return api<{ job: AnalysisJobView }>(`/api/client-portals/analyze/${jobId}`, { cache: "no-store" });
}

export interface CreateJobStageView {
  id: string;
  label: string;
  status: "pending" | "running" | "done" | "skipped" | "failed";
  detail?: string;
}

export interface CreateJobView {
  id: string;
  status: "running" | "done" | "failed" | "needs_category" | "setup_incomplete";
  stages: CreateJobStageView[];
  error: string | null;
  dueCredits: number;
  portalId: string | null;
  parity?: { total: number; passed: number; failures: { id: string; reason: string }[] } | null;
}

/** Launches the wizard's real build job; returns at once with { jobId } — poll getCreateJob. */
export function launchPortal(input: CreatePortalPayload): Promise<{ jobId: string; status: string; portal: PortalCard | null }> {
  return api("/api/client-portals/launch", { method: "POST", body: JSON.stringify(input) });
}

export function getCreateJob(jobId: string): Promise<{ job: CreateJobView; progress: number; portal: PortalCard | null }> {
  return api(`/api/client-portals/create-jobs/${jobId}`, { cache: "no-store" });
}
