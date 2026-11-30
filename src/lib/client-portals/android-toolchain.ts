// Android build toolchain — locates or provisions the SDK pieces the APK
// pipeline needs (plan §6.2 "build worker image", scoped to this deployment).
//
// Only three tools are used and none of them need a full SDK install:
//   aapt2      — resource compile/link (produces the manifest + resources.arsc)
//   d8         — dexer (Java bytecode → classes.dex)
//   zipalign + apksigner — align and sign the package
// plus `android.jar` from the API 36 platform for compilation, and the JDK's
// own `javac`/`keytool`.
//
// They are downloaded from dl.google.com on first use into .data/android-sdk
// (git-ignored, ~120 MB total) so builds are reproducible on a fresh machine.

import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { extractZip } from "./zip";

export interface AndroidToolchain {
  /** Directory holding the provisioned SDK. */
  root: string;
  aapt2: string;
  zipalign: string;
  apksignerJar: string;
  d8Jar: string;
  androidJar: string;
  buildToolsVersion: string;
  platformVersion: string;
  /** javac / java / keytool from the JDK on PATH. */
  javac: string;
  java: string;
  keytool: string;
}

const BUILD_TOOLS_VERSION = "34.0.0";
const PLATFORM_API = 36;

function repoZip(name: string): string {
  return `https://dl.google.com/android/repository/${name}`;
}

function buildToolsZip(): string {
  const suffix = process.platform === "win32" ? "windows" : process.platform === "darwin" ? "darwin" : "linux";
  return repoZip(`build-tools_r34-${suffix}.zip`);
}

const PLATFORM_ZIP = repoZip(`platform-${PLATFORM_API}_r01.zip`);

export function androidSdkRoot(): string {
  return (
    process.env.ANDROID_SDK_ROOT ||
    process.env.ANDROID_HOME ||
    path.join(/*turbopackIgnore: true*/ process.cwd(), ".data", "android-sdk")
  );
}

const EXE = process.platform === "win32" ? ".exe" : "";

let jdkBinCache: string | null | undefined; // undefined = not probed yet

/**
 * Locate the JDK bin directory. PATH on developer machines often only carries
 * vendor shim directories that expose `java`/`javac` but not `keytool`, so ask
 * the JVM itself for `java.home` and fall back to a PATH walk with symlink
 * resolution. Memoised — the answer never changes mid-process.
 */
function jdkBinDir(): string | null {
  if (jdkBinCache !== undefined) return jdkBinCache;
  jdkBinCache = null;

  const home = process.env.JAVA_HOME;
  if (home && fileExists(path.join(home, "bin", `java${EXE}`))) {
    jdkBinCache = path.join(home, "bin");
    return jdkBinCache;
  }

  // Ask the running JVM where it lives — `java -XshowSettings:properties`
  // prints `java.home = …` even when invoked through a shim.
  try {
    const probe = spawnSync(`java${EXE}`, ["-XshowSettings:properties", "-version"], {
      encoding: "utf8",
      timeout: 20_000,
      windowsHide: true,
    });
    const out = `${probe.stdout ?? ""}${probe.stderr ?? ""}`;
    const match = /^\s*java\.home\s*=\s*(.+)\s*$/m.exec(out);
    if (match) {
      const bin = path.join(match[1].trim(), "bin");
      if (fileExists(path.join(bin, `keytool${EXE}`))) {
        jdkBinCache = bin;
        return jdkBinCache;
      }
    }
  } catch {
    /* fall through to the PATH walk */
  }

  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, `java${EXE}`);
    if (!fileExists(candidate)) continue;
    let real = candidate;
    try {
      real = realpathSync(candidate);
    } catch {
      /* keep the PATH hit */
    }
    const bin = path.dirname(real);
    if (fileExists(path.join(bin, `keytool${EXE}`))) {
      jdkBinCache = bin;
      return jdkBinCache;
    }
  }
  return jdkBinCache;
}

function jdkTool(name: string): string {
  const bin = jdkBinDir();
  return bin ? path.join(bin, `${name}${EXE}`) : `${name}${EXE}`;
}

function findFile(dir: string, match: (name: string) => boolean, depth = 3): string | null {
  if (!existsSync(dir)) return null;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isFile() && match(entry.name)) return full;
    if (entry.isDirectory() && depth > 0) {
      const found = findFile(full, match, depth - 1);
      if (found) return found;
    }
  }
  return null;
}

function fileExists(file: string): boolean {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

/** Best-effort discovery of a usable, already-installed toolchain. */
function discover(root: string): AndroidToolchain | null {
  const aapt2 = findFile(path.join(root, "build-tools"), (n) => n === `aapt2${EXE}` || n === "aapt2");
  const zipalign = findFile(path.join(root, "build-tools"), (n) => n === `zipalign${EXE}` || n === "zipalign");
  const apksignerJar = findFile(path.join(root, "build-tools"), (n) => n === "apksigner.jar");
  const d8Jar = findFile(path.join(root, "build-tools"), (n) => n === "d8.jar");
  const androidJar = path.join(root, "platforms", `android-${PLATFORM_API}`, "android.jar");
  if (aapt2 && zipalign && apksignerJar && d8Jar && fileExists(androidJar)) {
    return {
      root,
      aapt2,
      zipalign,
      apksignerJar,
      d8Jar,
      androidJar,
      buildToolsVersion: BUILD_TOOLS_VERSION,
      platformVersion: `android-${PLATFORM_API}`,
      javac: jdkTool("javac"),
      java: jdkTool("java"),
      keytool: jdkTool("keytool"),
    };
  }
  return null;
}

async function download(url: string): Promise<Buffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`SDK download failed (${res.status}) — ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

/**
 * Extract an SDK archive, then flatten whatever root folder Google packed it
 * under into `target` (the zips rename their root dir between revisions).
 */
async function installSdkZip(url: string, target: string, probe: (name: string) => boolean): Promise<void> {
  const zip = await download(url);
  const entries = extractZip(zip);
  mkdirSync(target, { recursive: true });

  // Strip the single common root directory the archives ship with.
  const roots = new Set(entries.map((e) => e.path.split("/")[0]));
  const prefix = roots.size === 1 && entries.every((e) => e.path.includes("/")) ? `${[...roots][0]}/` : "";

  for (const entry of entries) {
    const rel = entry.path.startsWith(prefix) ? entry.path.slice(prefix.length) : entry.path;
    if (!rel || rel.endsWith("/")) continue;
    const out = path.join(target, rel);
    mkdirSync(path.dirname(out), { recursive: true });
    writeFileSync(out, entry.content);
    if (!EXE && (probe(path.basename(out)) || path.basename(out) === "gradlew")) {
      try {
        chmodSync(out, 0o755);
      } catch {
        /* best effort — Windows ignores the bit */
      }
    }
  }
}

let provisioning: Promise<AndroidToolchain> | null = null;

/**
 * Idempotent toolchain bootstrap: reuse a system SDK when one exists, otherwise
 * download build-tools r34 + platform android-36 into `.data/android-sdk`.
 * Concurrent callers share one provisioning run.
 */
export function ensureAndroidToolchain(): Promise<AndroidToolchain> {
  const root = androidSdkRoot();

  // Already provisioned?
  const marker = path.join(root, "sdk-manifest.json");
  const known = discover(root);
  if (known && existsSync(marker)) return Promise.resolve(known);
  // A full SDK install (Android Studio) also just works.
  if (known && (process.env.ANDROID_SDK_ROOT || process.env.ANDROID_HOME)) return Promise.resolve(known);

  if (!provisioning) {
    provisioning = provision(root)
      .then((tc) => {
        writeFileSync(
          path.join(root, "sdk-manifest.json"),
          JSON.stringify(
            { buildTools: BUILD_TOOLS_VERSION, platform: `android-${PLATFORM_API}`, provisionedAt: Date.now() },
            null,
            2,
          ),
        );
        return tc;
      })
      .catch((err) => {
        provisioning = null;
        throw err;
      });
  }
  return provisioning;
}

async function provision(root: string): Promise<AndroidToolchain> {
  mkdirSync(root, { recursive: true });

  const btDir = path.join(root, "build-tools", BUILD_TOOLS_VERSION);
  const platDir = path.join(root, "platforms", `android-${PLATFORM_API}`);

  if (!findFile(btDir, (n) => n === `aapt2${EXE}` || n === "aapt2")) {
    rmSync(btDir, { recursive: true, force: true });
    await installSdkZip(buildToolsZip(), btDir, (n) => n === `aapt2${EXE}` || n === `zipalign${EXE}`);
  }
  if (!fileExists(path.join(platDir, "android.jar"))) {
    rmSync(platDir, { recursive: true, force: true });
    await installSdkZip(PLATFORM_ZIP, platDir, () => false);
    // Some platform archives nest android.jar one level down — flatten if so.
    const nested = findFile(platDir, (n) => n === "android.jar", 3);
    if (nested && nested !== path.join(platDir, "android.jar")) {
      renameSync(nested, path.join(platDir, "android.jar"));
    }
  }

  const tc = discover(root);
  if (!tc) throw new Error("Android SDK provisioning did not produce a usable toolchain");
  return tc;
}
