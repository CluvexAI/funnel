// Client Portals — the Parity Contract (Kaltivater Groups is the reference).
//
// Every portal must come out of creation with the same modules the reference
// portal has. This file is the machine-readable list of those modules (F-01 …
// F-26): who provisions each one, and how to prove it is there. Rules:
//
//  • Provisioners are IDEMPOTENT and only FILL MISSING values — they never
//    overwrite what an owner has edited (a heavily edited portal is a no-op).
//  • `checkParity` is the gate: a portal is only "ready" when all 26 pass.
//  • "Lazy" modules (created on first use) are verified by their prerequisites
//    here; route-level 200 checks belong to the e2e suite, not this pure check.
//
// A new owner/studio feature is not finished until it has a row here, a
// provisioner (if eager) and a check.

import { APPEARANCE_SCHEMA_VERSION } from "./appearance";
import { categoryById, type CategoryDef } from "./categories";
import { typeAllowedForIndustry } from "./ai-products";
import { buildDefaultSettings, categoryForPortal } from "./defaults";
import { defaultInvoiceSettings } from "./invoicing";
import { defaultMobileApp } from "./mobile-app";
import { emptyOffers } from "./offers";
import { seedCatalog, snapshotVariables, substituteVariables, findSnapshot } from "./snapshots";
import { portalLinks, originOf, uid } from "./store";
import { VIBE_PRESETS } from "./templates";
import { validateSlug } from "./slugs";
import { sanitizeCheckout } from "./workspace";
import type { ClientPortal, PortalSettings, PortalsDb } from "./types";

export const REFERENCE_PORTAL_SLUG = "kaltivater-groups";

export type FeatureId =
  | "F-01" | "F-02" | "F-03" | "F-04" | "F-05" | "F-06" | "F-07" | "F-08" | "F-09"
  | "F-10" | "F-11" | "F-12" | "F-13" | "F-14" | "F-15" | "F-16" | "F-17" | "F-18"
  | "F-19" | "F-20" | "F-21" | "F-22" | "F-23" | "F-24" | "F-25" | "F-26";

export type StageId = "core" | "storefront" | "catalogue" | "theme" | "ordering" | "channels" | "verify";

export interface ParityResult {
  ok: boolean;
  reason?: string;
}

/** Things that live outside the portals store (the Content Studio has its own). */
export interface ParityExternal {
  /** Content Studio brand profile exists for this portal. */
  brandProfile: boolean;
}

export interface ProvisionCtx {
  db: PortalsDb;
  portal: ClientPortal;
  cat: CategoryDef;
  now: number;
}

export interface FeatureSpec {
  id: FeatureId;
  label: string;
  stage: StageId;
  provision: "eager" | "lazy";
  provisioner?: (ctx: ProvisionCtx) => void;
  check: (db: PortalsDb, portal: ClientPortal, ext: ParityExternal) => ParityResult;
}

const ok = (): ParityResult => ({ ok: true });
const fail = (reason: string): ParityResult => ({ ok: false, reason });
const settingsOf = (db: PortalsDb, portal: ClientPortal): PortalSettings | undefined => db.settings.find((s) => s.portalId === portal.id);
const live = (portal: ClientPortal) => portal.status !== "deleted";

/** Every settings key the owner tools read (plan §5.2). */
export function missingSettingsKeys(s: PortalSettings | undefined): string[] {
  if (!s) return ["settings"];
  const miss: string[] = [];
  const need = ["hours", "delivery", "payments", "notifications", "branding", "ordering", "content", "checkout", "inquiry", "storefront", "appearance"] as const;
  for (const k of need) if ((s as unknown as Record<string, unknown>)[k] == null) miss.push(k);
  if (typeof s.exclusiveOwnerControl !== "boolean") miss.push("exclusiveOwnerControl");
  if (s.delivery && s.delivery.minOrder === undefined) miss.push("delivery.minOrder");
  if (s.payments && s.payments.card === undefined) miss.push("payments.card");
  if (s.payments && s.payments.gateway === undefined) miss.push("payments.gateway");
  if (s.branding && s.branding.background === undefined) miss.push("branding.background");
  if (s.branding && s.branding.templateKey === undefined) miss.push("branding.templateKey");
  if (s.storefront && s.storefront.policies === undefined) miss.push("storefront.policies");
  return miss;
}

/** Recursively fill keys that are `undefined`/`null`; never touches a present value. */
export function fillMissing<T extends Record<string, unknown>>(target: T, defaults: Record<string, unknown>): void {
  for (const [k, dv] of Object.entries(defaults)) {
    const tv = target[k];
    if (tv === undefined || tv === null) {
      (target as Record<string, unknown>)[k] = dv;
    } else if (dv && typeof dv === "object" && !Array.isArray(dv) && typeof tv === "object" && !Array.isArray(tv)) {
      fillMissing(tv as Record<string, unknown>, dv as Record<string, unknown>);
    }
  }
}

const PACKAGE_RE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;

/** P-12: WhatsApp wording that contradicts the business (orders on an enquiry business, agency copy on a restaurant). */
export function templateMismatch(cat: CategoryDef, body: string): string | null {
  const b = body.toLowerCase();
  if (cat.sellMode === "inquiry" && /order\s*#|\{\{order_id\}\}|your order/.test(b)) return "mentions an order, but this business takes enquiries";
  if (cat.id === "restaurant" && /strategy call|retainer|quote_ready/.test(b)) return "uses agency wording on a restaurant";
  return null;
}

/**
 * Utility templates for a category: the template gallery's own (wording that fits
 * the vertical), topped up with neutral ones matching the sell mode so every
 * portal has at least two — and never an order template on an enquiry business.
 */
function templatesFor(cat: CategoryDef, portal: ClientPortal): { name: string; body: string }[] {
  const vibe = VIBE_PRESETS[cat.vibe] ?? VIBE_PRESETS.marketing;
  // Drop gallery wording that contradicts the category (P-12) before topping up.
  const own = vibe.templates.filter((t) => !templateMismatch(cat, t.body)).map((t) => ({ ...t }));
  const fallback =
    cat.sellMode === "instant"
      ? [
          { name: "order_confirmation", body: "Your order #{{order_id}} at {{business_name}} is confirmed! Total {{total}}." },
          { name: "order_ready", body: "Good news — your order #{{order_id}} is ready for {{fulfillment}}." },
        ]
      : [
          { name: "enquiry_received", body: "Thanks for contacting {{business_name}}! We've received your enquiry and will get back to you shortly." },
          { name: "booking_confirmed", body: "Your booking with {{business_name}} is confirmed. Reply here if you need to change the time." },
        ];
  const names = new Set(own.map((t) => t.name));
  for (const f of fallback) if (own.length < 2 && !names.has(f.name)) own.push(f);
  return substituteVariables(own, snapshotVariables(portal));
}

export const PARITY_MANIFEST: FeatureSpec[] = [
  {
    id: "F-01", label: "Portal, slug & redirects", stage: "core", provision: "eager",
    check: (db, p) => {
      const v = validateSlug(p.slug);
      if (!v.ok) return fail(`Invalid slug: ${v.reason}`);
      const dup = db.portals.some((o) => o.id !== p.id && o.status !== "deleted" && o.slug === p.slug);
      return dup ? fail("Slug is not unique.") : ok();
    },
  },
  {
    id: "F-02", label: "Access code", stage: "core", provision: "eager",
    check: (_db, p) => (p.accessCodeHash && p.accessCodeEnc ? ok() : fail("Access code hash or encrypted copy is missing.")),
  },
  {
    id: "F-03", label: "Billing record", stage: "core", provision: "eager",
    check: (db, p) => (db.billing.some((b) => b.portalId === p.id) ? ok() : fail("No billing record.")),
  },
  {
    id: "F-04", label: "Portal-ready notifications", stage: "core", provision: "eager",
    // Queued after the parity gate (stage S10); here we prove there is somewhere to send them.
    check: (_db, p) => (p.email || p.phone ? ok() : fail("No email or phone to send the portal links to.")),
  },
  {
    id: "F-05", label: "Audit trail", stage: "core", provision: "eager",
    check: (db, p) => (db.audit.some((a) => a.portalId === p.id && a.action === "portal.created") ? ok() : fail("No portal.created audit entry.")),
  },
  {
    id: "F-06", label: "Complete settings record", stage: "storefront", provision: "eager",
    provisioner: ({ db, portal, now }) => {
      const config = findSnapshot(db, portal.snapshotId)?.configJson ?? null;
      const defaults = buildDefaultSettings(portal, config, now);
      const existing = settingsOf(db, portal);
      if (!existing) db.settings.push(defaults);
      else fillMissing(existing as unknown as Record<string, unknown>, defaults as unknown as Record<string, unknown>);
    },
    check: (db, p) => {
      const miss = missingSettingsKeys(settingsOf(db, p));
      return miss.length ? fail(`Settings missing: ${miss.join(", ")}`) : ok();
    },
  },
  {
    id: "F-07", label: "Catalogue (categories + products)", stage: "catalogue", provision: "eager",
    provisioner: ({ db, portal }) => {
      if (portal.includeSampleData === false) return; // owner chose a blank store
      if (db.products.filter((x) => x.portalId === portal.id).length >= 3) return;
      const config = findSnapshot(db, portal.snapshotId)?.configJson;
      if (config) seedCatalog(db, portal, substituteVariables(config, snapshotVariables(portal)));
    },
    check: (db, p) => {
      if (p.includeSampleData === false) return ok();
      const products = db.products.filter((x) => x.portalId === p.id);
      if (products.length < 3) return fail(`Only ${products.length} product(s) — at least 3 are expected.`);
      if (!db.categories.some((c) => c.portalId === p.id)) return fail("No product category.");
      // P-12: product types must fit the business (known category only — legacy portals have none).
      const cat = categoryById(p.category);
      if (cat) {
        const bad = products.find((x) => !typeAllowedForIndustry(cat.industry, x.type));
        if (bad) return fail(`"${bad.name}" is a ${bad.type} — not valid for ${cat.label}.`);
      }
      return ok();
    },
  },
  {
    id: "F-08", label: "Store Studio → Storefront", stage: "storefront", provision: "eager",
    check: (db, p) => {
      const s = settingsOf(db, p);
      return s?.storefront && s.branding && s.content ? ok() : fail("Storefront, branding or content settings missing.");
    },
  },
  { id: "F-09", label: "Store Studio → Products (+ AI)", stage: "catalogue", provision: "lazy", check: (db, p) => (settingsOf(db, p) && live(p) ? ok() : fail("Settings missing — Products panel has nothing to read.")) },
  {
    id: "F-10", label: "Store Studio → Sell / Inquiry", stage: "storefront", provision: "eager",
    check: (db, p) => {
      const s = settingsOf(db, p);
      if (!s?.ordering || !s.inquiry) return fail("Ordering mode or inquiry form missing.");
      const cat = categoryById(p.category);
      return cat && s.ordering.mode !== cat.sellMode && !p.includeSampleData
        ? fail(`Sell mode should be "${cat.sellMode}" for ${cat.label}.`)
        : ok();
    },
  },
  {
    id: "F-11", label: "Store Studio → Appearance", stage: "theme", provision: "eager",
    check: (db, p) => {
      const a = settingsOf(db, p)?.appearance;
      if (!a) return fail("Appearance missing.");
      return a.schemaVersion === APPEARANCE_SCHEMA_VERSION ? ok() : fail(`Appearance schema ${a.schemaVersion} ≠ ${APPEARANCE_SCHEMA_VERSION}.`);
    },
  },
  {
    id: "F-12", label: "Store Studio → Marketing (poster, giveaway, refer)", stage: "channels", provision: "eager",
    check: (db, p) => (db.offers.some((o) => o.portalId === p.id) ? ok() : fail("Offers record missing (giveaway / refer need it).")),
  },
  {
    id: "F-13", label: "Store Studio → Checkout & Payments", stage: "ordering", provision: "eager",
    check: (db, p) => {
      const s = settingsOf(db, p);
      if (!s?.checkout || !s.payments) return fail("Checkout or payments missing.");
      return JSON.stringify(sanitizeCheckout(s.checkout)) === JSON.stringify(s.checkout) ? ok() : fail("Checkout settings don't survive validation.");
    },
  },
  { id: "F-14", label: "Store Studio → Insights", stage: "channels", provision: "lazy", check: (db, p) => (settingsOf(db, p) && live(p) ? ok() : fail("Settings missing.")) },
  { id: "F-15", label: "Store Studio → Domain", stage: "channels", provision: "lazy", check: (_db, p) => (validateSlug(p.slug).ok ? ok() : fail("Free address needs a valid slug.")) },
  { id: "F-16", label: "Store Studio → AI Tools", stage: "channels", provision: "lazy", check: (db, p) => (settingsOf(db, p)?.content ? ok() : fail("Content settings missing.")) },
  { id: "F-17", label: "Google Reviews flow", stage: "channels", provision: "lazy", check: (db, p) => (settingsOf(db, p) && live(p) ? ok() : fail("Settings missing.")) },
  {
    id: "F-18", label: "PWA install (manifest, icon)", stage: "storefront", provision: "eager",
    provisioner: ({ db, portal }) => {
      if (db.apps.some((a) => a.portalId === portal.id)) return;
      const config = findSnapshot(db, portal.snapshotId)?.configJson;
      db.apps.push({
        portalId: portal.id,
        appName: config?.app.name?.replace("{{business_name}}", portal.businessName) || portal.businessName,
        iconUrl: config?.app.icon ?? "",
        themeJson: config?.app.theme ?? { primary: "#EC4899", background: "#0A0A0F" },
        manifestJson: null,
        installUrl: "",
        qrCodeUrl: "",
        posterUrl: "",
        publishedAt: null,
        version: 1,
      });
    },
    check: (db, p) => (db.apps.some((a) => a.portalId === p.id && a.appName) ? ok() : fail("No app (PWA) record.")),
  },
  {
    id: "F-19", label: "Mobile app record (Android)", stage: "theme", provision: "eager",
    provisioner: ({ db, portal }) => {
      if (db.mobileApps.some((a) => a.portalId === portal.id)) return;
      const shopUrl = portalLinks(portal.slug, originOf()).shopUrl;
      db.mobileApps.push(defaultMobileApp(portal, settingsOf(db, portal) ?? null, shopUrl, "system"));
    },
    check: (db, p) => {
      const a = db.mobileApps.find((m) => m.portalId === p.id);
      if (!a) return fail("No mobile app record.");
      return PACKAGE_RE.test(a.packageName) ? ok() : fail(`Invalid Android package "${a.packageName}".`);
    },
  },
  {
    id: "F-20", label: "WhatsApp templates (match category)", stage: "ordering", provision: "eager",
    provisioner: ({ db, portal, cat }) => {
      const mine = db.whatsappTemplates.filter((t) => t.portalId === portal.id);
      // Count-based: a portal that already has its own templates (even agency-written ones
      // on a differently-categorised portal) is never given a second set by name.
      if (mine.length >= 2) return;
      const have = new Set(mine.map((t) => t.name));
      let count = mine.length;
      for (const t of templatesFor(cat, portal)) {
        if (count >= 2) break;
        if (have.has(t.name)) continue;
        count += 1;
        db.whatsappTemplates.push({ id: uid("wpt"), portalId: portal.id, name: t.name, category: "utility", language: "en", body: t.body, status: "approved", rejectionReason: null });
      }
    },
    check: (db, p) => {
      const mine = db.whatsappTemplates.filter((t) => t.portalId === p.id);
      if (mine.length < 2) return fail(`Only ${mine.length} WhatsApp template(s) — at least 2 are expected.`);
      const cat = categoryById(p.category);
      if (cat) {
        for (const t of mine) {
          const why = templateMismatch(cat, t.body);
          if (why) return fail(`Template "${t.name}" ${why}.`);
        }
      }
      return ok();
    },
  },
  {
    id: "F-21", label: "Invoice settings (InvoiceFlow)", stage: "ordering", provision: "eager",
    provisioner: ({ db, portal }) => {
      if (db.invoiceSettings.some((s) => s.portalId === portal.id)) return;
      const address = [portal.address, portal.city].filter(Boolean).join(", ");
      db.invoiceSettings.push(defaultInvoiceSettings(portal.id, portal.businessName, portal.phone, portal.email, address));
    },
    check: (db, p) => {
      const s = db.invoiceSettings.find((x) => x.portalId === p.id);
      return s && s.prefix ? ok() : fail("Invoice settings (prefix, GST) missing.");
    },
  },
  {
    id: "F-22", label: "Offers hub", stage: "channels", provision: "eager",
    provisioner: ({ db, portal }) => {
      if (!db.offers.some((o) => o.portalId === portal.id)) db.offers.push(emptyOffers(portal.id));
    },
    check: (db, p) => (db.offers.some((o) => o.portalId === p.id) ? ok() : fail("Offers record missing.")),
  },
  { id: "F-23", label: "Paid Ads studio", stage: "channels", provision: "lazy", check: (db, p) => (settingsOf(db, p)?.branding && live(p) ? ok() : fail("Branding missing.")) },
  {
    id: "F-24", label: "Content Studio brand profile", stage: "channels", provision: "eager",
    // Seeded by `seedBrandProfile` (separate Content Studio store, after the portals commit).
    check: (_db, _p, ext) => (ext.brandProfile ? ok() : fail("No Content Studio brand profile.")),
  },
  {
    id: "F-25", label: "Owner workspace (8 tabs)", stage: "verify", provision: "lazy",
    check: (db, p) => {
      if (!live(p) || p.status === "archived") return fail("Portal is not open.");
      return settingsOf(db, p) && db.apps.some((a) => a.portalId === p.id) ? ok() : fail("Workspace needs settings and an app record.");
    },
  },
  { id: "F-26", label: "Snapshot export", stage: "verify", provision: "lazy", check: (db, p) => (settingsOf(db, p) && live(p) ? ok() : fail("Nothing to export — settings missing.")) },
];

// ─── Engine ─────────────────────────────────────────────────────────────────

/** Runs every eager provisioner in manifest order. Idempotent; fills only what is missing. */
export function provisionAll(db: PortalsDb, portal: ClientPortal, now: number = Date.now()): void {
  const cat = categoryForPortal(portal);
  for (const f of PARITY_MANIFEST) f.provisioner?.({ db, portal, cat, now });
}

export interface ParityReport {
  total: number;
  passed: number;
  ready: boolean;
  results: { id: FeatureId; label: string; ok: boolean; reason?: string }[];
  failures: { id: FeatureId; reason: string }[];
}

export function checkParity(db: PortalsDb, portal: ClientPortal, ext: ParityExternal = { brandProfile: true }): ParityReport {
  const results = PARITY_MANIFEST.map((f) => {
    let r: ParityResult;
    try {
      r = f.check(db, portal, ext);
    } catch (e) {
      r = fail(e instanceof Error ? e.message : "Check crashed.");
    }
    return { id: f.id, label: f.label, ok: r.ok, reason: r.reason };
  });
  const failures = results.filter((r) => !r.ok).map((r) => ({ id: r.id, reason: r.reason ?? "Failed." }));
  return { total: results.length, passed: results.length - failures.length, ready: failures.length === 0, results, failures };
}

/** Which stage a failing feature belongs to (for "Retry failed steps"). */
export const stageOf = (id: FeatureId): StageId => PARITY_MANIFEST.find((f) => f.id === id)?.stage ?? "verify";

export interface ReferenceDiff {
  missingSettingsKeys: string[];
  missingRecords: string[];
}

const RECORD_COLLECTIONS = ["apps", "mobileApps", "invoiceSettings", "offers", "whatsappTemplates", "categories", "products", "billing", "settings"] as const;

/**
 * Shape-diff of a portal against the reference (keys and record types, not
 * values). A dev/CI guard: it flags any module the reference has that the
 * manifest or the provisioners don't cover.
 */
export function diffAgainstReference(db: PortalsDb, portalId: string): ReferenceDiff | null {
  const ref = db.portals.find((p) => p.slug === REFERENCE_PORTAL_SLUG && p.status !== "deleted");
  if (!ref) return null;
  const refSettings = settingsOf(db, ref);
  const mine = db.settings.find((s) => s.portalId === portalId);
  const missingKeys: string[] = [];
  if (refSettings) for (const k of Object.keys(refSettings)) if (mine && (mine as unknown as Record<string, unknown>)[k] === undefined) missingKeys.push(k);
  const missingRecords: string[] = [];
  for (const c of RECORD_COLLECTIONS) {
    const rows = db[c] as unknown as { portalId: string }[];
    if (rows.some((r) => r.portalId === ref.id) && !rows.some((r) => r.portalId === portalId)) missingRecords.push(c);
  }
  return { missingSettingsKeys: missingKeys, missingRecords };
}

/**
 * Brings every existing portal up to the contract. Fill-missing only: the
 * reference portal must report zero changes (that proves the manifest matches
 * it). Returns what changed per portal.
 */
export function backfillParity(db: PortalsDb, now: number = Date.now(), ext: (p: ClientPortal) => ParityExternal = () => ({ brandProfile: true })): { slug: string; changed: boolean; report: ParityReport }[] {
  const out: { slug: string; changed: boolean; report: ParityReport }[] = [];
  for (const portal of db.portals) {
    if (portal.status === "deleted") continue;
    const before = JSON.stringify([db.settings.filter((s) => s.portalId === portal.id), db.apps.filter((a) => a.portalId === portal.id), db.mobileApps.filter((a) => a.portalId === portal.id), db.invoiceSettings.filter((s) => s.portalId === portal.id), db.offers.filter((o) => o.portalId === portal.id), db.whatsappTemplates.filter((t) => t.portalId === portal.id).length, db.products.filter((x) => x.portalId === portal.id).length]);
    provisionAll(db, portal, now);
    const after = JSON.stringify([db.settings.filter((s) => s.portalId === portal.id), db.apps.filter((a) => a.portalId === portal.id), db.mobileApps.filter((a) => a.portalId === portal.id), db.invoiceSettings.filter((s) => s.portalId === portal.id), db.offers.filter((o) => o.portalId === portal.id), db.whatsappTemplates.filter((t) => t.portalId === portal.id).length, db.products.filter((x) => x.portalId === portal.id).length]);
    out.push({ slug: portal.slug, changed: before !== after, report: checkParity(db, portal, ext(portal)) });
  }
  return out;
}

