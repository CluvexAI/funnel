// Android build pipeline — source rendering for the templated shell (plan §6).
// These are the pure parts; the toolchain build itself is covered by
// android-build.e2e.test.ts (ANDROID_E2E=1).

import { describe, expect, it } from "vitest";
import { renderBuildSources, renderMainActivityJava } from "@/lib/client-portals/android-build";
import { defaultMobileApp, normalizeIconConfig } from "@/lib/client-portals/mobile-app";
import { decodePng, downsample, encodePng } from "@/lib/client-portals/png";
import { createZip, extractZip } from "@/lib/client-portals/zip";
import { portalFixture } from "./helpers";

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

function app(slug = "kaltivater", name = "Kaltivater Groups") {
  const a = defaultMobileApp(portalFixture({ slug, businessName: name }), null, `http://localhost:3000/shop/${slug}`, "owner");
  normalizeIconConfig(a);
  return a;
}

describe("renderMainActivityJava — the customer shell", () => {
  const src = renderMainActivityJava("com.adoll.shop.kaltivater", "http://localhost:3000/shop/kaltivater", "localhost:3000");

  it("launches into the public storefront with the store origin as its scope", () => {
    expect(src).toContain("package com.adoll.shop.kaltivater");
    expect(src).toContain(`START_URL = "http://localhost:3000/shop/kaltivater"`);
    expect(src).toContain(`STORE_HOST = "localhost:3000"`);
    expect(src).toContain("public class MainActivity extends Activity");
    // Off-store links escape to the system browser.
    expect(src).toContain("Intent.ACTION_VIEW");
  });

  it("hard-blocks the owner/admin paths and redirects to the storefront home (PROBLEM 1)", () => {
    for (const blocked of ["/client-portals", "/owner", "/studio", "/admin", "/login-owner", "/dashboard", "/p/"]) {
      expect(src).toContain(`"${blocked}"`);
    }
    expect(src).toContain("static boolean isBlockedPath(String path)");
    expect(src).toContain("activity.webView.loadUrl(START_URL)");
  });

  it("has an offline fallback so the app never looks like a dead redirect", () => {
    expect(src).toContain("onReceivedError");
    expect(src).toContain("R.id.offlineRetry");
    expect(src).toContain("showOffline(");
    expect(src).toContain("hideOffline()");
    expect(src).toContain("ERR_ABORTED");
  });

  it("filters aborted loads and auto-clears the overlay on new page loads", () => {
    // ERR_ABORTED from retry taps / redirects must never show the offline screen.
    expect(src).toContain('descStr.contains("ERR_ABORTED")');
    // onPageStarted hides the offline overlay so successful loads recover.
    expect(src).toContain("activity.hideOffline()");
    // Background auto-retry keeps trying every few seconds.
    expect(src).toContain("AutoRetryRunnable");
    expect(src).toContain("AUTO_RETRY_MS");
  });

  it("shows a specific error detail for SSL, DNS, connect and timeout failures", () => {
    expect(src).toContain("ERROR_FAILED_SSL_HANDSHAKE");
    expect(src).toContain("ERROR_HOST_LOOKUP");
    expect(src).toContain("ERROR_CONNECT");
    expect(src).toContain("ERROR_TIMEOUT");
    expect(src).toContain("offlineDetail");
  });

  it("never emits anonymous inner classes — D8 cannot dex them from newer JDKs", () => {
    // Regression guard: one anonymous class slipped in and broke every build.
    expect(src).not.toMatch(/new\s+\w+(\.\w+)*\s*\([^;]*\)\s*\{/);
    expect(src).toContain("private static final class OfflineRetryListener");
  });

  it("escapes values injected into Java string literals", () => {
    const escaped = renderMainActivityJava("com.adoll.shop.x", `https://x.example/a"b`, "x.example");
    expect(escaped).toContain(`START_URL = "https://x.example/a\\"b"`);
  });
});

describe("renderBuildSources", () => {
  const files = renderBuildSources(app(), 7);
  const byPath = new Map(files.map((f) => [f.path, f.content.toString() as string]));

  it("writes a manifest with the unique applicationId and version baked in", () => {
    const manifest = byPath.get("AndroidManifest.xml")!;
    expect(manifest).toContain(`package="com.adoll.shop.kaltivater"`);
    expect(manifest).toContain(`android:versionCode="7"`);
    expect(manifest).toContain(`android:versionName="1.0.0"`);
    expect(manifest).toContain(`android:name=".MainActivity"`);
    expect(manifest).toContain(`android:exported="true"`);
    expect(manifest).toContain("android.permission.INTERNET");
    expect(manifest).toContain("android.permission.ACCESS_NETWORK_STATE");
    expect(manifest).toContain("android:networkSecurityConfig");
  });

  it("generates a network_security_config that allows HTTPS and cleartext loopback", () => {
    const config = byPath.get("res/xml/network_security_config.xml")!;
    expect(config).toContain("cleartextTrafficPermitted=\"false\"");
    expect(config).toContain("cleartextTrafficPermitted=\"true\"");
    expect(config).toContain("localhost");
    expect(config).toContain("127.0.0.1");
    expect(config).toContain("10.0.2.2");
  });

  it("carries the template resources: splash, offline layout, launcher layers", () => {
    expect(byPath.has("res/values/strings.xml")).toBe(true);
    expect(byPath.has("res/values/themes.xml")).toBe(true);
    expect(byPath.has("res/layout/activity_main.xml")).toBe(true);
    expect(byPath.has("res/drawable/splash_screen.xml")).toBe(true);
    expect(byPath.has("res/mipmap-anydpi-v26/ic_launcher.xml")).toBe(true);
    expect(byPath.get("res/values/strings.xml")).toContain("Kaltivater Groups");
    expect(byPath.get("res/values/themes.xml")).toContain("@drawable/splash_screen");
    expect(byPath.get("res/layout/activity_main.xml")).toContain(`android:id="@+id/offline"`);
  });

  it("generates the store's logo in every launcher size and adaptive layer", () => {
    for (const density of ["mdpi", "hdpi", "xhdpi", "xxhdpi", "xxxhdpi"]) {
      for (const name of ["ic_launcher.png", "ic_launcher_round.png", "ic_launcher_background.png", "ic_launcher_foreground.png", "ic_launcher_monochrome.png"]) {
        const entry = files.find((f) => f.path === `res/mipmap-${density}/${name}`)!;
        expect(entry, `${density}/${name}`).toBeDefined();
        expect((entry.content as Buffer).subarray(0, 4).equals(PNG_MAGIC)).toBe(true);
      }
    }
  });

  it("puts the Java shell under the package path", () => {
    expect(byPath.has("java/com/adoll/shop/kaltivater/MainActivity.java")).toBe(true);
    expect(byPath.get("java/com/adoll/shop/kaltivater/MainActivity.java")).toContain("package com.adoll.shop.kaltivater;");
  });

  it("gives every store a unique applicationId, name and icon (acceptance 4)", () => {
    const a = renderBuildSources(app("kaltivater", "Kaltivater Groups"), 1);
    const b = renderBuildSources(app("urban-restro", "Urban Restro"), 1);
    const find = (fs: typeof a, p: string) => fs.find((f) => f.path === p)!.content as Buffer;

    expect(find(a, "AndroidManifest.xml").toString()).toContain('package="com.adoll.shop.kaltivater"');
    expect(find(b, "AndroidManifest.xml").toString()).toContain('package="com.adoll.shop.urban_restro"');
    expect(find(a, "res/values/strings.xml").toString()).toContain("Kaltivater Groups");
    expect(find(b, "res/values/strings.xml").toString()).toContain("Urban Restro");
    // Different monograms → different icon bytes.
    expect(find(a, "res/mipmap-mdpi/ic_launcher.png").equals(find(b, "res/mipmap-mdpi/ic_launcher.png"))).toBe(false);
  });

  it("uses the portal slug for custom-domain stores where the URL has no /shop/ segment", () => {
    // Custom domain: startUrl is https://kaltivater.example.com/ — no /shop/{slug} to extract.
    const customDomainApp = defaultMobileApp(
      portalFixture({ slug: "kaltivater-groups", businessName: "Kaltivater Groups" }),
      null,
      "https://kaltivater.example.com/",
      "owner",
    );
    normalizeIconConfig(customDomainApp);

    // The Java shell path is derived from packageName, not the slug.
    const files = renderBuildSources(customDomainApp, 1);
    const javaFile = files.find((f) => f.path === "java/com/adoll/shop/kaltivater_groups/MainActivity.java");
    expect(javaFile).toBeDefined();
    // The launch URL is the custom-domain storefront, not a /shop/ path.
    expect(javaFile!.content.toString()).toContain('START_URL = "https://kaltivater.example.com/"');
    expect(javaFile!.content.toString()).toContain('STORE_HOST = "kaltivater.example.com"');

    // The explicit slug parameter is used by the template (Studio project ZIP naming).
    const filesWithSlug = renderBuildSources(customDomainApp, 1, "kaltivater-groups");
    expect(filesWithSlug.find((f) => f.path === "java/com/adoll/shop/kaltivater_groups/MainActivity.java")).toBeDefined();
  });
});

describe("PNG utilities", () => {
  it("round-trips through the decoder", () => {
    const rgba = new Uint8Array(4 * 3 * 4);
    for (let i = 0; i < rgba.length; i += 1) rgba[i] = (i * 7) % 256;
    const decoded = decodePng(encodePng(4, 3, rgba));
    expect(decoded.width).toBe(4);
    expect(decoded.height).toBe(3);
    expect(Buffer.from(decoded.rgba).equals(Buffer.from(rgba))).toBe(true);
  });

  it("rejects files that are not PNGs", () => {
    expect(() => decodePng(Buffer.from("nope"))).toThrow(/Not a PNG/);
  });

  it("downsamples with premultiplied alpha", () => {
    const up = new Uint8Array(4 * 4 * 4); // 2×2 target from 4×4 source
    up.fill(200);
    const small = downsample(up, 4, 4, 2);
    expect(small.length).toBe(2 * 2 * 4);
    expect(small[0]).toBe(200);
    expect(small[3]).toBe(200);
  });
});

describe("ZIP round-trip (APK repacking)", () => {
  it("extracts exactly what was packed, deflate and stored alike", () => {
    const big = "lorem ipsum ".repeat(200);
    const zip = createZip([
      { path: "a.txt", content: big },
      { path: "resources.arsc", content: Buffer.from([1, 2, 3, 4]), stored: true },
      { path: "dir/b.txt", content: "hello" },
    ]);
    const entries = extractZip(zip);
    expect(entries.map((e) => e.path).sort()).toEqual(["a.txt", "dir/b.txt", "resources.arsc"]);
    expect(entries.find((e) => e.path === "a.txt")!.content.toString()).toBe(big);
    expect(entries.find((e) => e.path === "resources.arsc")!.content.equals(Buffer.from([1, 2, 3, 4]))).toBe(true);
  });

  it("rejects archives that are not ZIPs", () => {
    expect(() => extractZip(Buffer.from("not a zip at all"))).toThrow();
  });
});
