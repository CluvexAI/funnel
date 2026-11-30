// End-to-end Android build (plan §6.3) — provisions the SDK toolchain and
// produces a real signed APK. Opt-in because it downloads ~120 MB of SDK pieces
// on first run and takes a few minutes:
//
//   ANDROID_E2E=1 npx vitest run lib/client-portals/__tests__/android-build.e2e.test.ts

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ensureFreshApk, artifactFilePath, startAppBuild } from "@/lib/client-portals/android-build";
import { defaultMobileApp, nativeInputHash } from "@/lib/client-portals/mobile-app";
import {
  findAppBuild,
  findMobileApp,
  findSigningKey,
  getPortalsDb,
  latestApkArtifact,
  mutatePortalsDb,
  resetPortalsStore,
} from "@/lib/client-portals/store";
import { seedPortal } from "./helpers";

const RUN = process.env.ANDROID_E2E === "1";

let dir: string;
let previous: string | undefined;
let appId = "";
let portalId = "";

beforeAll(() => {
  if (!RUN) return;
  dir = mkdtempSync(path.join(tmpdir(), "portals-e2e-"));
  previous = process.env.PORTALS_STORE_PATH;
  process.env.PORTALS_STORE_PATH = path.join(dir, "store.json");
  resetPortalsStore();

  const portal = seedPortal({ slug: "e2e-shop", businessName: "E2E Test Store" });
  const app = defaultMobileApp(portal, null, "http://localhost:3000/shop/e2e-shop", "owner");
  appId = app.id;
  portalId = portal.id;
  mutatePortalsDb((db) => db.mobileApps.push(app));
}, 30_000);

afterAll(() => {
  if (!RUN) return;
  if (previous === undefined) delete process.env.PORTALS_STORE_PATH;
  else process.env.PORTALS_STORE_PATH = previous;
  rmSync(dir, { recursive: true, force: true });
  rmSync(path.join(process.cwd(), ".data", "app-artifacts", appId), { recursive: true, force: true });
  rmSync(path.join(process.cwd(), ".data", "app-keys", appId), { recursive: true, force: true });
});

describe.runIf(RUN)("full Android build pipeline", () => {
  it("builds, signs and verifies a downloadable APK", async () => {
    const seeded = findMobileApp(getPortalsDb(), portalId);
    if (!seeded) throw new Error("test setup broken — mobile app record missing");

    const build = await startAppBuild({
      appId,
      portalId,
      trigger: "manual",
      actorId: "e2e",
    });

    if (build.error) throw new Error(`build failed: ${build.error.message}`);
    expect(build.status).toBe("ready");
    expect(build.checks.signature).toBe("pass");

    const apk = latestApkArtifact(getPortalsDb(), appId);
    expect(apk).not.toBeNull();
    expect(apk!.type).toBe("apk");
    expect(apk!.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(apk!.sizeBytes).toBeGreaterThan(1000);

    const file = artifactFilePath(apk!);
    expect(file).not.toBeNull();
    const bytes = readFileSync(file!);
    expect(bytes.subarray(0, 2).toString("ascii")).toBe("PK"); // a real ZIP/APK
    expect(bytes.length).toBe(apk!.sizeBytes);

    // Keystore was generated and its certificate fingerprint recorded.
    const key = findSigningKey(getPortalsDb(), appId);
    expect(key).not.toBeNull();
    expect(key!.certSha256).toMatch(/^[0-9a-f]{64}$/);

    // The app record is ready and its rebuild flag is cleared.
    const app = findMobileApp(getPortalsDb(), portalId)!;
    expect(app.status).toBe("ready");
    expect(app.builtInputHash).toBe(nativeInputHash(app));
    // The package stays editable until the first Google Play upload (§5.2).
    expect(app.lockedPackageAt).toBeNull();
    expect(build.checks.assetlinks === "pass" || build.checks.assetlinks === "warn").toBe(true);

    // Every plan §6.2 artifact exists alongside the APK.
    const artifacts = getPortalsDb().appArtifacts.filter((a) => a.appId === appId);
    expect(artifacts.map((a) => a.type).sort()).toEqual(["apk", "build_report", "play_kit", "studio_zip"]);
  }, 600_000);

  it("fails the build with a clear message when the launch URL is private (acceptance 6)", async () => {
    mutatePortalsDb((db) => {
      const app = db.mobileApps.find((a) => a.id === appId)!;
      app.startUrl = `http://localhost:3000/p/e2e-shop`; // owner dashboard — never the app
    });
    const build = await startAppBuild({ appId, portalId, trigger: "manual", actorId: "e2e" });
    expect(build.status).toBe("failed");
    expect(build.error?.message).toMatch(/Build blocked — .*private area/);
    // Restore for the other tests.
    mutatePortalsDb((db) => {
      const app = db.mobileApps.find((a) => a.id === appId)!;
      app.startUrl = "http://localhost:3000/shop/e2e-shop";
      app.status = "ready";
    });
  }, 60_000);

  it("fails the build when the launch URL is plain HTTP off loopback (acceptance 6)", async () => {
    mutatePortalsDb((db) => {
      const app = db.mobileApps.find((a) => a.id === appId)!;
      app.startUrl = "http://order.example.com/"; // non-HTTPS, non-loopback
    });
    const build = await startAppBuild({ appId, portalId, trigger: "manual", actorId: "e2e" });
    expect(build.status).toBe("failed");
    expect(build.error?.message).toMatch(/Build blocked — .*HTTPS/);
    mutatePortalsDb((db) => {
      const app = db.mobileApps.find((a) => a.id === appId)!;
      app.startUrl = "http://localhost:3000/shop/e2e-shop";
      app.status = "ready";
    });
  }, 60_000);

  it("serves the cached APK without rebuilding when inputs are unchanged", async () => {
    const app = findMobileApp(getPortalsDb(), portalId);
    if (!app) throw new Error("test setup broken — mobile app record missing");
    const before = getPortalsDb().appBuilds.length;
    const apk = await ensureFreshApk(app, app.portalId);
    expect(apk).not.toBeNull();
    expect(getPortalsDb().appBuilds.length).toBe(before); // no new build
  }, 60_000);

  it("rebuilds on demand when native inputs changed", async () => {
    mutatePortalsDb((db) => {
      const app = db.mobileApps.find((a) => a.id === appId)!;
      app.appName = "Renamed E2E Store";
    });
    const app = findMobileApp(getPortalsDb(), portalId);
    if (!app) throw new Error("test setup broken — mobile app record missing");
    const apk = await ensureFreshApk(app, app.portalId);
    expect(apk).not.toBeNull();
    const build = findAppBuild(getPortalsDb(), apk!.buildId)!;
    expect(build.inputHash).toBe(nativeInputHash(findMobileApp(getPortalsDb(), portalId)!));
    expect(build.status).toBe("ready");
  }, 600_000);
});
