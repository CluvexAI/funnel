// Store Studio ▸ Mobile App — validation, rebuild detection and the public
// install surfaces (plan §4/§5.2/§10). The public shapes must stay buyer-safe.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  applyAppPatch,
  classifyPlatform,
  defaultMobileApp,
  ensureMobileApp,
  nativeInputHash,
  needsRebuild,
  publicAppInfo,
  shopInstallInfo,
  validateAppPatch,
} from "@/lib/client-portals/mobile-app";
import { serviceWorkerSource } from "@/lib/client-portals/pwa";
import { getPortalsDb, mutatePortalsDb, resetPortalsStore } from "@/lib/client-portals/store";
import type { MobileApp } from "@/lib/client-portals/types";
import { seedPortal } from "./helpers";

let dir: string;
let previous: string | undefined;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "portals-mapp-"));
  previous = process.env.PORTALS_STORE_PATH;
  process.env.PORTALS_STORE_PATH = path.join(dir, "store.json");
  resetPortalsStore();
});

afterEach(() => {
  if (previous === undefined) delete process.env.PORTALS_STORE_PATH;
  else process.env.PORTALS_STORE_PATH = previous;
  rmSync(dir, { recursive: true, force: true });
});

function seededApp(): { portal: ReturnType<typeof seedPortal>; app: MobileApp } {
  const portal = seedPortal({ slug: "kaltivater", businessName: "Kaltivater Groups" });
  const app = defaultMobileApp(portal, null, "http://localhost:3000/shop/kaltivater", "owner");
  mutatePortalsDb((db) => db.mobileApps.push(app));
  return { portal, app };
}

describe("defaultMobileApp (plan §5.2 defaults)", () => {
  it("derives a legal, unique applicationId from the portal slug", () => {
    const portal = seedPortal({ slug: "kaltivater-groups" });
    const app = defaultMobileApp(portal, null, "http://localhost:3000/shop/kaltivater-groups", "owner");
    expect(app.packageName).toBe("com.adoll.shop.kaltivater_groups");
    expect(app.platform).toBe("android");
    expect(app.status).toBe("draft");
    expect(app.distribution.channel).toBe("direct_apk"); // APK downloads by default
  });

  it("generates a monogram logo config — never a lock or placeholder glyph", () => {
    const { app } = seededApp();
    expect(app.icon.monogram).toBe("KG");
    expect(app.icon.style).toBe("gradient");
    expect(app.icon.logoUrl).toBeNull();
    expect(app.icon.secondary).toMatch(/^#[0-9A-F]{6}$/);
  });

  it("starts with no build so the Install App button builds on demand", () => {
    const { app } = seededApp();
    expect(app.builtInputHash).toBeNull();
    expect(needsRebuild(app)).toBe(true);
  });
});

describe("validateAppPatch (plan §5.2 field rules)", () => {
  it("enforces the Play title and launcher label limits", () => {
    const { app } = seededApp();
    const db = getPortalsDb();
    expect(validateAppPatch(db, app, { appName: "x".repeat(31) })).toContain(
      "App name must be 30 characters or fewer (Play title limit).",
    );
    expect(validateAppPatch(db, app, { shortName: "abcdefghijklm" })).toContain(
      "Short name must be 12 characters or fewer (launcher label).",
    );
  });

  it("blocks Google/Play trademark terms in the app name", () => {
    const { app } = seededApp();
    expect(validateAppPatch(getPortalsDb(), app, { appName: "Google Play Store" }).length).toBeGreaterThan(0);
  });

  it("rejects malformed and colliding package names", () => {
    const { app } = seededApp();
    expect(validateAppPatch(getPortalsDb(), app, { packageName: "NotAPackage" }).length).toBeGreaterThan(0);

    const portal2 = seedPortal({ slug: "other-shop" });
    const other = defaultMobileApp(portal2, null, "http://localhost:3000/shop/other-shop", "owner");
    mutatePortalsDb((db) => db.mobileApps.push(other));
    expect(
      validateAppPatch(getPortalsDb(), app, { packageName: other.packageName }),
    ).toContain("That package name is already used by another store.");
  });

  it("locks the package name after the first Google Play upload", () => {
    const { app } = seededApp();
    app.lockedPackageAt = Date.now();
    expect(validateAppPatch(getPortalsDb(), app, { packageName: "com.adoll.shop.changed" })).toContain(
      "Package name is locked after the first Google Play upload.",
    );
  });

  it("validates the semantic version format", () => {
    const { app } = seededApp();
    expect(validateAppPatch(getPortalsDb(), app, { versionName: "1.0" }).length).toBeGreaterThan(0);
    expect(validateAppPatch(getPortalsDb(), app, { versionName: "2.3.4" })).toEqual([]);
  });
});

describe("applyAppPatch", () => {
  it("applies identity and distribution changes", () => {
    const { app } = seededApp();
    applyAppPatch(app, {
      appName: "  Kaltivater  ",
      shortName: "Kalti",
      versionName: "1.2.0",
      distribution: { channel: "both", playUrl: "https://play.google.com/store/apps/details?id=x" },
    });
    expect(app.appName).toBe("Kaltivater");
    expect(app.shortName).toBe("Kalti");
    expect(app.versionName).toBe("1.2.0");
    expect(app.distribution.channel).toBe("both");
    expect(app.distribution.playUrl).toContain("play.google.com");
  });

  it("never changes a locked package name", () => {
    const { app } = seededApp();
    app.lockedPackageAt = Date.now();
    applyAppPatch(app, { packageName: "com.adoll.shop.evil" });
    expect(app.packageName).toBe("com.adoll.shop.kaltivater");
  });

  it("locks the package on Play-upload confirmation, not on builds", () => {
    const { app } = seededApp();
    expect(app.lockedPackageAt).toBeNull();
    applyAppPatch(app, { confirmPlayUpload: true });
    expect(app.lockedPackageAt).not.toBeNull();
    expect(app.packageName).toBe("com.adoll.shop.kaltivater"); // untouched by the lock
  });

  it("updates the icon config through patches", () => {
    const { app } = seededApp();
    applyAppPatch(app, { icon: { style: "outline", seed: 3 } });
    expect(app.icon.style).toBe("outline");
    expect(app.icon.seed).toBe(3);
    expect(app.icon.monogram).toBe("KG"); // kept
    applyAppPatch(app, { icon: { monogram: "KX" } });
    expect(app.icon.monogram).toBe("KX");
  });
});

describe("rebuild detection (plan §5.2)", () => {
  it("is stable for identical native inputs and changes with them", () => {
    const { app } = seededApp();
    const h1 = nativeInputHash(app);
    expect(nativeInputHash(app)).toBe(h1);

    applyAppPatch(app, { appName: "Renamed Store" });
    expect(nativeInputHash(app)).not.toBe(h1);
  });

  it("ignores distribution changes — they are not baked into the APK", () => {
    const { app } = seededApp();
    const before = nativeInputHash(app);
    applyAppPatch(app, { distribution: { channel: "both", playUrl: "https://play.google.com/x" } });
    expect(nativeInputHash(app)).toBe(before);
  });

  it("clears the rebuild flag once the hash is recorded", () => {
    const { app } = seededApp();
    app.builtInputHash = nativeInputHash(app);
    expect(needsRebuild(app)).toBe(false);
    applyAppPatch(app, { appName: "Changed Later" });
    expect(needsRebuild(app)).toBe(true);
  });
});

describe("public install surfaces stay buyer-safe", () => {
  it("shopInstallInfo exposes only button configuration", () => {
    const { portal, app } = seededApp();
    const info = shopInstallInfo(getPortalsDb(), portal);
    expect(info.showButton).toBe(true);
    expect(info.channel).toBe("direct_apk");
    expect(info.apkUrl).toBe("/app/kaltivater/android.apk");
    expect(info.hasApk).toBe(false);

    mutatePortalsDb((db) => {
      const stored = db.mobileApps.find((a) => a.id === app.id)!;
      stored.distribution.showInstallButton = false;
    });
    expect(shopInstallInfo(getPortalsDb(), portal).showButton).toBe(false);
  });

  it("publicAppInfo never leaks owner PII or internal records", () => {
    const { portal } = seededApp();
    const info = publicAppInfo(getPortalsDb(), portal);
    expect(info).not.toBeNull();
    const serialized = JSON.stringify(info);
    expect(serialized).not.toContain("accessCode");
    expect(serialized).not.toContain(portal.email);
    expect(serialized).not.toContain("passwordEnc");
    expect(info!.apkUrl).toBe("/app/kaltivater/android.apk");
    expect(info!.installHelp.length).toBeGreaterThan(0);
  });

  it("returns null for revoked apps", () => {
    const { portal, app } = seededApp();
    mutatePortalsDb((db) => {
      const stored = db.mobileApps.find((a) => a.id === app.id)!;
      stored.status = "revoked";
    });
    expect(publicAppInfo(getPortalsDb(), portal)).toBeNull();
  });
});

describe("classifyPlatform (plan §4 device matrix)", () => {
  it("detects Android with its version", () => {
    const r = classifyPlatform("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36");
    expect(r.platform).toBe("android");
    expect(r.androidVersion).toBe("14");
  });

  it("detects iOS and desktop", () => {
    expect(classifyPlatform("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Safari").platform).toBe("ios");
    expect(classifyPlatform("Mozilla/5.0 (Windows NT 10.0; Win64; x64)").platform).toBe("desktop");
    expect(classifyPlatform(null).platform).toBe("desktop");
  });
});

describe("ensureMobileApp — start URL migration (PROBLEM 1)", () => {
  it("corrects a stale start URL that points at the owner dashboard", () => {
    const portal = seedPortal({ slug: "kaltivater", businessName: "Kaltivater Groups" });
    // Create with a dashboard URL (simulating a legacy record).
    const app = defaultMobileApp(portal, null, "http://localhost:3000/p/kaltivater", "owner");
    mutatePortalsDb((db) => db.mobileApps.push(app));
    expect(app.startUrl).toBe("http://localhost:3000/p/kaltivater");

    // ensureMobileApp should detect the invalid URL and fix it.
    const corrected = ensureMobileApp(portal, null, "http://localhost:3000/shop/kaltivater", "system");
    expect(corrected.startUrl).toBe("http://localhost:3000/shop/kaltivater");
  });

  it("corrects a stale start URL that points at a private path", () => {
    const portal = seedPortal({ slug: "kaltivater", businessName: "Kaltivater Groups" });
    const app = defaultMobileApp(portal, null, "http://localhost:3000/client-portals/kaltivater", "owner");
    mutatePortalsDb((db) => db.mobileApps.push(app));

    const corrected = ensureMobileApp(portal, null, "http://localhost:3000/shop/kaltivater", "system");
    expect(corrected.startUrl).toBe("http://localhost:3000/shop/kaltivater");
  });

  it("keeps a valid start URL unchanged", () => {
    const portal = seedPortal({ slug: "kaltivater", businessName: "Kaltivater Groups" });
    const app = defaultMobileApp(portal, null, "http://localhost:3000/shop/kaltivater", "owner");
    mutatePortalsDb((db) => db.mobileApps.push(app));

    const result = ensureMobileApp(portal, null, "http://localhost:3000/shop/kaltivater", "system");
    expect(result.startUrl).toBe("http://localhost:3000/shop/kaltivater");
  });

  it("returns the same record on subsequent calls (idempotent)", () => {
    const portal = seedPortal({ slug: "kaltivater", businessName: "Kaltivater Groups" });
    const first = ensureMobileApp(portal, null, "http://localhost:3000/shop/kaltivater", "system");
    const second = ensureMobileApp(portal, null, "http://localhost:3000/shop/kaltivater", "system");
    expect(second.id).toBe(first.id);
    expect(second.startUrl).toBe(first.startUrl);
  });
});

describe("serviceWorkerSource — offline fallback (plan §3)", () => {
  it("uses network-first for navigations with a timeout, not cache-first", () => {
    const sw = serviceWorkerSource("kaltivater");
    expect(sw).toContain("NAV_TIMEOUT_MS");
    expect(sw).toContain('req.mode === "navigate"');
  });

  it("passes page loads through unchanged, so the installed app's /shop/<slug>/ launch (a redirect) doesn't ERR_FAILED", () => {
    const sw = serviceWorkerSource("kaltivater");
    const nav = sw.slice(sw.indexOf('req.mode === "navigate"'), sw.indexOf("// Assets and API GETs"));
    // A navigation's redirect mode is "manual": answering it with a followed (redirected) response is rejected by Chrome.
    expect(nav).toContain("fetch(req)");
    expect(nav).not.toContain("redirect:");
    // Assets and API calls are plain fetches, where following a redirect is fine.
    expect(sw.slice(sw.indexOf("// Assets and API GETs"))).toContain('redirect: "follow"');
  });

  it("bumps the cache version so old broken workers are replaced", () => {
    const sw = serviceWorkerSource("kaltivater");
    expect(sw).toContain("portal-shop-kaltivater-v3");
    expect(sw).toContain("self.skipWaiting()");
    expect(sw).toContain("self.clients.claim()");
  });

  it("only falls back to the offline shell when the network actually fails", () => {
    const sw = serviceWorkerSource("kaltivater");
    // The catch block is the only path to the offline fallback.
    expect(sw).toContain(".catch(");
    expect(sw).toContain("caches.match(OFFLINE_URL)");
    // Never uses navigator.onLine (unreliable in WebView/TWA).
    expect(sw).not.toContain("navigator.onLine");
  });
});
