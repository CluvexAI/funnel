# Implementation Plan — Store Studio ▸ Mobile App: "Install App" → Android APK / AAB / Android Studio Project

**Product:** Adoll — Reselling Platform (Business Suite)
**Module:** Apps → **Client Portals** → Owner Dashboard (private) → **Store Studio** → **Mobile App** (and the customer-facing **Install App** button)
**Version:** 1.0
**Last updated:** November 2, 2026
**Related docs:** `adoll-client-portals-implementation-plan.md` (§11.2 PWA business app, §14 custom domains), `adoll-store-studio-appearance-implementation-plan.md` (theme tokens, app icon/colours), `adoll-implementation-plan-v2.2.md` (credits, entitlements)

---

## 1. Purpose and outcome

Each client store (for example **Kaltivater Groups**) already installs as a web app (PWA) from the **Install App** button on the shop. This plan lets the owner (or the agency) also get a **real Android app package** for that store:

1. In **Store Studio ▸ Mobile App** the owner sets the app name, icon, colours and features, then presses **Build Android app**.
2. The platform builds and signs the app and returns:
   - **APK** — installs directly on Android phones (testing, pilot customers, in-store QR installs).
   - **AAB (Android App Bundle)** — the file **Google Play requires** for publishing.
   - **Android Studio project (ZIP)** — a complete Gradle project that opens in **Android Studio** for customisation, local builds and signing.
   - **Play Store kit** — icons, feature graphic, screenshots, descriptions and a privacy-policy page, ready to paste into Play Console.
3. The shop's **Install App** button becomes smart: Google Play link, direct APK download, PWA install or iOS instructions depending on the visitor's device and what the owner has published.

**Important clarification:** Android Studio *builds and signs* apps; **publishing happens in Google Play Console** by uploading the AAB. "Ready to post" in this plan means: signed, policy-checked, correct target SDK, with all listing assets prepared.

---

## 2. Evidence from the screenshot

| Observation | Implication |
|---|---|
| Header: **← Back**, **Store Studio · Kaltivater Groups**, **Open Live Shop ↗**, **Save & Publish** | Mobile App work sits inside Studio with the same save/publish model; app builds reference the **published** store config. |
| Left accordion: Storefront, **Products** (expanded: Add Product, Generate with AI, "3 items in menu across 3 categories": Digital Audit ₹10000 Services, Campaign Setup ₹25000 Services, gmb ₹249 Main Course), Sell / Inquiry, Appearance, Marketing, Google Reviews, Checkout, SEO, Domain, **Mobile App** | A **Mobile App** section already exists in the menu — this plan defines its contents. Catalogue includes **services** (not only food), which matters for Play payment policy (§9). |
| Phone preview with "Reviews — Reviews on Google", **Write a review**, pink **Install App** button, footer "© 2026 Kaltivater Groups", sticky **View cart (0 items)** | Customer-facing Install App button exists (currently PWA install); it needs device-aware behaviour and APK/Play options. |
| Studio theme: dark panels, blue primary "Add Product"/"Save & Publish", pink→violet "Generate with AI" | UI follows existing console styling. |

---

## 3. Approach decision: how the Android app is built

| Option | How it works | Pros | Cons |
|---|---|---|---|
| **A. TWA (Trusted Web Activity)** | Thin Android shell that opens the shop PWA full-screen in Chrome, verified via Digital Asset Links | Smallest effort and size; shop theme/content changes appear **instantly without rebuilds**; push via Web Push; easy white-label | Needs Chrome on device; domain must serve `/.well-known/assetlinks.json`; Play may question "website wrapper" apps unless the PWA is rich |
| **B. Capacitor/hybrid shell** | Native shell with WebView + plugins (push, share, camera, deep links, local cache) | More native features, offline shell, works without Chrome, store-friendly "app-like" value | More maintenance; WebView updates; larger APK; remote URL vs bundled assets trade-offs |
| **C. Fully native (Kotlin/Flutter/React Native)** | Separate UI per platform driven by APIs | Best UX | Highest cost; duplicate UI logic; slow theme updates |

**Recommendation:** **Phase 1 = TWA-based white-label app template** (fastest, always in sync with the shop), **built from a single parameterised Android project** (our own template, not user-supplied code). **Phase 2 = optional Capacitor "Enhanced app" mode** for native features (push via FCM, offline order history, share/call/WhatsApp intents) if Play review or customer needs require it. Decide in the **M0 spike** (§17).

**Hosting requirement for TWA:** use a **per-portal origin** — a sub-domain such as `{slug}.shops.nextcom.in` or the client's **custom domain** — so each app has its own `assetlinks.json`. A shared `nextcom.in/shop/{slug}` path would let every tenant's app be "verified" for every other tenant's path; avoid that.

---

## 4. Customer-facing "Install App" behaviour

| Visitor context | Button shows | Action |
|---|---|---|
| Android + **Play listing URL** set | **Get it on Google Play** | Opens Play Store listing (with `referrer=utm…`) |
| Android + APK published, no Play listing | **Download Android app (APK)** | Opens install page: version, size, checksum, step-by-step "Install unknown apps" help; downloads signed APK |
| Android, neither published | **Install App** | PWA install prompt (`beforeinstallprompt`) |
| iOS Safari | **Install App** | Visual guide: Share → Add to Home Screen (no APK on iOS) |
| Desktop | **Install App** | QR code to open on phone + PWA install where supported |
| Already running as app | Button hidden | — |
- Owner can set the button label/position (footer, sticky bar, popup after 2nd visit) and see the exact preview in Studio.
- Analytics events: `install_button_view`, `install_click`, `apk_download`, `play_click`, `pwa_prompt_accepted`, `app_launch_first` (via TWA/PWA `display-mode`).

---

## 5. Store Studio ▸ Mobile App section (owner UI)

### 5.1 Layout
```
Mobile App                                  Status: ● Ready  v1.0.3 (code 4)    [Build Android app]
┌ Identity ─ App name [Kaltivater Groups]  Short name [Kaltivater]  Package [com.adoll.shop.kaltivater] 🔒 after first publish
│            Icon [Upload 1024×1024]  adaptive-icon preview (circle/squircle/square)  Splash colour/logo
├ Look & feel ─ Theme colour / status bar (linked to Appearance) · Orientation · Display (standalone/fullscreen)
├ Features ─ Push notifications ☑  Share ☑  Call/WhatsApp buttons ☑  Offline menu ☑  App shortcuts (Menu, Cart, Orders) ☑
├ Distribution ─ ○ Google Play  ○ Direct APK  ○ Both      Play listing URL […]    Install page/QR
├ Builds & Downloads ─ [APK ⬇] [AAB ⬇] [Android Studio project ⬇] [Play Store kit ⬇]   checksum · size · SDK · signature
├ Play Store checklist ─ ✔ privacy policy URL · ⚠ data safety answers · ⚠ content rating · ⚠ screenshots · ⚠ developer account
└ Release history ─ v1.0.3 · today · APK/AAB · built by Priya · [Rebuild] [Rollback download]
```
### 5.2 Fields and rules
| Field | Rules |
|---|---|
| App name | ≤ 30 chars (Play title limit), no trademark/"Google/Play" terms, profanity check, uniqueness warning |
| Short name | ≤ 12 chars (launcher label) |
| **Package name (applicationId)** | `com.adoll.shop.{slug}` default; editable until the first Play upload, then **locked**; valid Java-style id; collision check across platform |
| Icon | PNG 1024×1024 min 512; adaptive icon builder: foreground (safe zone 66 %) + background colour/image; monochrome (themed icon) optional; auto-generated from logo + theme if missing; preview on circle/squircle masks |
| Splash | Background colour + logo; Android 12+ splash API config |
| Colours | Theme/status-bar/nav-bar colours default from Appearance tokens; contrast check |
| Features | Toggles that add permissions/manifest entries (e.g. `POST_NOTIFICATIONS`, `CALL_PHONE` only if "dial intent" is used — prefer intents without permission) |
| Start URL | Shop home (default), per-portal origin; custom domain when verified |
| Version | `versionName` semantic (1.0.0), `versionCode` auto-increment; changelog text |
- **"Rebuild needed" banner** appears when native-affecting fields change (name, icon, package, features, colours baked into the app, origin/domain). Content, products, theme tokens served from the web **do not** require rebuild in TWA mode — the UI says so.
- **Gating:** requires **published** store, a verified origin (§8), plan/credits entitlement, accepted terms (publisher responsibilities §9).

---

## 6. Build pipeline

### 6.1 Flow
```
Owner clicks Build → validate inputs → (credits/entitlement check) → enqueue job
  → Build worker (isolated container): fetch template project @pinned version → render config
    (package, name, icons, colours, start URL, features, versionCode) → generate icons/splash/adaptive layers
    → write assetlinks fingerprint plan → ./gradlew assembleRelease bundleRelease
    → sign (APK with release key; AAB with upload key) → verify → store artifacts + checksums
  → post-build checks → publish downloads → notify owner (in-app/email/WhatsApp)
```
### 6.2 Build infrastructure
- **Queue** (BullMQ/SQS) with priorities, per-portal concurrency 1, global concurrency based on worker pool; **timeouts** (e.g. 15 min), retries on infrastructure failure only.
- **Worker image:** pinned JDK, Android SDK platform **API 36**, build-tools, Gradle wrapper with cached dependencies (offline mirror), no network except allow-listed repositories; ephemeral filesystem; resource limits (CPU/RAM/disk); non-root; **no user-supplied code** — only templated values and re-encoded images.
- **Template project** ("Shop App Template"): Kotlin, AndroidX, Android Browser Helper (TWA) with launcher activity, splash, adaptive icon, shortcuts, notification channel(s), `network_security_config`, ProGuard/R8 rules, `compileSdk/targetSdk` per current Play requirement (**API 36 from 31 Aug 2026 — verify**), **16 KB page-size alignment** support (required for apps targeting API 35+ with native libs), minSdk 24 (configurable), splits by ABI where native libs exist.
- **Reproducibility:** build manifest records template version, SDK versions, input hash; same inputs → same output (aside from signature timestamps).
- **Artifacts:** `app-release.apk`, `app-release.aab`, `android-studio-project.zip`, `play-store-kit.zip`, `build-report.json`; stored in object storage with SHA-256, size, `minSdk/targetSdk`, signing cert fingerprints; **signed, expiring download URLs**; retention of last 10 builds (versions needed for rollbacks).
- **Cost control:** credits or plan limits per build (config table), rate limit (e.g. 5 builds/day/portal), caching of dependencies to keep builds < 4 minutes.

### 6.3 Post-build verification (automated, shown to owner)
| Check | Tool/method |
|---|---|
| Manifest sanity (package, version, permissions, SDK levels) | `aapt2 dump badging` / bundletool |
| Signature validity (v2/v3 for APK; upload cert for AAB) | `apksigner verify`, `jarsigner` |
| Install + launch on emulator(s) (Android 8, 11, 14, 16) | Headless emulator smoke test; screenshot capture |
| **TWA verification:** `/.well-known/assetlinks.json` served over HTTPS with the build's SHA-256 fingerprint; no redirects | Fetch + Digital Asset Links API check |
| Shop quality: Lighthouse PWA/performance (LCP, installable, offline fallback) | Lighthouse CI against the shop origin |
| Size/ABI/16 KB alignment checks | bundletool, zipalign check |
| Malware/obfuscation scan of artifacts | Internal scanner |
| Play policy pre-check (permissions, target SDK, icon/name policy, privacy URL reachable) | Rules engine (§9) |
A failed check blocks release downloads for **Play distribution** (AAB) and shows exact fixes; APK may remain downloadable for internal testing with a warning.

---

## 7. Signing and key management

| Item | Design |
|---|---|
| **Per-app keys** | Generate a unique **upload keystore** per app (RSA 4096 or ECDSA per Play guidance), random strong passwords; stored encrypted (AES-256-GCM, KMS-managed master key); never in logs or the Android Studio ZIP by default. |
| **Play App Signing** | Recommended: owner enrols in Play App Signing; Google holds the app-signing key; our key is the **upload key**; reset flow documented for lost upload keys. |
| **APK for direct install** | Signed with the **same key lineage** used for Play where possible; if Play App Signing is on, APK signature differs from Play-delivered app — updates between sources won't work (warn users; recommend one channel). Option: sign APK with a distinct "direct" key and clearly label. |
| **Custody modes** | **Agency/platform-managed** (we retain upload key; owner downloads artifacts) or **Owner-managed** (owner downloads keystore + credentials once; platform deletes its copy after confirmation; future builds use owner-supplied key via encrypted upload). Default: platform-managed with downloadable keystore on request (audited). |
| **Rotation & recovery** | Key fingerprint history; `assetlinks.json` supports multiple fingerprints (old + new + Play signing cert); procedure for Play upload-key reset. |
| **Access control** | `store.app.build`, `store.app.download`, `store.app.keys` (separate, elevated; re-auth + audit entry for key export). |
| **Android Studio ZIP** | Contains project, README, `keystore.properties.example`, and **no secrets**; owner can add their own keystore or request ours. |

---

## 8. Domains, Digital Asset Links and deep links

- **Origin:** each portal gets `{slug}.shops.nextcom.in` (wildcard TLS) for TWA; custom domain (later phase) replaces it; changing origin requires **rebuilding** the app (start URL changes) and keeping the old origin redirecting during transition.
- **`/.well-known/assetlinks.json`** served per origin listing `package_name` and **SHA-256 cert fingerprints** (upload cert for direct APK, Play App Signing cert after the first Play release, both listed). The platform automatically updates it when keys change; validation endpoint shown in Studio.
- **App Links / deep links:** product, cart and order-tracking URLs open inside the app; WhatsApp "order" links and QR codes route to the app when installed.
- **Share target / shortcuts:** manifest shortcuts (Menu, Cart, Orders, Call) and Web Share Target for sharing products into the shop (optional).
- **Fallback:** if verification fails, Chrome shows a URL bar — the Studio shows a red "Verification failed" status with fix steps.

---

## 9. Google Play compliance and publishing support

**Current Play requirements to design for (verify against Google's official pages at build time — these change yearly):**
- New apps must be published as **Android App Bundles (AAB)**, not APKs.
- New apps and updates must target **Android 16 (API 36)** from **31 Aug 2026**; apps with native code need **16 KB page-size** support when targeting API 35+.
- **Play App Signing** is used for new apps.
- **Developer account:** one-time registration fee; identity verification; **organisation accounts need a D-U-N-S number**; **personal accounts created after 13 Nov 2023 must run a closed test with ≥ 12 testers for 14 continuous days** before production access (organisation accounts and older personal accounts are exempt) — surfaced in the checklist so owners plan ahead.
- Store listing requires: privacy policy URL, **Data safety** form, **content rating**, target audience, app-access info, screenshots, 512×512 icon, 1024×500 feature graphic.

**Policy risks and how the product handles them**
| Risk | Mitigation |
|---|---|
| **"Minimum functionality / repetitive content / webview spam"** — near-identical website-wrapper apps | Enhanced features (push, offline menu, share, shortcuts, order tracking); unique branding/content per business; limit mass publishing from one developer account; guidance text |
| **Payments policy** — in-app sales of **digital goods/services consumed in the app** must use Google Play Billing; physical goods and real-world services are exempt | Product-type flag in catalogue (physical / real-world service / digital); Studio warns when digital products exist in an app channel; default to link-out or hide purchase for digital items in the app; legal review item |
| **Impersonation / trademark** (names, icons) | Name/icon checks, owner attestation that they own the brand, reporting channel |
| **Developer account ownership** | Recommend the **business owner's own Play account** (agency added as admin) rather than the agency's account — avoids cross-client account linkage and bans |
| **Permissions** | Minimal manifest; explain each permission; notification permission requested in context (Android 13+) |
| **Data safety / privacy** | Auto-generated **privacy policy page** (hosted on the shop origin) and a **Data safety answer helper** based on enabled features (analytics, push, forms) — owner must confirm accuracy |
| **Content restrictions** | Industry checks (alcohol, tobacco, pharmacy, financial services need additional declarations) with warnings |

**Publish assistance (phased)**
1. **Play Store kit:** short/full descriptions (AI-generated, editable, claims-checked), icon 512×512, **feature graphic 1024×500** (theme-based), phone screenshots captured from the live shop (several languages optional), promo text, categories/keywords, release notes, privacy policy URL, support email.
2. **Step-by-step guide** inside Studio (create developer account → create app → upload AAB to Internal testing → closed testing (if required) → production), with checkboxes and status.
3. **Later:** direct upload through the **Google Play Developer API** to the Internal track using owner-authorised OAuth/service account, plus status polling (review state).

---

## 10. Direct APK distribution

- **Install page:** `/app/{slug}` (on shop origin) shows app name/icon, version, size, release notes, SHA-256, minimum Android version, and steps to **allow "install unknown apps"** for the browser; QR code; warnings about Play Protect prompts.
- **Download endpoint:** `/app/{slug}/android.apk` serves the **latest published** build with `Content-Type: application/vnd.android.package-archive`, `Content-Disposition: attachment`, ETag/caching, rate limits and bot protection; older versions available to owner only.
- **Update path:** the app checks for newer versions (TWA content updates automatically; native updates via in-app prompt that links to the install page, or via Play when listed).
- **Trust & safety:** only platform-built, template-based APKs are distributed; hash verification instructions; ability for the platform to **revoke** a build (disables download link, flags version) if a vulnerability or abuse is found; DMCA/abuse process.
- **Analytics:** downloads, installs (first launch), versions in the field, Android versions.

---

## 11. Notifications and features

- **Push notifications (TWA):** standard Web Push via the shop service worker (Chrome handles delivery); owner sends order updates, offers, reminders from Studio ▸ Marketing; permission requested after a meaningful action (e.g. first order). Quiet hours and opt-out respected.
- **Enhanced mode (Phase 2):** Firebase Cloud Messaging with per-app registration, notification channels (Orders, Offers), badges, rich notifications, deep links.
- **Order status** updates ("Preparing", "Out for delivery") as push + WhatsApp messages (existing channel).
- **Call / WhatsApp / Directions** buttons through Android intents (no extra permissions).
- **Offline:** cached menu, last orders, branded offline page; queued enquiries when offline (optional).
- **App shortcuts:** long-press launcher icon → Menu / Cart / Orders / Call.

---

## 12. Data model

```sql
mobile_apps (
  id UUID PK, portal_id UNIQUE, platform TEXT DEFAULT 'android', mode TEXT,        -- twa|capacitor
  package_name UNIQUE, app_name, short_name, start_url, origin_host,
  icon_assets JSONB, splash JSONB, colors JSONB, features JSONB,
  version_name, version_code INT, status,                                           -- draft|building|ready|failed|revoked
  distribution JSONB,                                                               -- {play:{url,status}, apk:{enabled}}
  play_app_signing BOOLEAN, key_custody TEXT,                                       -- platform|owner
  created_by, created_at, updated_at, locked_package_at
);
app_builds (
  id, app_id, version_name, version_code, trigger,                                  -- manual|auto_rebuild|rollback
  status, started_at, finished_at, template_version, sdk_versions JSONB, input_hash,
  logs_ref, error JSONB, checks JSONB, built_by, credits_charged
);
app_artifacts (
  id, build_id, type,                                                               -- apk|aab|studio_zip|play_kit|build_report
  storage_key, size_bytes, sha256, min_sdk, target_sdk, cert_sha256 JSONB, created_at, revoked_at, revoked_reason
);
app_signing_keys (
  id, app_id, purpose,                                                              -- upload|direct_apk
  alias, keystore_enc_ref, password_enc_ref, cert_sha256, algorithm, created_at, rotated_at, exported_at, exported_by
);
asset_links ( host, package_name, sha256_fingerprints JSONB, updated_at );
app_play_listing ( app_id, short_desc, full_desc, category, contact_email, privacy_url, screenshots JSONB, feature_graphic_url, checklist JSONB, play_url );
app_install_events ( id, portal_id, app_id, event, platform, android_version, source, created_at );
app_audit ( id, app_id, actor_id, action, details JSONB, ip, created_at );
```
Indexes: `app_builds(app_id, created_at)`, `app_artifacts(build_id,type)`, `app_install_events(portal_id, created_at)`.

---

## 13. API design

```http
GET    /p/{slug}/studio/mobile-app                      → config, status, builds, checklist
PUT    /p/{slug}/studio/mobile-app                      → identity/features/distribution updates (validated)
POST   /p/{slug}/studio/mobile-app/icon                 (upload → adaptive layers)
POST   /p/{slug}/studio/mobile-app/build                { reason, version_name? } → job id (idempotent)
GET    /p/{slug}/studio/mobile-app/builds/{id}          → progress, logs summary, checks
GET    /p/{slug}/studio/mobile-app/artifacts/{id}/url   → short-lived signed URL (audit-logged)
POST   /p/{slug}/studio/mobile-app/artifacts/{id}/revoke
POST   /p/{slug}/studio/mobile-app/keys/export          → re-auth required (elevated)
POST   /p/{slug}/studio/mobile-app/play-kit/generate    GET …/play-kit
POST   /p/{slug}/studio/mobile-app/verify-domain        → assetlinks status
GET    /app/{slug}  GET /app/{slug}/android.apk  GET /app/{slug}/version.json    (public install page, download, update check)
GET    /.well-known/assetlinks.json                      (per origin)
POST   /public/app-events                                (install funnel analytics)
```
All mutating calls require ownership/permissions, rate limits, idempotency keys; builds also require entitlement/credits and a published store.

---

## 14. Frontend components

| Component | Responsibility |
|---|---|
| `MobileAppPanel` | Identity, look & feel, features, distribution, status, checklist; sticky Build button |
| `AdaptiveIconEditor` | Upload, foreground/background layers, mask previews, safe-zone guides |
| `BuildStatusCard` | Queue → building → verifying → ready, step list, elapsed time, error help |
| `ArtifactsList` | APK/AAB/Studio ZIP/Play kit with checksums, sizes, SDK info, copy hash |
| `PlayChecklist` | Account type/testing requirement info, policy warnings, listing assets, guided steps |
| `InstallButtonDesigner` | Label/position/behaviour preview in the phone frame (as in the screenshot) |
| `InstallPage` (public) | Device-aware install instructions, QR, APK download, Play link |
| `AssetLinksStatus` | Domain verification result and fix guidance |
| `ReleaseHistory` | Versions, notes, rollback/revoke |
- Reuse the Studio layout contract from the Appearance plan (single scroll region, visible scrollbar) so the Mobile App panel does not clip.

---

## 15. Security and privacy

- **Isolation:** build workers run untrusted-free templated builds in ephemeral sandboxes with egress allow-lists; separate per-job directories; no shared signing material.
- **Input hardening:** strict validation of names, package ids, URLs; re-encode and size-limit images (strip metadata, reject SVG scripts); escape values inserted into Gradle/XML; no arbitrary Gradle snippets from users.
- **Supply chain:** pinned SDK/plugin versions, dependency lock files, checksum verification, SBOM per template version, vulnerability scanning, signed template releases.
- **Keys:** KMS-encrypted keystores, audited export, separation of duties for key access; secrets never in artifacts/logs.
- **Downloads:** signed expiring URLs for owner artifacts; public APK endpoint rate-limited; integrity hashes; revocation capability.
- **Privacy:** app collects no more than the web shop; consent flows for push; policy page generated; analytics events anonymised; data deletion on portal delete (artifacts and keys retention per policy, with owner notice).
- **Abuse prevention:** limits on builds/apps per agency, name/brand checks, reporting, ability to suspend a portal's app distribution.

---

## 16. Testing plan

- **Build correctness:** golden builds for each template version; manifest assertions; icon rendering on mask shapes; reproducibility checks; failure injection (missing icon, Gradle failure, SDK download failure, disk full).
- **Device matrix:** Android 8–16 on real devices and emulators (Pixel, Samsung, Xiaomi, Realme/Oppo/Vivo mid-range devices common in India), low-RAM devices, tablets; Chrome versions/WebView fallback; dark mode; display cutouts; Android 15/16 edge-to-edge behaviour.
- **TWA verification:** correct fingerprints for upload vs Play signing, redirects, www/apex, TLS issues; fallback behaviour; deep links and shortcuts.
- **Install/update flows:** fresh install, upgrade (versionCode), signature mismatch handling, direct APK vs Play conflict messaging, offline start, push permission flow on Android 13+.
- **Customer button logic:** device detection matrix (Android/iOS/desktop; Chrome/Firefox/Samsung Internet; in-app browsers like WhatsApp/Instagram WebViews), PWA prompt availability, analytics events.
- **Policy pre-check:** unit tests for rules (name length, forbidden terms, permissions, target SDK, privacy URL reachability); Play pre-launch report review on pilot apps.
- **Security:** pen-test download/artifact endpoints (IDOR), key export controls, build sandbox escape tests, XSS in names/descriptions, malicious image uploads.
- **Performance/load:** 50 concurrent builds with worker autoscaling; cache hit rate; APK download under load; CDN behaviour.
- **E2E:** Studio → fill identity → build → verification passes → download APK → install on device → open (verified fullscreen) → place order → push received → update icon → rebuild → upgrade install.
- **Accessibility:** Mobile App panel keyboard/screen-reader, install page usability, contrast.

---

## 17. Delivery plan

| Phase | Scope | Estimate |
|---|---|---|
| **M0 — Spike & decisions** | TWA vs Capacitor proof of concept, Play policy review (minimum functionality, payments), signing custody model, origin strategy (sub-domain per portal), template project skeleton | 1 week |
| **M1 — Build infrastructure** | Template project, containerised Gradle workers, queue, artifact storage, build reports, rate limits/credits hooks | 3 weeks |
| **M2 — Studio ▸ Mobile App UI** | Identity, icon/adaptive editor, features, status cards, rebuild banners, release history | 2 weeks |
| **M3 — Signing & artifacts** | Keystore generation/KMS, APK + AAB + Android Studio ZIP, checksums, verification checks (apksigner, bundletool, emulator smoke tests) | 2 weeks |
| **M4 — Domains & asset links** | Per-portal sub-domains + wildcard TLS, `assetlinks.json` service, deep links/shortcuts, verification UI | 1.5 weeks |
| **M5 — Install App button & APK distribution** | Device-aware button, public install page, download endpoint, QR, analytics, update check, revoke | 1.5 weeks |
| **M6 — Play Store kit & checklist** | Listing text (AI), graphics/screenshots generation, privacy policy page, data safety helper, guided steps, policy pre-check | 2 weeks |
| **M7 — Push & native features** | Web Push for TWA, notification permission UX, order-status pushes; (optional) Capacitor/FCM enhanced mode | 2 weeks |
| **M8 — Hardening & rollout** | Device farm testing, security review, load tests, documentation, pilot with 5–10 stores, Play pre-launch fixes | 1.5 weeks |
| **M9 — Play API publishing (optional)** | Owner OAuth, upload to Internal track, status polling | 2 weeks |
| **Total (M0–M8)** | | **≈ 16.5 engineer-weeks; ≈ 8–9 calendar weeks with 2 engineers + designer part-time** |
External lead times: owners need a **Play developer account** (verification can take days; organisation accounts need D-U-N-S) and, for new personal accounts, **14 days of closed testing** — start communicating this in the checklist from the first pilot.

---

## 18. Acceptance criteria

1. In **Store Studio ▸ Mobile App** the owner can set app name, short name, package name, icon (with adaptive-icon preview), colours, features and distribution, and press **Build Android app**.
2. A build produces a **signed APK**, a **signed AAB**, an **Android Studio project ZIP** (opens and builds in Android Studio without secrets) and a **Play Store kit**, each with SHA-256, size and SDK info.
3. The build targets the **current Play-required API level** (API 36 as of 31 Aug 2026 — verify), uses 16 KB-compatible tooling, passes signature/manifest checks and an **emulator install-and-launch** smoke test; failures show exact fixes.
4. TWA verification works: `assetlinks.json` is served at the app's origin with the correct fingerprints; the app opens **fullscreen without a URL bar**; changing fingerprints (Play signing) is handled.
5. The shop's **Install App** button behaves per device context (Play link, APK download, PWA prompt, iOS instructions, desktop QR) and reports analytics events.
6. The **direct APK** install page and download endpoint serve the latest published build with correct MIME type, checksum and instructions; revoking a build disables the link immediately.
7. Rebuild-needed detection is accurate: content/theme changes require no rebuild in TWA mode; name/icon/package/feature changes prompt a rebuild; version codes increment; older versions remain downloadable by the owner.
8. Keys are encrypted at rest, exports are permissioned and audit-logged, and no secrets appear in logs, ZIPs or APKs.
9. The **Play checklist** reflects account type/testing requirements, listing assets, privacy policy URL, data safety guidance and policy warnings (including digital-goods payment rules); the policy pre-check blocks AAB release when a blocking rule fails.
10. Push notifications work for installed apps (permission requested in context; opt-out respected); app shortcuts and call/WhatsApp intents work.
11. A pilot store completes: build → install on 3 physical Android devices → place order → receive push → publish to Play internal testing successfully.
12. Build success rate ≥ 98 %, median build time < 6 minutes, and artifact downloads p95 < 2 s from CDN.

---

## 19. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Play rejects "wrapper" apps | Owners can't publish | Enhanced functionality, unique content/branding, guidance, optional hybrid mode, direct APK fallback |
| Digital goods/services sold inside the app trigger Play Billing rules | Policy violation, removal | Product-type flags, link-out/hide for digital items, legal review, clear warnings |
| Frequent Play requirement changes (target API, page size, listing rules) | Broken builds/rejections | Template versioning, automated target-SDK checks, monthly policy review, quick rebuild campaign tooling |
| Signing key loss or compromise | App cannot update / security incident | Play App Signing, backups, rotation flows, KMS and strict access control |
| Cross-tenant verification mixing on shared origin | Spoofing | Per-portal origins with separate asset links |
| Direct APK stigma (unknown sources, Play Protect warnings) | Low installs | Recommend Play; clear install guidance; consistent signing; reputation (hash, official domain) |
| Build farm cost/abuse | Margin loss, DoS | Rate limits, credits, caching, quotas, autoscaling with caps |
| Developer account bans linked across clients | Many apps removed | Owner-owned developer accounts, avoid shared accounts, cap apps per account |
| Chrome/TWA dependency on low-end devices | Fallback to browser | Verification checks, fallback messaging, Capacitor option |
| iOS expectation | Customers on iPhone can't get APK | Clear PWA instructions; native iOS out of scope |

---

## 20. Open decisions

1. **TWA first vs Capacitor first** (spike result): which satisfies Play review and the owners' needs with least maintenance?
2. **Key custody default:** platform-managed vs owner-managed; whether owners can download keystores.
3. **Who owns the Play developer account:** owner (recommended) vs agency; support model for onboarding.
4. **Per-portal sub-domain naming** (`{slug}.shops.nextcom.in`) and wildcard TLS provider; timeline for custom domains.
5. **Pricing/credits:** included in the 1,500-credit portal term, separate per build/app, or plan-gated; limits on rebuilds.
6. **Play publishing automation** via API in v1 or later.
7. **Digital products policy:** disable purchase in-app, link-out, or integrate Play Billing (significant scope).
8. **FCM vs Web Push** for notifications; shared Firebase project vs per-agency projects (Firebase app limits).
9. **Minimum Android version** (suggested 7.0/API 24) and device coverage targets.
10. **iOS strategy:** PWA only, or a later native/TestFlight pipeline.
11. **Languages:** app listing and install page languages at launch (English + Hindi?).
12. **Content moderation** of app names/descriptions and brand verification workflow.
13. **Retention** of artifacts/keys after portal freeze or deletion.

---

*Evidence note: derived from the Store Studio screenshot (Mobile App menu item, Install App button in the shop preview, Studio header and product list) and the product owner's request for APK output "ready to post in Android Studio". Google Play requirements (AAB format, Android 16/API 36 target from 31 Aug 2026, 16 KB page-size support, closed-testing rule for new personal accounts, D-U-N-S for organisation accounts) were checked against recent public summaries in November 2026 and **must be re-verified on Google's official Play Console and Android Developers pages before build**. Technical approach, schemas, endpoints and estimates are proposals to validate with a spike and legal review.*
