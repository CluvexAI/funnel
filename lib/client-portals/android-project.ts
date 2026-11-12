// Android Studio project generation — the owner downloads a ZIP from Store
// Studio and builds the store's APK inside Android Studio.
//
// The app is deliberately a thin native shell: it loads the live /shop/:slug
// storefront in a WebView, so what ships in the APK is pixel-for-pixel the same
// page as the Live Preview, and product/price/branding edits land immediately
// without anyone re-building an app.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadLogoPng, renderAppIconPng } from "./app-icon";
import type { AppIconConfig } from "./types";
import { APP_BLOCKED_PATH_PREFIXES } from "./storefront";
import { createZip, type ZipEntry } from "./zip";

export interface AndroidProjectInput {
  slug: string;
  businessName: string;
  /** Absolute PUBLIC storefront URL the app launches into — never an owner path. */
  shopUrl: string;
  /** #RRGGBB accent — drives the app icon background and the load bar. */
  primary?: string | null;
  /**
   * Resolved store canvas CSS (the same value the Live Preview and the public
   * shop paint) — a gradient, or a plain colour for owner-picked backgrounds.
   * The shell only needs a representative solid colour out of it.
   */
  backgroundCss?: string | null;
  /** Whether the canvas reads as light — flips the status/nav bar icon colour. */
  backgroundMode?: "dark" | "light" | null;
  /** The store's launcher mark (generated monogram or uploaded logo). */
  icon: AppIconConfig;
}

/** Gradle/AGP/Kotlin pinned together — a known-good, mutually compatible set. */
const GRADLE_VERSION = "8.9";
const AGP_VERSION = "8.7.3";
const KOTLIN_VERSION = "2.0.21";
const COMPILE_SDK = 35;
const TARGET_SDK = 35;
const MIN_SDK = 26;

const WRAPPER_ASSET_DIR = join(process.cwd(), "assets", "android");

/** Java keywords a slug could collide with — `namespace` must stay a valid package. */
const JAVA_KEYWORDS = new Set([
  "abstract", "assert", "boolean", "break", "byte", "case", "catch", "char", "class", "const",
  "continue", "default", "do", "double", "else", "enum", "extends", "final", "finally", "float",
  "for", "goto", "if", "implements", "import", "instanceof", "int", "interface", "long", "native",
  "new", "package", "private", "protected", "public", "return", "short", "static", "strictfp",
  "super", "switch", "synchronized", "this", "throw", "throws", "transient", "try", "void",
  "volatile", "while", "true", "false", "null", "var", "record", "yield",
]);

/**
 * Turn a portal slug into a legal Java package segment: lowercase, no hyphens,
 * never starting with a digit, never a reserved word.
 */
export function androidPackageSegment(slug: string): string {
  let segment = slug
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/^[^a-z]+/, "")
    .replace(/_+$/, "");
  if (!segment) segment = "store";
  if (JAVA_KEYWORDS.has(segment)) segment = `${segment}_store`;
  return segment;
}

export function androidPackage(slug: string): string {
  return `com.adoll.shop.${androidPackageSegment(slug)}`;
}

/**
 * Every owner/admin path the app hard-blocks (rendered into both Android
 * shells): navigating to one redirects to the storefront home. Kept in
 * lib/client-portals/storefront.ts so the build checks and tests share it.
 */
export function blockedPathsJavaArray(): string {
  return APP_BLOCKED_PATH_PREFIXES.map((p) => `"${p.replace(/"/g, "")}"`).join(", ");
}

/** Accept #RGB / #RRGGBB (any case) and fall back when the value isn't a colour. */
function hexColor(value: string | null | undefined, fallback: string): string {
  const v = (value ?? "").trim();
  const six = /^#([0-9a-fA-F]{6})$/.exec(v);
  if (six) return `#${six[1]}`.toUpperCase();
  const three = /^#([0-9a-fA-F]{3})$/.exec(v);
  if (three) {
    const [r, g, b] = three[1].split("");
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return fallback;
}

/**
 * Pull one representative solid colour out of a canvas CSS value. For a plain
 * colour that's the colour itself; for a gradient it's the first stop, which is
 * what the eye reads while the store's first paint loads.
 */
function solidFromCss(css: string | null | undefined, fallback: string): string {
  const found = /#([0-9a-fA-F]{6})\b/.exec(css ?? "");
  return found ? `#${found[1]}`.toUpperCase() : fallback;
}

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function kotlinString(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function safeHost(shopUrl: string): string {
  try {
    return new URL(shopUrl).host;
  } catch {
    return "";
  }
}

export interface IconResourceEntry {
  path: string;
  content: Buffer;
}

/**
 * Launcher icon PNGs — the store's generated mark (monogram or uploaded logo)
 * in every size and adaptive layer: foreground, background and monochrome.
 * There is never a lock, padlock or placeholder glyph here (plan PROBLEM 2).
 */
export function androidIconResources(icon: AppIconConfig, prefix = "app/src/main/res"): IconResourceEntry[] {
  const logo = loadLogoPng(icon.logoUrl);
  const densities: Array<[string, number]> = [
    ["mdpi", 1],
    ["hdpi", 1.5],
    ["xhdpi", 2],
    ["xxhdpi", 3],
    ["xxxhdpi", 4],
  ];
  const out: IconResourceEntry[] = [];
  for (const [density, scale] of densities) {
    const legacy = Math.round(48 * scale);
    const layer = Math.round(108 * scale);
    const base = `${prefix}/mipmap-${density}`;
    out.push(
      { path: `${base}/ic_launcher.png`, content: renderAppIconPng(icon, { size: legacy, layer: "composite", mask: "squircle", logo }) },
      { path: `${base}/ic_launcher_round.png`, content: renderAppIconPng(icon, { size: legacy, layer: "composite", mask: "circle", logo }) },
      { path: `${base}/ic_launcher_background.png`, content: renderAppIconPng(icon, { size: layer, layer: "background", logo: null }) },
      { path: `${base}/ic_launcher_foreground.png`, content: renderAppIconPng(icon, { size: layer, layer: "foreground", logo }) },
      { path: `${base}/ic_launcher_monochrome.png`, content: renderAppIconPng(icon, { size: layer, layer: "monochrome", logo: null }) },
    );
  }
  return out;
}

/**
 * Every file in the project, already rooted at a single enclosing folder so
 * unzipping never litters whatever directory the owner drops it in.
 */
export function androidProjectFiles(
  input: AndroidProjectInput,
  assetsDir: string = WRAPPER_ASSET_DIR,
): ZipEntry[] {
  const pkg = androidPackage(input.slug);
  const pkgPath = pkg.replace(/\./g, "/");
  const accent = hexColor(input.primary, "#EC4899");
  const canvas = solidFromCss(input.backgroundCss, "#0A0A0F");
  const lightBars = (input.backgroundMode ?? "dark") === "light" ? "true" : "false";
  const host = safeHost(input.shopUrl);
  const appName = input.businessName.trim() || "My Store";
  const root = `cluvex-${input.slug}-android`;

  const files: Array<{ path: string; content: string; executable?: boolean }> = [
    // ── Gradle scaffold ───────────────────────────────────────────────────
    {
      path: `${root}/settings.gradle.kts`,
      content: `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "CluvexStore"
include(":app")
`,
    },
    {
      path: `${root}/build.gradle.kts`,
      content: `// Top-level build file. Plugin versions are pinned here so the app module
// can stay declarative.
plugins {
    id("com.android.application") version "${AGP_VERSION}" apply false
    id("org.jetbrains.kotlin.android") version "${KOTLIN_VERSION}" apply false
}
`,
    },
    {
      path: `${root}/gradle.properties`,
      content: `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
org.gradle.parallel=true
android.useAndroidX=true
android.nonTransitiveRClass=true
`,
    },
    {
      path: `${root}/gradle/wrapper/gradle-wrapper.properties`,
      content: `distributionBase=GRADLE_USER_HOME
distributionPath=wrapper/dists
distributionUrl=https\\://services.gradle.org/distributions/gradle-${GRADLE_VERSION}-bin.zip
networkTimeout=10000
validateDistributionUrl=true
zipStoreBase=GRADLE_USER_HOME
zipStorePath=wrapper/dists
`,
    },
    {
      path: `${root}/.gitignore`,
      content: `*.iml
.gradle/
local.properties
.idea/
.build/
build/
captures/
.externalNativeBuild
.cxx
`,
    },

    // ── App module ────────────────────────────────────────────────────────
    {
      path: `${root}/app/build.gradle.kts`,
      content: `import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "${pkg}"
    compileSdk = ${COMPILE_SDK}

    defaultConfig {
        applicationId = "${pkg}"
        minSdk = ${MIN_SDK}
        targetSdk = ${TARGET_SDK}
        versionCode = 1
        versionName = "1.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
    }
}

dependencies {
}
`,
    },
    {
      path: `${root}/app/proguard-rules.pro`,
      content: `# Nothing to keep — the app is a WebView shell with no reflection.
`,
    },
    {
      path: `${root}/app/src/main/AndroidManifest.xml`,
      content: `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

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
    },
    {
      path: `${root}/app/src/main/java/${pkgPath}/MainActivity.kt`,
      content: `package ${pkg}

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.graphics.Bitmap
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.KeyEvent
import android.view.View
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.ProgressBar
import android.widget.TextView

/**
 * Native shell around the live storefront. Everything the customer sees —
 * products, prices, cart, checkout, branding — comes straight from the web app,
 * so this APK never goes stale.
 *
 * The app is strictly customer-facing: owner/admin areas are hard-blocked and
 * redirect to the storefront home, and any link off the store's origin opens in
 * the system browser. The WebView keeps its own cookie jar — a signed-in owner
 * session in the browser never changes what the app shows.
 */
class MainActivity : Activity() {

    private lateinit var webView: WebView
    private lateinit var progress: ProgressBar
    private lateinit var offline: View
    private lateinit var offlineDetail: TextView
    private val retryHandler = Handler(Looper.getMainLooper())
    private var pageLoading = false

    private val autoRetry = object : Runnable {
        override fun run() {
            if (offline.visibility == View.VISIBLE && !pageLoading) {
                webView.loadUrl(START_URL)
            }
            retryHandler.postDelayed(this, AUTO_RETRY_MS)
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        webView = findViewById(R.id.webView)
        progress = findViewById(R.id.progress)
        offline = findViewById(R.id.offline)
        offlineDetail = findViewById(R.id.offlineDetail)

        findViewById<Button>(R.id.offlineRetry).setOnClickListener {
            hideOffline()
            webView.loadUrl(START_URL)
        }

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            loadWithOverviewMode = true
            useWideViewPort = true
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            allowFileAccess = false
            cacheMode = WebSettings.LOAD_DEFAULT
        }
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true)

        webView.webViewClient = object : WebViewClient() {

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val scheme = request.url.scheme?.lowercase() ?: return false

                // tel:, mailto:, whatsapp:// and UPI links belong to their own apps.
                if (scheme != "http" && scheme != "https") {
                    runCatching { startActivity(Intent(Intent.ACTION_VIEW, request.url)) }
                    return true
                }

                // Anywhere off the store opens in the system browser instead of
                // trapping the customer inside the app.
                if (STORE_HOST.isNotEmpty() && !request.url.host.equals(STORE_HOST, true)) {
                    runCatching { startActivity(Intent(Intent.ACTION_VIEW, request.url)) }
                    return true
                }

                // Owner/admin areas are never shown in the app — go back to the shop.
                if (isBlockedPath(request.url.encodedPath ?: "/")) {
                    webView.loadUrl(START_URL)
                    return true
                }
                return false
            }

            override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                super.onPageStarted(view, url, favicon)
                pageLoading = true
                progress.visibility = View.VISIBLE
                // A new page load supersedes any prior error — clear the overlay.
                hideOffline()
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                pageLoading = false
                progress.visibility = View.GONE
            }

            override fun onReceivedError(view: WebView?, request: WebResourceRequest?, error: WebResourceError?) {
                super.onReceivedError(view, request, error)
                if (request == null || !request.isForMainFrame) return
                // Aborted loads (retry taps, redirects, blocked-path navigations)
                // must never trigger the offline screen.
                val desc = error?.description?.toString() ?: ""
                if (desc.contains("ERR_ABORTED")) return
                val code = error?.errorCode ?: -1
                val detail = when (code) {
                    ERROR_FAILED_SSL_HANDSHAKE -> "SSL/TLS error — $desc"
                    ERROR_HOST_LOOKUP -> "DNS lookup failed — $desc"
                    ERROR_CONNECT -> "Connection refused — $desc"
                    ERROR_TIMEOUT -> "Connection timed out — $desc"
                    ERROR_IO -> "Network I/O error — $desc"
                    else -> "Network error ($code) — $desc"
                }
                showOffline(detail)
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                if (newProgress >= 100) progress.visibility = View.GONE
            }
        }

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState)
        } else {
            webView.loadUrl(START_URL)
        }
    }

    /** Show the offline fallback with an optional error detail. */
    private fun showOffline(detail: String?) {
        webView.visibility = View.GONE
        offline.visibility = View.VISIBLE
        offlineDetail.text = detail ?: ""
        offlineDetail.visibility = if (!detail.isNullOrEmpty()) View.VISIBLE else View.GONE
    }

    /** Hide the offline overlay and reveal the WebView. */
    private fun hideOffline() {
        offline.visibility = View.GONE
        webView.visibility = View.VISIBLE
    }

    /** Hard-block the owner/admin areas inside the app (redirect home). */
    private fun isBlockedPath(path: String): Boolean {
        val p = "/" + path.trimStart('/').lowercase()
        return BLOCKED_PATHS.any { p == it.removeSuffix("/") || p.startsWith(it) }
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (keyCode == KeyEvent.KEYCODE_BACK && webView.canGoBack()) {
            webView.goBack()
            return true
        }
        return super.onKeyDown(keyCode, event)
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    override fun onPause() {
        webView.onPause()
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
    }

    override fun onDestroy() {
        retryHandler.removeCallbacksAndMessages(null)
        webView.destroy()
        super.onDestroy()
    }

    companion object {
        /** The public storefront — the same page customers see in the browser. */
        private const val START_URL = "${kotlinString(input.shopUrl)}"

        /** Links on this host stay inside the app; everything else hands off. */
        private const val STORE_HOST = "${kotlinString(host)}"

        /** How often the offline overlay retries in the background. */
        private const val AUTO_RETRY_MS = 4000L

        /** Owner/admin paths that must never appear in the customer app. */
        private val BLOCKED_PATHS = arrayOf(${blockedPathsJavaArray()})
    }
}
`,
    },
    {
      path: `${root}/app/src/main/res/layout/activity_main.xml`,
      content: `<?xml version="1.0" encoding="utf-8"?>
<FrameLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:background="@color/store_background">

    <WebView
        android:id="@+id/webView"
        android:layout_width="match_parent"
        android:layout_height="match_parent" />

    <ProgressBar
        android:id="@+id/progress"
        style="?android:attr/progressBarStyleHorizontal"
        android:layout_width="match_parent"
        android:layout_height="3dp"
        android:layout_gravity="top"
        android:indeterminate="false"
        android:max="100"
        android:progressDrawable="@drawable/progress_drawable" />

    <!-- Offline fallback — the app keeps its identity without a connection. -->
    <LinearLayout
        android:id="@+id/offline"
        android:layout_width="match_parent"
        android:layout_height="match_parent"
        android:orientation="vertical"
        android:gravity="center"
        android:padding="32dp"
        android:visibility="gone">

        <ImageView
            android:layout_width="96dp"
            android:layout_height="96dp"
            android:contentDescription="@string/app_name"
            android:src="@mipmap/ic_launcher_foreground" />

        <TextView
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:layout_marginTop="20dp"
            android:text="@string/app_name"
            android:textColor="#FFFFFF"
            android:textSize="20sp"
            android:textStyle="bold" />

        <TextView
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:layout_marginTop="8dp"
            android:gravity="center"
            android:text="You're offline. Check your connection and try again."
            android:textColor="#CBD5E1"
            android:textSize="14sp" />

        <TextView
            android:id="@+id/offlineDetail"
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:layout_marginTop="6dp"
            android:gravity="center"
            android:textColor="#94A3B8"
            android:textSize="11sp"
            android:visibility="gone" />

        <Button
            android:id="@+id/offlineRetry"
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:layout_marginTop="20dp"
            android:backgroundTint="@color/store_primary"
            android:text="Try again"
            android:textColor="#FFFFFF" />
    </LinearLayout>
</FrameLayout>
`,
    },

    // ── Resources ─────────────────────────────────────────────────────────
    {
      path: `${root}/app/src/main/res/values/strings.xml`,
      content: `<resources>
    <string name="app_name">${xmlEscape(appName)}</string>
</resources>
`,
    },
    {
      path: `${root}/app/src/main/res/values/colors.xml`,
      content: `<resources>
    <!-- Brand accent: load bar + launcher icon. -->
    <color name="store_primary">${accent}</color>
    <!-- Store canvas: window/splash colour and system bar colour. -->
    <color name="store_background">${canvas}</color>
    <color name="ic_launcher_background">${accent}</color>
</resources>
`,
    },
    {
      path: `${root}/app/src/main/res/values/themes.xml`,
      content: `<resources>
    <style name="Theme.CluvexStore" parent="android:Theme.Material.Light.NoActionBar">
        <!-- Native splash: the store logo on the theme colour while the shop loads. -->
        <item name="android:windowBackground">@drawable/splash_screen</item>
        <item name="android:statusBarColor">@color/store_background</item>
        <item name="android:navigationBarColor">@color/store_background</item>
        <!-- Keeps the status/nav icons legible on a light canvas. -->
        <item name="android:windowLightStatusBar">${lightBars}</item>
        <item name="android:windowLightNavigationBar">${lightBars}</item>
    </style>
</resources>
`,
    },
    {
      path: `${root}/app/src/main/res/drawable/splash_screen.xml`,
      content: `<?xml version="1.0" encoding="utf-8"?>
<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
    <item android:drawable="@color/store_background" />
    <item
        android:width="120dp"
        android:height="120dp"
        android:gravity="center">
        <bitmap
            android:src="@mipmap/ic_launcher_foreground"
            android:gravity="fill" />
    </item>
</layer-list>
`,
    },
    {
      path: `${root}/app/src/main/res/drawable/progress_drawable.xml`,
      content: `<?xml version="1.0" encoding="utf-8"?>
<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
    <item android:id="@android:id/background">
        <shape android:shape="rectangle">
            <solid android:color="@color/store_background" />
        </shape>
    </item>
    <item android:id="@android:id/progress">
        <shape android:shape="rectangle">
            <solid android:color="@color/store_primary" />
        </shape>
    </item>
</layer-list>
`,
    },
    {
      path: `${root}/app/src/main/res/xml/network_security_config.xml`,
      content: `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <base-config cleartextTrafficPermitted="false">
        <trust-anchors>
            <certificates src="system" />
        </trust-anchors>
    </base-config>
    <!-- Development only: allow cleartext to loopback addresses. -->
    <domain-config cleartextTrafficPermitted="true">
        <domain includeSubdomains="false">localhost</domain>
        <domain includeSubdomains="false">127.0.0.1</domain>
        <domain includeSubdomains="false">10.0.2.2</domain>
    </domain-config>
</network-security-config>
`,
    },
    {
      path: `${root}/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml`,
      content: `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@mipmap/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
    <monochrome android:drawable="@mipmap/ic_launcher_monochrome" />
</adaptive-icon>
`,
    },
    {
      path: `${root}/app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml`,
      content: `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@mipmap/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
    <monochrome android:drawable="@mipmap/ic_launcher_monochrome" />
</adaptive-icon>
`,
    },

    // ── Docs ──────────────────────────────────────────────────────────────
    {
      path: `${root}/README.md`,
      content: `# ${appName} — Android app

This is a ready-to-open **Android Studio** project for your store.

The app is a thin native shell around your live storefront:

    ${input.shopUrl}

Because the store is loaded from the web, every product, price and branding
change you make in Store Studio shows up in the installed app immediately —
you never have to rebuild the APK for content edits.

## Requirements

- Android Studio (Ladybug or newer) — it brings its own JDK
- Internet access on first sync (Gradle downloads the pinned Gradle ${GRADLE_VERSION}
  distribution and the Android SDK platform ${COMPILE_SDK})

## Build the APK

1. Unzip this archive.
2. In Android Studio choose **File > Open...** and select the
   **cluvex-${input.slug}-android** folder (the one holding settings.gradle.kts).
3. Let Gradle sync finish — the first sync takes a few minutes.
4. Choose **Build > Build Bundle(s) / APK(s) > Build APK(s)**.
5. Your APK lands at:

       app/build/outputs/apk/debug/app-debug.apk

Copy it to a phone and install it (allow "Install unknown apps" for whatever
file manager you use), or test straight from Android Studio with **Run > Run 'app'**.

## Release build / Google Play upload

1. **Build > Generate Signed Bundle / APK > Android App Bundle**
2. **Create new...** to make a keystore. Keep the keystore and both passwords
   safe — they cannot be recovered and Google Play requires the same signature
   for every future update.
3. Choose **release** and finish the wizard to get app-release.aab.
4. Upload the .aab in the Google Play Console.

Google Play requires a 512x512 store icon and screenshots — create those in the
Play Console listing. The in-app launcher icon is generated from your brand
colour automatically.

## Notes

- Package id: **${pkg}** — keep it stable; changing it makes Play treat the app
  as a completely different product.
- Re-download this project if you ever move the store to a different domain,
  since the shell points at the URL above.
`,
    },
  ];

  // The wrapper scripts and the binary jar are vendored — unlike everything
  // above, they can't be produced from a template.
  const vendored: Array<{ path: string; file: string; executable?: boolean }> = [
    { path: `${root}/gradlew`, file: "gradlew", executable: true },
    { path: `${root}/gradlew.bat`, file: "gradlew.bat" },
    { path: `${root}/gradle/wrapper/gradle-wrapper.jar`, file: "gradle-wrapper.jar" },
  ];

  const entries: ZipEntry[] = files.map((f) => ({ path: f.path, content: f.content }));

  // Generated launcher icons (monogram/logo PNGs — see androidIconResources).
  for (const icon of androidIconResources(input.icon)) {
    entries.push({ path: `${root}/${icon.path}`, content: icon.content });
  }

  for (const asset of vendored) {
    entries.push({
      path: asset.path,
      content: readFileSync(/*turbopackIgnore: true*/ join(assetsDir, asset.file)),
      executable: asset.executable,
    });
  }

  // Deterministic order keeps downloads and tests stable.
  return entries.sort((a, b) => a.path.localeCompare(b.path));
}

/** The complete .zip the owner downloads. */
export function buildAndroidProjectZip(
  input: AndroidProjectInput,
  assetsDir: string = WRAPPER_ASSET_DIR,
): Buffer {
  return createZip(androidProjectFiles(input, assetsDir));
}
