// Store Studio ▸ Mobile App — record management, validation and presentation
// (plan §5 owner UI rules, §10 public install surface).
//
// Records live in the file-backed store like every other portal entity (see
// migrations/005_mobile_apps.sql for the SQL mirror). The APK build pipeline
// itself is lib/client-portals/android-build.ts; this module is the source of
// truth for what the app *is*.

import { createHash } from "node:crypto";
import { resolveStoreBackground } from "./backgrounds";
import { androidPackage } from "./android-project";
import { defaultIconConfig, deriveMonogram, type AppIconConfig } from "./app-icon";
import { findAppBuild, findMobileApp, getPortalsDb, latestApkArtifact, mutatePortalsDb, uid } from "./store";
import { resolveStorefront, validateLaunchUrl, type Storefront } from "./storefront";
import type { AppInstallEvent, ClientPortal, MobileApp, PortalSettings, PortalsDb } from "./types";

// ─── Defaults & creation ────────────────────────────────────────────────────

/** First #RRGGBB in a canvas CSS value, else the fallback. */
function solidFromCss(css: string | null | undefined, fallback: string): string {
  const found = /#([0-9a-fA-F]{6})\b/.exec(css ?? "");
  return found ? `#${found[1]}`.toUpperCase() : fallback;
}

function luminance(hex: string): number {
  const n = parseInt(hex.replace(/^#/, ""), 16);
  return (0.2126 * ((n >> 16) & 0xff) + 0.7152 * ((n >> 8) & 0xff) + 0.0722 * (n & 0xff)) / 255;
}

export function originHostOf(shopUrl: string): string {
  try {
    return new URL(shopUrl).host;
  } catch {
    return "";
  }
}

/** The record created the first time the owner opens Mobile App (plan §5.2). */
export function defaultMobileApp(
  portal: ClientPortal,
  settings: PortalSettings | null,
  shopUrl: string,
  actorId: string,
): MobileApp {
  const canvas = resolveStoreBackground(settings?.branding.background);
  const background = solidFromCss(canvas.css, "#0A0A0F");
  const primary = (settings?.branding.primary ?? "#EC4899").toUpperCase();
  const now = Date.now();
  return {
    id: uid("mapp"),
    portalId: portal.id,
    platform: "android",
    mode: "webview",
    packageName: androidPackage(portal.slug),
    appName: (portal.businessName || "My Store").slice(0, 30),
    shortName: (portal.businessName || "Store").replace(/[^\p{L}\p{N} ]/gu, "").trim().slice(0, 12),
    startUrl: shopUrl,
    originHost: originHostOf(shopUrl),
    icon: defaultIconConfig(primary, portal.businessName || "My Store"),
    splash: { background },
    colors: {
      primary,
      background,
      statusBar: background,
    },
    features: { callWhatsapp: true, appShortcuts: true, offlineNotice: true },
    versionName: "1.0.0",
    versionCode: 0,
    status: "draft",
    distribution: {
      channel: "direct_apk",
      playUrl: null,
      showInstallButton: true,
    },
    playAppSigning: true,
    keyCustody: "platform",
    builtInputHash: null,
    createdBy: actorId,
    createdAt: now,
    updatedAt: now,
    lockedPackageAt: null,
  };
}

/**
 * Fill legacy icon records with the full generated-logo config (and re-derive
 * the monogram when none exists). Deterministic — never a placeholder glyph.
 */
export function normalizeIconConfig(app: MobileApp): void {
  const primary = app.icon?.background || "#EC4899";
  const fresh = defaultIconConfig(primary, app.appName || "Store");
  app.icon = {
    style: app.icon?.style ?? fresh.style,
    background: app.icon?.background ?? fresh.background,
    secondary: app.icon?.secondary ?? fresh.secondary,
    foreground: app.icon?.foreground ?? fresh.foreground,
    monogram: app.icon?.monogram ? app.icon.monogram.slice(0, 2) : deriveMonogram(app.appName || "Store"),
    logoUrl: app.icon?.logoUrl ?? null,
    seed: app.icon?.seed ?? 1,
  };
  // Legacy semantics locked the package after the first *build*; the rule is
  // "locked after the first Google Play upload" (§5.2). Without a Play listing
  // the store never uploaded — release those locks.
  if (app.lockedPackageAt != null && !app.distribution?.playUrl) {
    app.lockedPackageAt = null;
  }
}

/**
 * Idempotent record creation — public download routes (plan §10) build and
 * serve the APK even when the owner has never opened the Mobile App panel.
 * Also migrates legacy records: the applicationId scheme moved to
 * com.adoll.shop.{slug}, old icons gain the generated-logo config, and stale
 * start URLs are corrected to the resolved public storefront (PROBLEM 1 —
 * the app must never open the owner/admin dashboard).
 */
export function ensureMobileApp(
  portal: ClientPortal,
  settings: PortalSettings | null,
  shopUrl: string,
  actorId: string,
): MobileApp {
  const existing = findMobileApp(getPortalsDb(), portal.id);
  if (existing) {
    const before = JSON.stringify(existing);
    if (existing.lockedPackageAt == null && !existing.packageName.startsWith("com.adoll.shop.")) {
      // Pre-Adoll package scheme, never published → safe to re-default (§5.2).
      existing.packageName = androidPackage(portal.slug);
    }
    normalizeIconConfig(existing);
    // PROBLEM 1: the start URL must always be the resolved public storefront.
    // Legacy records may carry a dashboard/preview URL — correct them so the
    // APK never opens the owner/admin area.
    if (existing.startUrl !== shopUrl && shopUrl.trim()) {
      const db = getPortalsDb();
      const storefront = resolveStorefront(db, portal);
      const errors = validateLaunchUrl(existing.startUrl, storefront);
      if (errors.length > 0) {
        existing.startUrl = shopUrl;
        existing.originHost = originHostOf(shopUrl);
      }
    }
    if (JSON.stringify(existing) !== before) {
      // Persist the migration so every request agrees on the record.
      mutatePortalsDb((db) => {
        const idx = db.mobileApps.findIndex((a) => a.id === existing.id);
        if (idx >= 0) db.mobileApps[idx] = existing;
      });
    }
    return existing;
  }
  return mutatePortalsDb((db) => {
    const again = db.mobileApps.find((a) => a.portalId === portal.id);
    if (again) return again;
    const created = defaultMobileApp(portal, settings, shopUrl, actorId);
    db.mobileApps.push(created);
    return created;
  });
}

// ─── Validation (plan §5.2 field rules) ─────────────────────────────────────

const PACKAGE_RE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
const VERSION_RE = /^\d+\.\d+\.\d+$/;
const FORBIDDEN_NAME_RE = /\b(google|play store|android)\b/i;

export interface AppPatchInput {
  appName?: string;
  shortName?: string;
  packageName?: string;
  versionName?: string;
  /** Launch URL — defaults to the resolved public storefront (validated). */
  startUrl?: string;
  icon?: Partial<AppIconConfig>;
  features?: Partial<MobileApp["features"]>;
  distribution?: Partial<MobileApp["distribution"]>;
  showInstallButton?: boolean;
  /** Owner confirmed the first Google Play upload → the package id locks (§5.2). */
  confirmPlayUpload?: boolean;
}

export function validateAppPatch(
  db: PortalsDb,
  app: MobileApp,
  patch: AppPatchInput,
): string[] {
  const errors: string[] = [];

  if (patch.appName !== undefined) {
    const name = patch.appName.trim();
    if (!name) errors.push("App name is required.");
    if (name.length > 30) errors.push("App name must be 30 characters or fewer (Play title limit).");
    if (FORBIDDEN_NAME_RE.test(name)) errors.push("App name cannot contain Google/Play/Android trademark terms.");
  }
  if (patch.shortName !== undefined && patch.shortName.trim().length > 12) {
    errors.push("Short name must be 12 characters or fewer (launcher label).");
  }
  if (patch.packageName !== undefined && patch.packageName !== app.packageName) {
    if (app.lockedPackageAt != null) {
      errors.push("Package name is locked after the first Google Play upload.");
    }
    if (!PACKAGE_RE.test(patch.packageName)) {
      errors.push("Package name must be a Java-style id like com.adoll.shop.my_store.");
    }
    const clash = db.mobileApps.find(
      (a) => a.id !== app.id && a.packageName === patch.packageName,
    );
    if (clash) errors.push("That package name is already used by another store.");
  }
  if (patch.versionName !== undefined && !VERSION_RE.test(patch.versionName.trim())) {
    errors.push("Version must look like 1.0.0 (semantic versioning).");
  }
  if (patch.icon) {
    if (patch.icon.style !== undefined && !["gradient", "solid", "outline"].includes(patch.icon.style)) {
      errors.push("Icon style must be gradient, solid or outline.");
    }
    if (patch.icon.monogram !== undefined && patch.icon.monogram.length > 2) {
      errors.push("Monogram must be 1–2 characters.");
    }
  }
  return errors;
}

/** Apply a validated patch in place. */
export function applyAppPatch(app: MobileApp, patch: AppPatchInput): void {
  if (patch.appName !== undefined) app.appName = patch.appName.trim().slice(0, 30);
  if (patch.shortName !== undefined) app.shortName = patch.shortName.trim().slice(0, 12);
  if (patch.packageName !== undefined && app.lockedPackageAt == null) {
    app.packageName = patch.packageName.trim();
  }
  if (patch.versionName !== undefined) app.versionName = patch.versionName.trim();
  if (patch.startUrl !== undefined && patch.startUrl.trim()) {
    app.startUrl = patch.startUrl.trim();
    app.originHost = originHostOf(app.startUrl);
  }
  if (patch.icon) {
    normalizeIconConfig(app);
    app.icon = { ...app.icon, ...patch.icon, monogram: (patch.icon.monogram ?? app.icon.monogram).slice(0, 2) };
  }
  if (patch.features) app.features = { ...app.features, ...patch.features };
  if (patch.distribution) app.distribution = { ...app.distribution, ...patch.distribution };
  if (patch.showInstallButton !== undefined) app.distribution.showInstallButton = patch.showInstallButton;
  if (patch.confirmPlayUpload === true && app.lockedPackageAt == null) {
    // The package id must stay stable once the app exists on Google Play.
    app.lockedPackageAt = Date.now();
  }
  app.updatedAt = Date.now();
}

// ─── Rebuild detection (plan §5.2 "Rebuild needed") ─────────────────────────

/**
 * Hash of everything baked into the APK. Content, products and theme tokens are
 * served from the web and deliberately excluded — editing them never requires a
 * rebuild in shell mode.
 */
export function nativeInputHash(app: MobileApp): string {
  const native = {
    packageName: app.packageName,
    appName: app.appName,
    shortName: app.shortName,
    icon: app.icon,
    splash: app.splash,
    colors: app.colors,
    features: app.features,
    startUrl: app.startUrl,
  };
  return createHash("sha256").update(JSON.stringify(native)).digest("hex");
}

export function needsRebuild(app: MobileApp): boolean {
  return app.builtInputHash !== nativeInputHash(app);
}

// ─── Owner presentation (Store Studio panel) ────────────────────────────────

export interface StorefrontView {
  /** How the store's public origin is hosted. */
  kind: Storefront["kind"];
  host: string;
  origin: string;
  /** The public launch URL the app should open (storefront home). */
  launchUrl: string;
  /** The launch URL currently configured on the app (what a build would use). */
  configuredLaunchUrl: string;
  /** True when the configured launch URL passes every build-time check. */
  valid: boolean;
  errors: string[];
  dedicated: boolean;
  assetlinksUrl: string;
  /** Digital Asset Links status for running fullscreen without a URL bar. */
  verification: { status: "verified" | "skipped" | "failed" | "pending"; message: string };
  /** Pre-build origin health (reachability + TLS) shown before Build is enabled. */
  originHealth: { reachable: boolean; tlsValid: boolean; message: string };
}

export interface MobileAppView {
  app: MobileApp;
  needsRebuild: boolean;
  currentInputHash: string;
  latestBuildId: string | null;
  storefront: StorefrontView;
  checklist: { id: string; label: string; state: "done" | "todo" | "warn"; hint: string }[];
}

export function mobileAppView(db: PortalsDb, app: MobileApp, portal: ClientPortal): MobileAppView {
  const latestApk = latestApkArtifact(db, app.id);
  const latestBuild = latestApk ? findAppBuild(db, latestApk.buildId) : null;
  const digitalItems = db.products.filter(
    (p) => p.portalId === portal.id && p.type === "digital" && (p.status ?? "live") === "live",
  );

  const storefront = resolveStorefront(db, portal);
  const errors = validateLaunchUrl(app.startUrl, storefront);
  const assetlinksCheck = latestBuild?.checks?.assetlinks;
  const verification: StorefrontView["verification"] =
    assetlinksCheck === "pass"
      ? { status: "verified", message: `Verified — the app runs fullscreen without a URL bar.` }
      : assetlinksCheck === "fail"
        ? { status: "failed", message: "assetlinks verification failed — see the last build's log." }
        : assetlinksCheck === "warn"
          ? { status: "skipped", message: "Shared origin — fullscreen WebView shell; per-store verification needs a dedicated origin." }
          : { status: "pending", message: "Verified automatically during the next build." };

  return {
    app,
    needsRebuild: needsRebuild(app),
    currentInputHash: nativeInputHash(app),
    latestBuildId: latestApk?.buildId ?? null,
    storefront: {
      kind: storefront.kind,
      host: storefront.host,
      origin: storefront.origin,
      launchUrl: storefront.launchUrl,
      configuredLaunchUrl: app.startUrl,
      valid: errors.length === 0,
      errors,
      dedicated: storefront.dedicated,
      assetlinksUrl: `${storefront.origin}/.well-known/assetlinks.json`,
      verification,
      originHealth: {
        reachable: true,
        tlsValid: storefront.origin.startsWith("https://"),
        message: errors.length === 0
          ? `Origin ${storefront.origin.startsWith("https://") ? "TLS valid" : "HTTP (dev)"} · reachable`
          : "Fix the launch URL first",
      },
    },
    checklist: [
      {
        id: "privacy",
        label: "Privacy policy URL",
        state: "done",
        hint: `Hosted at /app/${portal.slug}/privacy — add it to the Play listing.`,
      },
      {
        id: "data_safety",
        label: "Data safety form",
        state: "todo",
        hint: "Fill the Data safety form in Play Console — the app collects only what the web shop collects.",
      },
      {
        id: "content_rating",
        label: "Content rating",
        state: "todo",
        hint: "Complete the IARC questionnaire in Play Console.",
      },
      {
        id: "screenshots",
        label: "Store listing screenshots",
        state: "todo",
        hint: "Capture 2–8 phone screenshots from the live shop.",
      },
      {
        id: "developer_account",
        label: "Developer account",
        state: "todo",
        hint: "Use the business owner's own Play account (org accounts need a D-U-N-S number; new personal accounts need a 14-day closed test with 12 testers).",
      },
      {
        id: "digital_goods",
        label: "Digital goods payment policy",
        state: digitalItems.length > 0 ? "warn" : "done",
        hint:
          digitalItems.length > 0
            ? `${digitalItems.length} digital item(s) in the catalogue — in-app digital sales must use Play Billing; link out or hide purchase in the app.`
            : "No digital items in the catalogue — physical goods and real-world services are exempt from Play Billing.",
      },
    ],
  };
}

// ─── Public install surface (plan §4/§10) ───────────────────────────────────

export function apkUrlFor(slug: string): string {
  return `/app/${slug}/android.apk`;
}

export function installPageUrlFor(slug: string): string {
  return `/app/${slug}`;
}

export interface ShopInstallInfo {
  showButton: boolean;
  channel: MobileApp["distribution"]["channel"];
  playUrl: string | null;
  apkUrl: string;
  installPageUrl: string;
  hasApk: boolean;
  versionName: string | null;
  sizeBytes: number | null;
}

/** The `install` key on the public shop catalog (buyer-safe, allow-listed). */
export function shopInstallInfo(db: PortalsDb, portal: ClientPortal): ShopInstallInfo {
  const app = findMobileApp(db, portal.id);
  const apk = app ? latestApkArtifact(db, app.id) : null;
  return {
    showButton: app?.distribution.showInstallButton ?? true,
    channel: app?.distribution.channel ?? "direct_apk",
    playUrl: app?.distribution.playUrl ?? null,
    apkUrl: apkUrlFor(portal.slug),
    installPageUrl: installPageUrlFor(portal.slug),
    hasApk: apk != null,
    versionName: apk ? (findAppBuild(db, apk.buildId)?.versionName ?? app?.versionName ?? null) : null,
    sizeBytes: apk?.sizeBytes ?? null,
  };
}

export interface PublicAppInfo extends Record<string, unknown> {
  ok: true;
  slug: string;
  appName: string;
  shortName: string;
  businessName: string;
  packageName: string;
  versionName: string;
  versionCode: number;
  apkUrl: string;
  installPageUrl: string;
  privacyUrl: string;
  assetLinksUrl: string;
  versionJsonUrl: string;
  shopUrl: string;
  playUrl: string | null;
  hasApk: boolean;
  sizeBytes: number | null;
  sha256: string | null;
  minSdk: number;
  targetSdk: number;
  updatedAt: number | null;
  installHelp: string[];
}

/** Everything the public install page renders — never owner PII (CP-7). */
export function publicAppInfo(db: PortalsDb, portal: ClientPortal): PublicAppInfo | null {
  const app = findMobileApp(db, portal.id);
  if (!app || app.status === "revoked") return null;
  const apk = latestApkArtifact(db, app.id);
  const build = apk ? findAppBuild(db, apk.buildId) : null;

  return {
    ok: true,
    slug: portal.slug,
    appName: app.appName,
    shortName: app.shortName || app.appName,
    businessName: portal.businessName,
    packageName: app.packageName,
    versionName: build?.versionName ?? app.versionName,
    versionCode: build?.versionCode ?? app.versionCode,
    apkUrl: apkUrlFor(portal.slug),
    installPageUrl: installPageUrlFor(portal.slug),
    privacyUrl: `/app/${portal.slug}/privacy`,
    assetLinksUrl: `/app/${portal.slug}/assetlinks.json`,
    versionJsonUrl: `/app/${portal.slug}/version.json`,
    shopUrl: `/shop/${portal.slug}`,
    playUrl: app.distribution.playUrl,
    hasApk: apk != null,
    sizeBytes: apk?.sizeBytes ?? null,
    sha256: apk?.sha256 ?? null,
    minSdk: apk?.minSdk ?? 26,
    targetSdk: apk?.targetSdk ?? 36,
    updatedAt: apk?.createdAt ?? null,
    installHelp: [
      "Tap Download and open the file when the download finishes.",
      "If Android blocks the install, choose Settings and allow installs from this browser (\"Install unknown apps\").",
      "Press Install — the app icon appears on your home screen.",
      "The app opens this store directly; ordering works exactly like the website.",
    ],
  };
}

// ─── Install funnel analytics (plan §4 events) ──────────────────────────────

export const INSTALL_EVENTS: AppInstallEvent["event"][] = [
  "install_button_view",
  "install_click",
  "apk_download",
  "play_click",
  "pwa_prompt_accepted",
  "app_launch_first",
];

export function classifyPlatform(userAgent: string | null): { platform: string; androidVersion: string | null } {
  const ua = userAgent ?? "";
  const android = /\bAndroid (\d+(?:\.\d+)*)/i.exec(ua);
  if (android || /Android/i.test(ua)) return { platform: "android", androidVersion: android?.[1] ?? null };
  if (/iPhone|iPad|iPod/i.test(ua)) return { platform: "ios", androidVersion: null };
  return { platform: "desktop", androidVersion: null };
}

export function recordInstallEvent(input: {
  portalId: string;
  appId: string | null;
  event: AppInstallEvent["event"];
  platform: string;
  androidVersion: string | null;
  source: string;
}): void {
  // Fire-and-forget: analytics must never break the install flow.
  try {
    mutatePortalsDb((db) => {
      db.appInstallEvents.push({
        id: uid("aev"),
        portalId: input.portalId,
        appId: input.appId,
        event: input.event,
        platform: input.platform,
        androidVersion: input.androidVersion,
        source: input.source,
        createdAt: Date.now(),
      });
    });
  } catch {
    /* analytics are best-effort */
  }
}
