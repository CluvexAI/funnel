// Android Studio project generation + the ZIP that carries it.
//
// These tests don't just string-match the template — they walk the archive's
// central directory, inflate every entry and read the bytes back out, so a
// broken header offset or a bad deflate stream fails loudly here rather than
// as a corrupt download in the owner's browser.

import { inflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  androidPackage,
  androidPackageSegment,
  androidProjectFiles,
  buildAndroidProjectZip,
  type AndroidProjectInput,
} from "../android-project";
import { defaultIconConfig } from "../app-icon";

const INPUT: AndroidProjectInput = {
  slug: "kaltivater-groups",
  businessName: "Kaltivater & Co <Labs>",
  shopUrl: "https://cluvex.example.com/shop/kaltivater-groups",
  primary: "#F97316",
  backgroundCss: "linear-gradient(165deg, #E0F2FE 0%, #BAE6FD 100%)",
  backgroundMode: "light",
  icon: defaultIconConfig("#F97316", "Kaltivater & Co <Labs>"),
};

interface Entry {
  content: Buffer;
  mode: number;
}

/** Walk the central directory and inflate every entry. */
function readZip(buf: Buffer): Map<string, Entry> {
  const eocd = buf.length - 22;
  expect(buf.readUInt32LE(eocd)).toBe(0x06054b50);

  const count = buf.readUInt16LE(eocd + 10);
  let offset = buf.readUInt32LE(eocd + 16);
  const out = new Map<string, Entry>();

  for (let i = 0; i < count; i += 1) {
    expect(buf.readUInt32LE(offset)).toBe(0x02014b50);
    const method = buf.readUInt16LE(offset + 10);
    const compressedSize = buf.readUInt32LE(offset + 20);
    const uncompressedSize = buf.readUInt32LE(offset + 24);
    const nameLen = buf.readUInt16LE(offset + 28);
    const extraLen = buf.readUInt16LE(offset + 30);
    const commentLen = buf.readUInt16LE(offset + 32);
    const externalAttrs = buf.readUInt32LE(offset + 38);
    const localOffset = buf.readUInt32LE(offset + 42);
    const name = buf.subarray(offset + 46, offset + 46 + nameLen).toString("utf8");

    expect(buf.readUInt32LE(localOffset)).toBe(0x04034b50);
    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const raw = buf.subarray(dataStart, dataStart + compressedSize);
    const content = method === 8 ? inflateRawSync(raw) : Buffer.from(raw);

    expect(content.length).toBe(uncompressedSize);
    out.set(name, { content, mode: (externalAttrs >>> 16) & 0xffff });

    offset += 46 + nameLen + extraLen + commentLen;
  }

  expect(out.size).toBe(count);
  return out;
}

const ROOT = "cluvex-kaltivater-groups-android";

describe("androidPackage", () => {
  it("turns a slug into a legal package segment", () => {
    expect(androidPackageSegment("kaltivater-groups")).toBe("kaltivater_groups");
    expect(androidPackage("kaltivater-groups")).toBe("com.adoll.shop.kaltivater_groups");
  });

  it("never yields a segment that starts with a digit", () => {
    expect(androidPackageSegment("99-fast-food")).toBe("fast_food");
  });

  it("avoids Java keywords", () => {
    expect(androidPackageSegment("class")).toBe("class_store");
    expect(androidPackageSegment("new")).toBe("new_store");
  });

  it("falls back when nothing survives sanitising", () => {
    expect(androidPackageSegment("---")).toBe("store");
    expect(androidPackageSegment("")).toBe("store");
  });
});

describe("androidProjectFiles", () => {
  it("covers a complete, buildable Gradle project", () => {
    const paths = androidProjectFiles(INPUT).map((f) => f.path);

    for (const required of [
      `${ROOT}/settings.gradle.kts`,
      `${ROOT}/build.gradle.kts`,
      `${ROOT}/gradle.properties`,
      `${ROOT}/gradle/wrapper/gradle-wrapper.properties`,
      `${ROOT}/gradlew`,
      `${ROOT}/gradlew.bat`,
      `${ROOT}/gradle/wrapper/gradle-wrapper.jar`,
      `${ROOT}/app/build.gradle.kts`,
      `${ROOT}/app/src/main/AndroidManifest.xml`,
      `${ROOT}/app/src/main/java/com/adoll/shop/kaltivater_groups/MainActivity.kt`,
      `${ROOT}/app/src/main/res/layout/activity_main.xml`,
      `${ROOT}/app/src/main/res/values/strings.xml`,
      `${ROOT}/app/src/main/res/values/colors.xml`,
      `${ROOT}/app/src/main/res/values/themes.xml`,
      `${ROOT}/app/src/main/res/drawable/splash_screen.xml`,
      `${ROOT}/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml`,
      `${ROOT}/app/src/main/res/mipmap-mdpi/ic_launcher.png`,
      `${ROOT}/app/src/main/res/mipmap-xxxhdpi/ic_launcher_foreground.png`,
      `${ROOT}/app/src/main/res/mipmap-xxxhdpi/ic_launcher_monochrome.png`,
      `${ROOT}/README.md`,
    ]) {
      expect(paths).toContain(required);
    }
  });

  it("points the shell at the live store", () => {
    const files = androidProjectFiles(INPUT);
    const main = files.find((f) => f.path.endsWith("MainActivity.kt"))!;
    expect(main.content).toContain(`package com.adoll.shop.kaltivater_groups`);
    expect(main.content).toContain(`START_URL = "${INPUT.shopUrl}"`);
    expect(main.content).toContain(`STORE_HOST = "cluvex.example.com"`);
    // Nothing is frozen into the APK — the store stays the source of truth.
    expect(main.content).toContain("loadUrl(START_URL)");
  });

  it("hard-blocks the owner/admin areas and falls back offline", () => {
    const files = androidProjectFiles(INPUT);
    const main = String(files.find((f) => f.path.endsWith("MainActivity.kt"))!.content);
    for (const blocked of ["/client-portals", "/owner", "/studio", "/admin", "/login-owner", "/dashboard", "/p/"]) {
      expect(main).toContain(`"${blocked}"`);
    }
    expect(main).toContain("loadUrl(START_URL)"); // blocked → storefront home
    expect(main).toContain("onReceivedError");
    expect(main).toContain("R.id.offlineRetry");

    const layout = String(files.find((f) => f.path.endsWith("activity_main.xml"))!.content);
    expect(layout).toContain(`android:id="@+id/offline"`);
    expect(layout).toContain(`android:id="@+id/offlineRetry"`);
    expect(layout).toContain(`@mipmap/ic_launcher_foreground`);

    const themes = String(files.find((f) => f.path.endsWith("themes.xml"))!.content);
    expect(themes).toContain(`android:windowBackground">@drawable/splash_screen`);
  });

  it("ships the generated logo in every adaptive layer — never a lock glyph", () => {
    const files = androidProjectFiles(INPUT);
    const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    for (const density of ["mdpi", "hdpi", "xhdpi", "xxhdpi", "xxxhdpi"]) {
      for (const name of ["ic_launcher.png", "ic_launcher_round.png", "ic_launcher_background.png", "ic_launcher_foreground.png", "ic_launcher_monochrome.png"]) {
        const entry = files.find((f) => f.path.endsWith(`mipmap-${density}/${name}`))!;
        expect(entry, `${density}/${name}`).toBeDefined();
        expect((entry.content as Buffer).subarray(0, 4).equals(PNG_MAGIC)).toBe(true);
      }
    }
    // The adaptive icon references the generated PNG layers.
    const adaptive = String(files.find((f) => f.path.endsWith("mipmap-anydpi-v26/ic_launcher.xml"))!.content);
    expect(adaptive).toContain(`@mipmap/ic_launcher_background`);
    expect(adaptive).toContain(`@mipmap/ic_launcher_foreground`);
    expect(adaptive).toContain(`@mipmap/ic_launcher_monochrome`);
  });

  it("wires the launcher label and an escape-safe business name", () => {
    const files = androidProjectFiles(INPUT);
    const strings = files.find((f) => f.path.endsWith("strings.xml"))!.content;
    expect(strings).toContain(`<string name="app_name">Kaltivater &amp; Co &lt;Labs&gt;</string>`);
  });

  it("keeps the system bars legible on a light canvas", () => {
    const files = androidProjectFiles(INPUT);
    const themes = files.find((f) => f.path.endsWith("themes.xml"))!.content;
    const colors = files.find((f) => f.path.endsWith("colors.xml"))!.content;

    expect(themes).toContain(`<item name="android:windowLightStatusBar">true</item>`);
    // First stop of the canvas gradient, not a guess.
    expect(colors).toContain(`<color name="store_background">#E0F2FE</color>`);
    expect(colors).toContain(`<color name="store_primary">#F97316</color>`);
  });

  it("marks gradlew executable and keeps the binary jar verbatim", () => {
    const files = androidProjectFiles(INPUT);
    const script = files.find((f) => f.path === `${ROOT}/gradlew`)!;
    expect(script.executable).toBe(true);
    expect(String(script.content)).toContain("#!/bin/sh");

    const jar = files.find((f) => f.path === `${ROOT}/gradle/wrapper/gradle-wrapper.jar`)!;
    expect(Buffer.isBuffer(jar.content)).toBe(true);
    expect((jar.content as Buffer).subarray(0, 2).toString("ascii")).toBe("PK");
  });

  it("declares a launcher activity and internet permission", () => {
    const manifest = androidProjectFiles(INPUT).find((f) => f.path.endsWith("AndroidManifest.xml"))!
      .content;
    expect(manifest).toContain(`android:name="android.permission.INTERNET"`);
    expect(manifest).toContain(`android:name="android.intent.category.LAUNCHER"`);
    expect(manifest).toContain(`android:name=".MainActivity"`);
  });
});

describe("buildAndroidProjectZip", () => {
  it("round-trips through the archive", () => {
    const zip = buildAndroidProjectZip(INPUT);
    expect(zip.subarray(0, 2).toString("ascii")).toBe("PK");

    const entries = readZip(zip);
    expect(entries.size).toBe(androidProjectFiles(INPUT).length);

    const settings = entries.get(`${ROOT}/settings.gradle.kts`)!.content.toString("utf8");
    expect(settings).toContain(`include(":app")`);

    const gradleProps = entries.get(`${ROOT}/gradle/wrapper/gradle-wrapper.properties`)!.content.toString("utf8");
    expect(gradleProps).toContain("gradle-8.9-bin.zip");

    const jar = entries.get(`${ROOT}/gradle/wrapper/gradle-wrapper.jar`)!.content;
    expect(jar.subarray(0, 2).toString("ascii")).toBe("PK");
    expect(jar.length).toBeGreaterThan(10_000);

    expect(entries.get(`${ROOT}/gradlew`)!.mode & 0o111).not.toBe(0);
    expect(entries.get(`${ROOT}/gradlew.bat`)!.mode & 0o111).toBe(0);
    expect(entries.get(`${ROOT}/app/build.gradle.kts`)!.mode & 0o111).toBe(0);
  });

  it("is byte-for-byte reproducible", () => {
    expect(buildAndroidProjectZip(INPUT).equals(buildAndroidProjectZip(INPUT))).toBe(true);
  });

  it("adapts to a different portal", () => {
    const other = buildAndroidProjectZip({
      slug: "urban-restro",
      businessName: "URBAN RESTRO",
      shopUrl: "https://cluvex.example.com/shop/urban-restro",
      primary: "#10B981",
      backgroundCss: "#0A0A0F",
      backgroundMode: "dark",
      icon: defaultIconConfig("#10B981", "URBAN RESTRO"),
    });
    const entries = readZip(other);
    expect(entries.has("cluvex-urban-restro-android/settings.gradle.kts")).toBe(true);

    const themes = entries.get("cluvex-urban-restro-android/app/src/main/res/values/themes.xml")!.content.toString("utf8");
    expect(themes).toContain(`<item name="android:windowLightStatusBar">false</item>`);
  });

  it("survives a colourless background value", () => {
    const zip = buildAndroidProjectZip({ ...INPUT, backgroundCss: null, primary: "not-a-colour" });
    const entries = readZip(zip);
    const colors = entries.get(`${ROOT}/app/src/main/res/values/colors.xml`)!.content.toString("utf8");
    expect(colors).toContain(`#0A0A0F`);
    expect(colors).toContain(`#EC4899`);
  });
});
