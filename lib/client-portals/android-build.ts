// Android APK build pipeline (plan §6/§7).
//
// Builds the store's templated WebView shell into a real, signed APK entirely
// with SDK command-line tools (no Gradle on the server):
//
//   aapt2 compile/link  → manifest + resources.arsc + res/**
//   javac + d8          → classes.dex
//   zipalign + apksigner→ aligned, signed, verified app-release.apk
//
// Artifacts land in .data/app-artifacts with SHA-256 checksums; the signing
// keystore is generated per app and kept in .data/app-keys (plan §7,
// platform-managed custody). The same inputs always rebuild the same app, and
// content/branding edits never require a rebuild — the shell loads the live shop.

import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { ensureAndroidToolchain, type AndroidToolchain } from "./android-toolchain";
import { androidProjectFiles, blockedPathsJavaArray, buildAndroidProjectZip, type AndroidProjectInput } from "./android-project";
import { ensureLocalUpload } from "@/lib/uploads/storage";
import { loadLogoPng, renderAppIconPng, renderFeatureGraphicPng } from "./app-icon";
import { decrypt, encrypt } from "./crypto";
import { nativeInputHash } from "./mobile-app";
import {
  findAppBuild,
  findSigningKey,
  getPortalsDb,
  latestApkArtifact,
  mutatePortalsDb,
  uid,
} from "./store";
import {
  assetLinksJson,
  checkOriginHealth,
  resolveStorefront,
  validateLaunchUrl,
  verifyAssetLinks,
  type Storefront,
} from "./storefront";
import type { AppArtifact, AppBuild, ClientPortal, MobileApp, PortalSettings } from "./types";
import { createZip, extractZip, type ZipEntry } from "./zip";

export const TEMPLATE_VERSION = "shop-app-shell-1.0.0";
export const MIN_SDK = 26;
export const TARGET_SDK = 36;

const ARTIFACTS_ROOT = () => path.join(process.cwd(), ".data", "app-artifacts");
const KEYS_ROOT = () => path.join(process.cwd(), ".data", "app-keys");
const BUILDS_ROOT = () => path.join(process.cwd(), ".data", "app-builds");

// ─── Process helpers (async — a build must never freeze the dev server) ─────

interface RunResult {
  stdout: string;
  stderr: string;
}

function run(cmd: string, args: string[], cwd: string, timeoutMs = 300_000): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, windowsHide: true });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`${path.basename(cmd)} timed out after ${timeoutMs / 1000}s`));
    }, timeoutMs);
    child.stdout.on("data", (d: Buffer) => (stdout += d.toString("utf8")));
    child.stderr.on("data", (d: Buffer) => (stderr += d.toString("utf8")));
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`${path.basename(cmd)} exited ${code}\n${stderr || stdout}`.trim()));
    });
  });
}

function sha256File(file: string): string {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

function listFiles(dir: string, match?: (name: string) => boolean): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full, match));
    else if (!match || match(entry.name)) out.push(full);
  }
  return out;
}

// ─── Source rendering (the templated shell) ─────────────────────────────────

function javaString(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function projectInputFor(app: MobileApp, slug?: string): AndroidProjectInput {
  return {
    slug: slug ?? appSlugOf(app),
    businessName: app.appName,
    shopUrl: app.startUrl,
    primary: app.colors.primary,
    backgroundCss: app.colors.background,
    backgroundMode: luminanceOf(app.colors.background) > 0.5 ? "light" : "dark",
    icon: app.icon,
  };
}

/**
 * Derive the store's slug for artifact naming and template rendering. Prefers
 * the portal slug passed through the build; falls back to extracting it from a
 * shared-origin start URL ({origin}/shop/{slug}). For custom-domain and
 * sub-domain origins the URL has no /shop/ segment, so the caller must supply
 * the slug explicitly — never guess "store" when a real slug is available.
 */
function appSlugOf(app: MobileApp, portalSlug?: string): string {
  if (portalSlug) return portalSlug;
  try {
    const m = /\/shop\/([^/?#]+)/.exec(new URL(app.startUrl).pathname);
    return decodeURIComponent(m?.[1] ?? "store");
  } catch {
    return "store";
  }
}

function luminanceOf(hex: string): number {
  const n = parseInt(hex.replace(/^#/, ""), 16);
  return (0.2126 * ((n >> 16) & 0xff) + 0.7152 * ((n >> 8) & 0xff) + 0.0722 * (n & 0xff)) / 255;
}

/** The Java twin of MainActivity.kt in the downloadable Studio project. */
export function renderMainActivityJava(pkg: string, shopUrl: string, host: string): string {
  return `package ${pkg};

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.graphics.Bitmap;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.KeyEvent;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.ProgressBar;
import android.widget.TextView;

/**
 * Native shell around the live storefront. Everything the customer sees —
 * products, prices, cart, checkout, branding — comes straight from the web app,
 * so this APK never goes stale.
 *
 * The app is strictly customer-facing: owner/admin areas are hard-blocked and
 * redirect to the storefront home, and any link off the store's origin opens in
 * the system browser. The WebView keeps its own cookie jar — a signed-in owner
 * session in the browser never changes what the app shows.
 *
 * Offline handling: the overlay is shown ONLY for genuine connectivity failures
 * (DNS, connect, timeout) — never for aborted loads, redirects or blocked-path
 * navigations. It auto-clears when a new page starts loading, and a background
 * retry loop keeps trying every few seconds so the customer never has to tap
 * "Try again" manually.
 *
 * The WebView/WebChrome clients are named static classes rather than anonymous
 * ones: D8 (build-tools r34) hits an internal error dexing anonymous classes
 * emitted by newer JDKs, and named classes keep the build reproducible.
 */
public class MainActivity extends Activity {

    private static final String START_URL = "${javaString(shopUrl)}";
    private static final String STORE_HOST = "${javaString(host)}";
    private static final String[] BLOCKED_PATHS = { ${blockedPathsJavaArray()} };
    private static final long AUTO_RETRY_MS = 4000;

    private WebView webView;
    private ProgressBar progress;
    private View offline;
    private TextView offlineDetail;
    private final Handler retryHandler = new Handler(Looper.getMainLooper());
    private boolean pageLoading = false;

    /** Owner/admin paths that must never appear in the customer app. */
    static boolean isBlockedPath(String path) {
        if (path == null) path = "/";
        String p = "/" + path.toLowerCase().replaceAll("^/+", "");
        for (String prefix : BLOCKED_PATHS) {
            if (p.equals(prefix.replaceAll("/$", "")) || p.startsWith(prefix)) return true;
        }
        return false;
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);

        webView = findViewById(R.id.webView);
        progress = findViewById(R.id.progress);
        offline = findViewById(R.id.offline);
        offlineDetail = findViewById(R.id.offlineDetail);

        Button retry = findViewById(R.id.offlineRetry);
        retry.setOnClickListener(new OfflineRetryListener(this));

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        settings.setAllowFileAccess(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);

        webView.setWebViewClient(new StoreWebViewClient(this));
        webView.setWebChromeClient(new StoreChromeClient(this));

        retryHandler.postDelayed(new AutoRetryRunnable(this), AUTO_RETRY_MS);

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else {
            webView.loadUrl(START_URL);
        }
    }

    /** Show the offline fallback with an optional error detail. */
    void showOffline(String detail) {
        webView.setVisibility(View.GONE);
        offline.setVisibility(View.VISIBLE);
        if (offlineDetail != null) {
            offlineDetail.setText(detail != null ? detail : "");
            offlineDetail.setVisibility(detail != null && !detail.isEmpty() ? View.VISIBLE : View.GONE);
        }
    }

    /** Hide the offline overlay and reveal the WebView. */
    void hideOffline() {
        offline.setVisibility(View.GONE);
        webView.setVisibility(View.VISIBLE);
    }

    /** Named (not anonymous) — D8 cannot dex anonymous classes from newer JDKs. */
    private static final class OfflineRetryListener implements View.OnClickListener {

        private final MainActivity activity;

        OfflineRetryListener(MainActivity activity) {
            this.activity = activity;
        }

        @Override
        public void onClick(View v) {
            activity.hideOffline();
            activity.webView.loadUrl(START_URL);
        }
    }

    /** Background auto-retry: keeps loading the storefront every few seconds while offline. */
    private static final class AutoRetryRunnable implements Runnable {

        private final MainActivity activity;

        AutoRetryRunnable(MainActivity activity) {
            this.activity = activity;
        }

        @Override
        public void run() {
            if (activity.offline.getVisibility() == View.VISIBLE && !activity.pageLoading) {
                activity.webView.loadUrl(START_URL);
            }
            activity.retryHandler.postDelayed(this, AUTO_RETRY_MS);
        }
    }

    /** Route links: store URLs stay, everything else hands off to the system. */
    private static final class StoreWebViewClient extends WebViewClient {

        private final MainActivity activity;

        StoreWebViewClient(MainActivity activity) {
            this.activity = activity;
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            String scheme = request.getUrl().getScheme();
            if (scheme == null) return false;
            scheme = scheme.toLowerCase();

            // tel:, mailto:, whatsapp:// and UPI links belong to their own apps.
            if (!scheme.equals("http") && !scheme.equals("https")) {
                try { view.getContext().startActivity(new Intent(Intent.ACTION_VIEW, request.getUrl())); } catch (Exception ignored) {}
                return true;
            }

            // Anywhere off the store opens in the system browser instead of
            // trapping the customer inside the app.
            String host = request.getUrl().getHost();
            if (!STORE_HOST.isEmpty() && (host == null || !host.equalsIgnoreCase(STORE_HOST))) {
                try { view.getContext().startActivity(new Intent(Intent.ACTION_VIEW, request.getUrl())); } catch (Exception ignored) {}
                return true;
            }

            // Owner/admin areas are never shown in the app — go back to the shop.
            String path = request.getUrl().getEncodedPath();
            if (isBlockedPath(path == null ? "/" : path)) {
                activity.webView.loadUrl(START_URL);
                return true;
            }
            return false;
        }

        @Override
        public void onPageStarted(WebView view, String url, Bitmap favicon) {
            super.onPageStarted(view, url, favicon);
            activity.pageLoading = true;
            activity.progress.setVisibility(View.VISIBLE);
            // A new page load supersedes any prior error — clear the overlay.
            activity.hideOffline();
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            super.onPageFinished(view, url);
            activity.pageLoading = false;
            activity.progress.setVisibility(View.GONE);
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            super.onReceivedError(view, request, error);
            if (request == null || !request.isForMainFrame()) return;
            // Aborted loads (retry taps, redirects, blocked-path navigations)
            // must never trigger the offline screen — the next load is already
            // in flight and onPageStarted will clear any stale overlay.
            CharSequence desc = error.getDescription();
            String descStr = desc != null ? desc.toString() : "";
            if (descStr.contains("ERR_ABORTED")) return;
            int code = error.getErrorCode();
            // Only genuine connectivity failures show the offline page.
            // SSL errors, bad URLs and other non-connectivity issues are
            // surfaced with a specific message instead.
            String detail;
            if (code == WebViewClient.ERROR_FAILED_SSL_HANDSHAKE) {
                detail = "SSL/TLS error — " + descStr;
            } else if (code == WebViewClient.ERROR_HOST_LOOKUP) {
                detail = "DNS lookup failed — " + descStr;
            } else if (code == WebViewClient.ERROR_CONNECT) {
                detail = "Connection refused — " + descStr;
            } else if (code == WebViewClient.ERROR_TIMEOUT) {
                detail = "Connection timed out — " + descStr;
            } else if (code == WebViewClient.ERROR_IO) {
                detail = "Network I/O error — " + descStr;
            } else {
                detail = "Network error (" + code + ") — " + descStr;
            }
            activity.showOffline(detail);
        }
    }

    /** Drive the top load bar while pages load. */
    private static final class StoreChromeClient extends WebChromeClient {

        private final MainActivity activity;

        StoreChromeClient(MainActivity activity) {
            this.activity = activity;
        }

        @Override
        public void onProgressChanged(WebView view, int newProgress) {
            if (newProgress >= 100) activity.progress.setVisibility(View.GONE);
        }
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK && webView.canGoBack()) {
            webView.goBack();
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        webView.saveState(outState);
    }

    @Override
    protected void onPause() {
        webView.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        webView.onResume();
        super.onResume();
    }

    @Override
    protected void onDestroy() {
        retryHandler.removeCallbacksAndMessages(null);
        webView.destroy();
        super.onDestroy();
    }
}
`;
}

/**
 * All files for the toolchain build: the manifest (with version baked in),
 * the Java shell, and the resources from the Studio template plus generated
 * PNG launcher icons (mipmap fallbacks for every density).
 */
export function renderBuildSources(
  app: MobileApp,
  versionCode: number,
  portalSlug?: string,
): Array<{ path: string; content: Buffer | string }> {
  const pkg = app.packageName;
  const input = projectInputFor(app, portalSlug);
  const host = (() => {
    try {
      return new URL(app.startUrl).host;
    } catch {
      return "";
    }
  })();

  const files: Array<{ path: string; content: Buffer | string }> = [];

  files.push({
    path: "AndroidManifest.xml",
    content: `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="${pkg}"
    android:versionCode="${versionCode}"
    android:versionName="${javaString(app.versionName)}">

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />

    <application
        android:allowBackup="true"
        android:icon="@mipmap/ic_launcher"
        android:roundIcon="@mipmap/ic_launcher_round"
        android:label="@string/app_name"
        android:supportsRtl="true"
        android:hardwareAccelerated="true"
        android:usesCleartextTraffic="false"
        android:networkSecurityConfig="@xml/network_security_config"
        android:theme="@style/Theme.CluvexStore">
        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:launchMode="singleTop"
            android:windowSoftInputMode="adjustResize"
            android:configChanges="orientation|screenSize|screenLayout|keyboardHidden|smallestScreenSize|uiMode">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>
`,
  });

  files.push({
    path: `java/${pkg.replace(/\./g, "/")}/MainActivity.java`,
    content: renderMainActivityJava(pkg, app.startUrl, host),
  });

  // Resources straight from the Studio template (layout, colours, themes,
  // splash, adaptive icon) — one source of truth for both build paths.
  const template = androidProjectFiles(input);
  for (const entry of template) {
    const marker = "/app/src/main/res/";
    const idx = entry.path.indexOf(marker);
    if (idx === -1) continue;
    const rel = entry.path.slice(idx + marker.length);
    files.push({
      path: `res/${rel}`,
      content: entry.content,
    });
  }

  // Launcher icon PNGs come from the shared template (androidIconResources):
  // generated monogram/logo in every density plus the adaptive layers.

  return files;
}

// ─── Signing keys (plan §7 — per-app, platform-managed) ─────────────────────

interface SigningKey {
  keystorePath: string;
  password: string;
  alias: string;
  certSha256: string;
}

async function ensureSigningKey(tc: AndroidToolchain, app: MobileApp): Promise<SigningKey> {
  const existing = findSigningKey(getPortalsDb(), app.id);
  const alias = "upload";
  const keystorePath = path.join(KEYS_ROOT(), app.id, "upload.p12");

  if (existing && existsSync(keystorePath)) {
    return {
      keystorePath,
      password: decrypt(existing.passwordEnc),
      alias: existing.alias,
      certSha256: existing.certSha256,
    };
  }

  const password = randomBytes(18).toString("base64url");
  mkdirSync(path.dirname(keystorePath), { recursive: true });
  rmSync(keystorePath, { force: true });

  await run(tc.keytool, [
    "-genkeypair",
    "-noprompt",
    "-keystore", keystorePath,
    "-storetype", "PKCS12",
    "-alias", alias,
    "-keyalg", "RSA",
    "-keysize", "4096",
    "-validity", "10000",
    "-storepass", password,
    "-keypass", password,
    "-dname", `CN=${app.appName.replace(/[^\p{L}\p{N} .-]/gu, "")}, O=Cluvex Store Apps, C=IN`,
  ], process.cwd());

  mutatePortalsDb((db) => {
    db.appSigningKeys = db.appSigningKeys.filter((k) => k.appId !== app.id);
    db.appSigningKeys.push({
      id: uid("akey"),
      appId: app.id,
      purpose: "direct_apk",
      alias,
      keystoreRef: path.relative(process.cwd(), keystorePath).replace(/\\/g, "/"),
      passwordEnc: encrypt(password),
      certSha256: "",
      algorithm: "RSA-4096",
      createdAt: Date.now(),
      rotatedAt: null,
      exportedAt: null,
      exportedBy: null,
    });
  });

  return { keystorePath, password, alias, certSha256: "" };
}

function rememberCertFingerprint(appId: string, certSha256: string): void {
  mutatePortalsDb((db) => {
    const key = db.appSigningKeys.find((k) => k.appId === appId);
    if (key) key.certSha256 = certSha256;
  });
}

// ─── Play Store kit + asset links (plan §8/§9/§6.2) ─────────────────────────

// Digital Asset Links live in lib/client-portals/storefront.ts (shared with the
// build-time verification and the /.well-known serving route).
export { assetLinksJson } from "./storefront";

export function buildPlayKit(
  app: MobileApp,
  portal: ClientPortal,
  certFingerprints: string[],
): ZipEntry[] {
  const shortDesc = `${app.appName} — browse the menu, order online and contact ${portal.businessName}.`.slice(0, 80);
  const fullDesc = [
    `${portal.businessName}'s official Android app.`,
    "",
    "Browse the full catalogue, see live prices, build a cart and place orders in a few taps. Call or WhatsApp the store straight from the app. Because the app loads the live store, new products, offers and prices appear immediately — no updates required.",
    "",
    `Support: ${portal.email || portal.phone || "see the in-app contact details"}`,
    "",
    "This app is a companion to the store's website and does not sell digital goods in-app.",
  ].join("\n");

  const logo = loadLogoPng(app.icon.logoUrl);

  return [
    { path: "listing/short-description.txt", content: shortDesc },
    { path: "listing/full-description.txt", content: fullDesc.slice(0, 4000) },
    { path: "listing/release-notes.txt", content: `Version ${app.versionName}: first Android release of ${app.appName}.` },
    { path: "graphics/icon-512.png", content: renderAppIconPng(app.icon, { size: 512, layer: "composite", mask: "none", logo }) },
    { path: "graphics/icon-1024.png", content: renderAppIconPng(app.icon, { size: 1024, layer: "composite", mask: "none", logo }) },
    {
      path: "graphics/feature-graphic-1024x500.png",
      content: renderFeatureGraphicPng(app.icon, { logo }),
    },
    {
      path: "privacy-policy.txt",
      content: `${portal.businessName} — Privacy Policy (generated)\n\nThis app is a companion to ${app.startUrl} and collects no more information than the website. Orders and contact details you submit are used only to fulfil your order and provide support. Analytics events (app installs and launches) are recorded anonymously to improve the app. No personal data is sold or shared with third parties except the services needed to operate the store (payment and delivery partners). To request data deletion, contact ${portal.email || portal.phone || "the store"}.\n`,
    },
    { path: "assetlinks.json", content: assetLinksJson(app.packageName, certFingerprints) },
    {
      path: "README.txt",
      content: [
        `Play Store kit for ${app.appName} (${app.packageName})`,
        "",
        "1. Create a developer account at play.google.com/console (use the business owner's account).",
        "2. Create the app, then upload the AAB built from the Android Studio project (Build > Generate Signed Bundle / APK).",
        "3. Copy listing/short-description.txt and listing/full-description.txt into the store listing.",
        "4. Upload graphics/icon-512.png as the app icon and graphics/feature-graphic-1024x500.png as the feature graphic.",
        "5. Add phone screenshots captured from the live shop.",
        "6. Paste the privacy-policy.txt content into a public page and use its URL in the listing.",
        "7. Complete the Data safety form and content rating questionnaires.",
        "8. Serve assetlinks.json at /.well-known/assetlinks.json on the app's domain when you switch to a Trusted Web Activity.",
        "",
        "New personal developer accounts must run a closed test with 12 testers for 14 continuous days before production access.",
      ].join("\n"),
    },
  ];
}

// ─── The pipeline ───────────────────────────────────────────────────────────

const runningBuilds = new Map<string, Promise<AppBuild>>();

export interface StartAppBuildInput {
  appId: string;
  portalId: string;
  trigger: AppBuild["trigger"];
  actorId: string;
}

/** One build per app at a time — concurrent callers share the running build. */
export function startAppBuild(input: StartAppBuildInput): Promise<AppBuild> {
  const running = runningBuilds.get(input.appId);
  if (running) return running;

  const promise = executeBuild(input).finally(() => {
    runningBuilds.delete(input.appId);
  });
  runningBuilds.set(input.appId, promise);
  return promise;
}

export function isBuildRunning(appId: string): boolean {
  return runningBuilds.has(appId);
}

async function executeBuild(input: StartAppBuildInput): Promise<AppBuild> {
  const now = Date.now();
  // The icon renderer reads the uploaded logo from disk; pull it from storage first if it isn't local.
  await ensureLocalUpload(getPortalsDb().mobileApps.find((a) => a.id === input.appId)?.icon.logoUrl);

  // Reserve the next version code and open the build record (§5.2).
  const build = mutatePortalsDb((db): AppBuild => {
    const app = db.mobileApps.find((a) => a.id === input.appId);
    if (!app) throw new Error("Mobile app not found");
    app.versionCode += 1;
    app.status = "building";
    app.updatedAt = now;
    const record: AppBuild = {
      id: uid("abuild"),
      appId: app.id,
      portalId: input.portalId,
      versionName: app.versionName,
      versionCode: app.versionCode,
      trigger: input.trigger,
      status: "building",
      startedAt: now,
      finishedAt: null,
      templateVersion: TEMPLATE_VERSION,
      sdkVersions: { buildTools: "", platform: `android-${TARGET_SDK}` },
      inputHash: nativeInputHash(app),
      log: [],
      error: null,
      checks: {},
      builtBy: input.actorId,
      creditsCharged: 0,
      createdAt: now,
    };
    db.appBuilds.push(record);
    return record;
  });

  const log: string[] = [];
  const step = (message: string) => {
    log.push(`${new Date().toISOString().slice(11, 19)} ${message}`);
    mutatePortalsDb((db) => {
      const rec = db.appBuilds.find((b) => b.id === build.id);
      if (rec) rec.log = [...log];
    });
  };

  try {
    const db = getPortalsDb();
    const app = db.mobileApps.find((a) => a.id === input.appId);
    const portal = db.portals.find((p) => p.id === input.portalId);
    if (!app || !portal) throw new Error("Mobile app or portal not found");

    // ── Build-time check (acceptance 4/6): the launch URL must be the public
    // storefront — never an owner/admin path, never plain HTTP off loopback.
    const storefront: Storefront = resolveStorefront(db, portal);
    step(`Storefront — ${storefront.launchUrl} (${storefront.kind})`);
    const launchErrors = validateLaunchUrl(app.startUrl, storefront);
    if (launchErrors.length > 0) {
      throw new Error(`Build blocked — ${launchErrors.join(" ")}`);
    }

    // ── Origin health (acceptance 4): the storefront origin must be reachable
    // with valid TLS and must not redirect to a private page.
    step(`Checking origin health — ${storefront.origin}`);
    const health = await checkOriginHealth(storefront);
    step(`Origin — ${health.message}`);
    if (!health.reachable || !health.sameOrigin) {
      throw new Error(`Build blocked — ${health.message}`);
    }

    const tc = await ensureAndroidToolchain();
    step(`Toolchain ready — build-tools ${tc.buildToolsVersion}, ${tc.platformVersion}`);
    mutatePortalsDb((d) => {
      const rec = d.appBuilds.find((b) => b.id === build.id);
      if (rec) rec.sdkVersions = { buildTools: tc.buildToolsVersion, platform: tc.platformVersion };
    });

    // Work directory for this build (kept for debugging, pruned with releases).
    const workDir = path.join(BUILDS_ROOT(), build.id);
    rmSync(workDir, { recursive: true, force: true });
    const resDir = path.join(workDir, "res");
    const srcDir = path.join(workDir, "src");
    const compiledDir = path.join(workDir, "compiled");
    const genDir = path.join(workDir, "gen");
    const classesDir = path.join(workDir, "classes");
    const dexDir = path.join(workDir, "dex");
    for (const dir of [resDir, srcDir, compiledDir, genDir, classesDir, dexDir]) mkdirSync(dir, { recursive: true });

    step("Rendering templated app sources");
    for (const file of renderBuildSources(app, build.versionCode, portal.slug)) {
      const out = file.path.startsWith("res/") ? path.join(resDir, file.path.slice(4)) : path.join(srcDir, file.path);
      mkdirSync(path.dirname(out), { recursive: true });
      writeFileSync(out, file.content);
    }

    step("aapt2 compile");
    await run(tc.aapt2, ["compile", "--dir", resDir, "-o", compiledDir], workDir);
    const flatFiles = listFiles(compiledDir, (n) => n.endsWith(".flat"));

    step("aapt2 link (manifest + resources)");
    const unsignedApk = path.join(workDir, "unsigned.apk");
    await run(
      tc.aapt2,
      [
        "link",
        "-o", unsignedApk,
        "-I", tc.androidJar,
        "--manifest", path.join(srcDir, "AndroidManifest.xml"),
        "--auto-add-overlay",
        "--java", genDir,
        "--min-sdk-version", String(MIN_SDK),
        "--target-sdk-version", String(TARGET_SDK),
        ...flatFiles,
      ],
      workDir,
    );

    step("javac (shell sources)");
    const javaFiles = [
      ...listFiles(genDir, (n) => n.endsWith(".java")),
      ...listFiles(srcDir, (n) => n.endsWith(".java")),
    ];
    await run(tc.javac, ["--release", "11", "-classpath", tc.androidJar, "-d", classesDir, ...javaFiles], workDir);

    step("d8 (classes.dex)");
    await run(
      tc.java,
      [
        "-cp", tc.d8Jar,
        "com.android.tools.r8.D8",
        "--release",
        "--min-api", String(MIN_SDK),
        "--lib", tc.androidJar,
        "--output", dexDir,
        ...listFiles(classesDir, (n) => n.endsWith(".class")),
      ],
      workDir,
    );

    step("Packaging APK");
    const entries = extractZip(readFileSync(unsignedApk));
    const apkEntries: ZipEntry[] = entries.map((e) => ({
      path: e.path,
      content: e.content,
      // resources.arsc must stay uncompressed and 4-byte aligned for the
      // platform's resource mmap; dex is stored too (faster startup).
      stored: e.path === "resources.arsc" || e.path.endsWith(".dex") || e.path.endsWith(".so"),
    }));
    apkEntries.push({
      path: "classes.dex",
      content: readFileSync(path.join(dexDir, "classes.dex")),
      stored: true,
    });
    const repacked = path.join(workDir, "repacked.apk");
    writeFileSync(repacked, createZip(apkEntries));

    step("zipalign");
    const aligned = path.join(workDir, "aligned.apk");
    await run(tc.zipalign, ["-p", "-f", "4", repacked, aligned], workDir);

    step("Signing");
    const key = await ensureSigningKey(tc, app);
    const signedApk = path.join(workDir, "app-release.apk");
    await run(
      tc.java,
      [
        "-cp", tc.apksignerJar,
        "com.android.apksigner.ApkSignerTool",
        "sign",
        "--ks", key.keystorePath,
        "--ks-key-alias", key.alias,
        "--ks-pass", `pass:${key.password}`,
        "--key-pass", `pass:${key.password}`,
        "--min-sdk-version", String(MIN_SDK),
        "--out", signedApk,
        aligned,
      ],
      workDir,
    );

    step("apksigner verify");
    const verify = await run(
      tc.java,
      ["-cp", tc.apksignerJar, "com.android.apksigner.ApkSignerTool", "verify", "--print-certs", signedApk],
      workDir,
    );
    const certMatch = /Signer #1 certificate SHA-256 digest: ([0-9a-f:]+)/i.exec(verify.stdout + verify.stderr);
    const certSha256 = (certMatch?.[1] ?? key.certSha256).replace(/:/g, "").toLowerCase();
    if (certSha256) rememberCertFingerprint(app.id, certSha256);

    // ── Post-build checks (plan §6.3) ──
    const checks: Record<string, "pass" | "warn" | "fail"> = {
      signature: "pass",
      launchUrl: "pass",
    };
    try {
      const badging = await run(tc.aapt2, ["dump", "badging", signedApk], workDir);
      const text = badging.stdout;
      checks.manifest =
        text.includes(`package: name='${app.packageName}'`) && text.includes(`versionCode='${build.versionCode}'`)
          ? "pass"
          : "warn";
      checks.launchable = /launchable-activity:/.test(text) ? "pass" : "fail";
    } catch {
      checks.manifest = "warn";
      checks.launchable = "warn";
    }

    // ── Digital Asset Links (acceptance 6): the store's own origin must serve
    // /.well-known/assetlinks.json with this build's package + certificate.
    const fingerprints = certSha256 ? [certSha256] : [];
    mutatePortalsDb((d) => {
      // Drop orphaned statements for this host (e.g. from a renamed package).
      const livePackages = new Set(d.mobileApps.map((m) => m.packageName));
      d.appAssetLinks = d.appAssetLinks.filter(
        (l) => l.host.toLowerCase() !== storefront.host.toLowerCase() || livePackages.has(l.packageName),
      );
      d.appAssetLinks = d.appAssetLinks.filter((l) => l.packageName !== app.packageName);
      d.appAssetLinks.push({
        host: storefront.host,
        packageName: app.packageName,
        sha256Fingerprints: fingerprints,
        updatedAt: Date.now(),
      });
    });
    step(`Verifying assetlinks at ${storefront.origin}/.well-known/assetlinks.json`);
    const linksCheck = await verifyAssetLinks(
      storefront,
      app.packageName,
      certSha256,
      assetLinksJson(app.packageName, fingerprints),
    );
    checks.assetlinks = linksCheck.ok ? (linksCheck.status === "skipped" ? "warn" : "pass") : "fail";
    step(`assetlinks — ${linksCheck.status}: ${linksCheck.message}`);
    if (!linksCheck.ok) {
      throw new Error(`Build blocked — ${linksCheck.message}`);
    }

    // ── Store artifacts ──
    const artifactDir = path.join(ARTIFACTS_ROOT(), app.id, build.id);
    mkdirSync(artifactDir, { recursive: true });

    const apkFile = path.join(artifactDir, "app-release.apk");
    writeFileSync(apkFile, readFileSync(signedApk));

    const studioZip = path.join(artifactDir, `cluvex-${portal.slug}-android.zip`);
    writeFileSync(studioZip, buildAndroidProjectZip(projectInputFor(app, portal.slug)));

    const playKitZip = path.join(artifactDir, "play-store-kit.zip");
    writeFileSync(playKitZip, createZip(buildPlayKit(app, portal, certSha256 ? [certSha256] : [])));

    const reportFile = path.join(artifactDir, "build-report.json");
    const report = {
      buildId: build.id,
      appId: app.id,
      packageName: app.packageName,
      versionName: build.versionName,
      versionCode: build.versionCode,
      templateVersion: TEMPLATE_VERSION,
      sdkVersions: { buildTools: tc.buildToolsVersion, platform: tc.platformVersion },
      inputHash: build.inputHash,
      sha256: sha256File(apkFile),
      sizeBytes: statSync(apkFile).size,
      certSha256: certSha256 ? [certSha256] : [],
      minSdk: MIN_SDK,
      targetSdk: TARGET_SDK,
      checks,
      startedAt: build.startedAt,
      finishedAt: Date.now(),
    };
    writeFileSync(reportFile, JSON.stringify(report, null, 2));

    step(`Done — app-release.apk (${report.sizeBytes} bytes, sha256 ${report.sha256.slice(0, 12)}…)`);

    // ── Records ──
    const artifacts: AppArtifact[] = [
      {
        id: uid("aart"),
        buildId: build.id,
        appId: app.id,
        portalId: input.portalId,
        type: "apk",
        storageKey: path.relative(process.cwd(), apkFile).replace(/\\/g, "/"),
        fileName: `${portal.slug}-${build.versionName}.apk`,
        sizeBytes: report.sizeBytes,
        sha256: report.sha256,
        minSdk: MIN_SDK,
        targetSdk: TARGET_SDK,
        certSha256: report.certSha256,
        createdAt: Date.now(),
        revokedAt: null,
        revokedReason: null,
      },
      {
        id: uid("aart"),
        buildId: build.id,
        appId: app.id,
        portalId: input.portalId,
        type: "studio_zip",
        storageKey: path.relative(process.cwd(), studioZip).replace(/\\/g, "/"),
        fileName: path.basename(studioZip),
        sizeBytes: statSync(studioZip).size,
        sha256: sha256File(studioZip),
        minSdk: MIN_SDK,
        targetSdk: TARGET_SDK,
        certSha256: [],
        createdAt: Date.now(),
        revokedAt: null,
        revokedReason: null,
      },
      {
        id: uid("aart"),
        buildId: build.id,
        appId: app.id,
        portalId: input.portalId,
        type: "play_kit",
        storageKey: path.relative(process.cwd(), playKitZip).replace(/\\/g, "/"),
        fileName: "play-store-kit.zip",
        sizeBytes: statSync(playKitZip).size,
        sha256: sha256File(playKitZip),
        minSdk: MIN_SDK,
        targetSdk: TARGET_SDK,
        certSha256: [],
        createdAt: Date.now(),
        revokedAt: null,
        revokedReason: null,
      },
      {
        id: uid("aart"),
        buildId: build.id,
        appId: app.id,
        portalId: input.portalId,
        type: "build_report",
        storageKey: path.relative(process.cwd(), reportFile).replace(/\\/g, "/"),
        fileName: "build-report.json",
        sizeBytes: statSync(reportFile).size,
        sha256: sha256File(reportFile),
        minSdk: MIN_SDK,
        targetSdk: TARGET_SDK,
        certSha256: [],
        createdAt: Date.now(),
        revokedAt: null,
        revokedReason: null,
      },
    ];

    mutatePortalsDb((d) => {
      const rec = d.appBuilds.find((b) => b.id === build.id);
      if (rec) {
        rec.status = "ready";
        rec.finishedAt = Date.now();
        rec.log = [...log];
        rec.checks = checks;
      }
      const a = d.mobileApps.find((x) => x.id === input.appId);
      if (a) {
        a.status = "ready";
        a.builtInputHash = build.inputHash;
        a.updatedAt = Date.now();
      }
      d.appArtifacts.push(...artifacts);
    });

    // Retention: keep the last 10 builds' artifacts (plan §6.2).
    pruneOldArtifacts(app.id);
    return currentBuild(build.id);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    step(`FAILED — ${message}`);
    mutatePortalsDb((d) => {
      const rec = d.appBuilds.find((b) => b.id === build.id);
      if (rec) {
        rec.status = "failed";
        rec.finishedAt = Date.now();
        rec.log = [...log];
        rec.error = { message };
      }
      const a = d.mobileApps.find((x) => x.id === input.appId);
      if (a) {
        a.status = "failed";
        a.updatedAt = Date.now();
      }
    });
    return currentBuild(build.id);
  }
}

function currentBuild(buildId: string): AppBuild {
  const rec = findAppBuild(getPortalsDb(), buildId);
  if (!rec) throw new Error(`Build ${buildId} vanished`);
  return rec;
}

function pruneOldArtifacts(appId: string): void {
  const db = getPortalsDb();
  const builds = db.appBuilds.filter((b) => b.appId === appId).sort((a, b) => b.createdAt - a.createdAt);
  const keep = new Set(builds.slice(0, 10).map((b) => b.id));
  const doomed = db.appArtifacts.filter((a) => a.appId === appId && !keep.has(a.buildId));
  if (doomed.length === 0) return;
  for (const artifact of doomed) {
    try {
      rmSync(path.join(/*turbopackIgnore: true*/ process.cwd(), artifact.storageKey), { force: true });
    } catch {
      /* best effort */
    }
  }
  mutatePortalsDb((d) => {
    d.appArtifacts = d.appArtifacts.filter((a) => !(a.appId === appId && !keep.has(a.buildId)));
  });
}

/**
 * Public download path (plan §10): serve the freshest APK, rebuilding only
 * when the native inputs changed since the last successful build. Returns the
 * artifact to serve, or null when the build failed and nothing usable exists.
 */
export async function ensureFreshApk(app: MobileApp, portalId: string): Promise<AppArtifact | null> {
  const db = getPortalsDb();
  const apk = latestApkArtifact(db, app.id);
  const build = apk ? findAppBuild(db, apk.buildId) : null;
  if (apk && build && build.inputHash === nativeInputHash(app) && build.status === "ready") return apk;

  const result = await startAppBuild({ appId: app.id, portalId, trigger: "on_demand", actorId: "public" });
  if (result.status !== "ready") return null;
  return latestApkArtifact(getPortalsDb(), app.id);
}

/** Absolute path of an artifact file (validated to live under .data). */
export function artifactFilePath(artifact: AppArtifact): string | null {
  const full = path.resolve(/*turbopackIgnore: true*/ process.cwd(), artifact.storageKey);
  const root = path.resolve(/*turbopackIgnore: true*/ process.cwd(), ".data");
  if (!full.startsWith(root + path.sep)) return null;
  return existsSync(full) ? full : null;
}

export function readArtifact(artifact: AppArtifact): Buffer | null {
  const file = artifactFilePath(artifact);
  return file ? readFileSync(/*turbopackIgnore: true*/ file) : null;
}
