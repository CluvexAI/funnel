"use client";

// Store Studio ▸ Mobile App — identity, launcher logo, distribution, build &
// downloads, Play checklist and release history for the store's Android app
// (plan §5/§14 MobileAppPanel + BuildStatusCard + ArtifactsList + PlayChecklist
// + ReleaseHistory, in one panel matching the studio's dark accordion style).
//
// "Build Android app" compiles and signs the APK server-side; the artifacts
// (APK, Android Studio project, Play Store kit) download straight from here,
// and customers get the APK from the shop's Install App button (plan §4/§10).
//
// The panel always shows the resolved PUBLIC storefront URL and its assetlinks
// verification status before the Build button is enabled — the app is an
// independent customer store, never the owner dashboard (PROBLEM 1).

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "@/components/pipeline/ui";
import {
  appApkUrl,
  fetchMobileApp,
  saveMobileApp,
  startMobileAppBuild,
  type MobileAppArtifactView,
  type MobileAppBuildView,
  type MobileAppChecklistItem,
  type MobileAppIconView,
  type MobileAppResponse,
  type StorefrontView,
} from "./api";

type AppRecord = MobileAppResponse["app"];

const CHANNEL_LABEL: Record<AppRecord["distribution"]["channel"], string> = {
  direct_apk: "Direct APK download",
  play: "Google Play",
  both: "Both",
};

const STYLE_LABEL: Record<MobileAppIconView["style"], string> = {
  gradient: "Gradient",
  solid: "Solid",
  outline: "Outline",
};

const TYPE_LABEL: Record<MobileAppArtifactView["type"], string> = {
  apk: "Android APK",
  studio_zip: "Android Studio project",
  play_kit: "Play Store kit",
  build_report: "Build report",
  keystore: "Signing keystore",
};

const STATUS_DOT: Record<AppRecord["status"], string> = {
  draft: "#94A3B8",
  building: "#F59E0B",
  ready: "#34D399",
  failed: "#F87171",
  revoked: "#F87171",
};

const VERIFY_STYLE: Record<StorefrontView["verification"]["status"], { color: string; label: string }> = {
  verified: { color: "#34D399", label: "Verified · fullscreen" },
  pending: { color: "#94A3B8", label: "Verification pending" },
  skipped: { color: "#FBBF24", label: "Shared origin" },
  failed: { color: "#F87171", label: "Verification failed" },
};

function formatBytes(n: number): string {
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

const sectionCard: React.CSSProperties = {
  background: "rgba(255,255,255,0.03)",
  border: "1px solid rgba(255,255,255,0.07)",
  borderRadius: 10,
  padding: "0.75rem 0.85rem",
  display: "flex",
  flexDirection: "column",
  gap: "0.55rem",
};

const labelStyle: React.CSSProperties = {
  fontSize: "0.68rem",
  fontWeight: 700,
  color: "#94A3B8",
  textTransform: "uppercase",
  letterSpacing: "0.06em",
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  background: "rgba(255,255,255,0.06)",
  border: "1px solid rgba(255,255,255,0.1)",
  borderRadius: 8,
  padding: "0.5rem 0.65rem",
  fontSize: "0.78rem",
  color: "#FFFFFF",
  outline: "none",
};

const greenButton: React.CSSProperties = {
  display: "block",
  textAlign: "center",
  background: "#10B981",
  color: "#06281C",
  border: "none",
  borderRadius: 10,
  padding: "0.65rem 1rem",
  fontSize: "0.8rem",
  fontWeight: 800,
  cursor: "pointer",
  textDecoration: "none",
};

const blueButton: React.CSSProperties = {
  background: "#2563EB",
  color: "#FFFFFF",
  border: "none",
  borderRadius: 10,
  padding: "0.6rem 1rem",
  fontSize: "0.78rem",
  fontWeight: 700,
  cursor: "pointer",
};

const smallButton: React.CSSProperties = {
  background: "rgba(255,255,255,0.06)",
  color: "#CBD5E1",
  border: "1px solid rgba(255,255,255,0.12)",
  borderRadius: 8,
  padding: "0.38rem 0.75rem",
  fontSize: "0.72rem",
  fontWeight: 700,
  cursor: "pointer",
};

const ICON_MASKS: Array<{ mask: "circle" | "squircle" | "square"; label: string; radius: string }> = [
  { mask: "circle", label: "Circle", radius: "50%" },
  { mask: "squircle", label: "Squircle", radius: "24%" },
  { mask: "square", label: "Square", radius: "10%" },
];

export function MobileAppPanel({
  slug,
  businessName,
}: {
  slug: string;
  businessName: string;
}) {
  const [state, setState] = useState<MobileAppResponse | null>(null);
  const [form, setForm] = useState({
    appName: "",
    shortName: "",
    packageName: "",
    versionName: "",
    playUrl: "",
    channel: "direct_apk" as AppRecord["distribution"]["channel"],
    showInstallButton: true,
  });
  const [busy, setBusy] = useState<"save" | "build" | "icon" | null>(null);
  const [lastBuild, setLastBuild] = useState<MobileAppBuildView | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(() => {
    fetchMobileApp(slug)
      .then((res) => {
        setState(res);
        setForm((f) => ({
          appName: res.app.appName || f.appName,
          shortName: res.app.shortName || f.shortName,
          packageName: res.app.packageName || f.packageName,
          versionName: res.app.versionName || f.versionName,
          playUrl: res.app.distribution.playUrl ?? "",
          channel: res.app.distribution.channel,
          showInstallButton: res.app.distribution.showInstallButton,
        }));
        if (!res.building && pollRef.current) {
          clearInterval(pollRef.current);
          pollRef.current = null;
        }
      })
      .catch((e: Error) => toast(e.message, "error"));
  }, [slug]);

  useEffect(() => {
    load();
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [load]);

  // Poll while a build is running so the status card stays live.
  useEffect(() => {
    if (!state?.building || pollRef.current) return;
    pollRef.current = setInterval(load, 2500);
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
      pollRef.current = null;
    };
  }, [state?.building, load]);

  async function save(patch: Record<string, unknown> = {}): Promise<boolean> {
    setBusy("save");
    try {
      await saveMobileApp(slug, {
        appName: form.appName,
        shortName: form.shortName,
        packageName: form.packageName,
        versionName: form.versionName,
        distribution: {
          channel: form.channel,
          playUrl: form.playUrl.trim() || null,
          showInstallButton: form.showInstallButton,
        },
        ...patch,
      });
      toast("App settings saved.", "success");
      load();
      return true;
    } catch (e) {
      toast(e instanceof Error ? e.message : "Save failed.", "error");
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function saveIcon(patch: Record<string, unknown>): Promise<void> {
    setBusy("icon");
    try {
      await saveMobileApp(slug, patch);
      load();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Icon update failed.", "error");
    } finally {
      setBusy(null);
    }
  }

  async function build() {
    if (!(await save())) return;
    setBusy("build");
    try {
      await startMobileAppBuild(slug, { reason: "manual" });
      toast("Building the Android app — this takes a minute.", "info");
      setLastBuild(null);
      load();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Build could not start.", "error");
    } finally {
      setBusy(null);
    }
  }

  /** Normalise any uploaded image to a 1024² PNG in the browser, then store it. */
  async function uploadLogo(file: File) {
    setBusy("icon");
    try {
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement("canvas");
      canvas.width = 1024;
      canvas.height = 1024;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas unavailable in this browser.");
      const scale = Math.min(720 / bitmap.width, 720 / bitmap.height);
      const w = Math.round(bitmap.width * scale);
      const h = Math.round(bitmap.height * scale);
      ctx.drawImage(bitmap, Math.round((1024 - w) / 2), Math.round((1024 - h) / 2), w, h);
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not encode the logo."))), "image/png"),
      );
      const fd = new FormData();
      fd.append("file", blob, `${slug}-app-icon.png`);
      const res = await fetch("/api/upload", { method: "POST", body: fd });
      const payload = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !payload.url) throw new Error(payload.error ?? "Upload failed.");
      await saveMobileApp(slug, { icon: { logoUrl: payload.url } });
      toast("Logo uploaded — it is now the app icon.", "success");
      load();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Upload failed.", "error");
    } finally {
      setBusy(null);
    }
  }

  if (!state) {
    return <div style={{ fontSize: "0.75rem", color: "#94A3B8" }}>Loading app settings…</div>;
  }

  const { app, needsRebuild, building, builds, artifacts, checklist, urls, storefront } = state;
  const latestApk = artifacts.find((a) => a.type === "apk" && a.revokedAt == null) ?? null;
  const failedBuild = builds.find((b) => b.status === "failed") ?? null;
  const verify = VERIFY_STYLE[storefront.verification.status];
  const iconKey = encodeURIComponent(
    `${app.icon.style}|${app.icon.monogram}|${app.icon.seed}|${app.icon.logoUrl ?? ""}|${app.icon.background}`,
  );
  const iconUrl = (mask: string, size = 112) =>
    `/api/p/${slug}/studio/mobile-app/icon.png?mask=${mask}&size=${size}&v=${iconKey}`;
  const canBuild = storefront.valid && storefront.originHealth.reachable;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
      <p style={{ fontSize: "0.75rem", color: "#94A3B8", lineHeight: 1.6, margin: 0 }}>
        A signed <strong style={{ color: "#FFFFFF" }}>Android app</strong> for {businessName}. The app opens
        your <strong style={{ color: "#FFFFFF" }}>public storefront</strong> as a customer — products, prices
        and branding always match, and content edits never need a rebuild. Customers get the APK from the
        shop&apos;s <strong style={{ color: "#FFFFFF" }}>Install App</strong> button.
      </p>

      {/* Storefront — resolved public start URL + verification (PROBLEM 1) */}
      <div style={sectionCard}>
        <div style={labelStyle}>Public storefront</div>
        <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", flexWrap: "wrap" }}>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              fontSize: "0.72rem",
              fontWeight: 700,
              color: verify.color,
              background: `${verify.color}18`,
              border: `1px solid ${verify.color}44`,
              borderRadius: 999,
              padding: "0.25rem 0.65rem",
            }}
          >
            <span style={{ width: 7, height: 7, borderRadius: "50%", background: verify.color }} />
            {verify.label}
          </span>
          <span style={{ fontSize: "0.68rem", color: "#64748B" }}>
            {storefront.kind === "custom_domain"
              ? "Custom domain"
              : storefront.kind === "subdomain"
                ? "Per-store sub-domain"
                : "Shared origin"}
          </span>
        </div>
        <div style={{ fontSize: "0.74rem", color: "#E2E8F0", wordBreak: "break-all" }}>
          Launch URL:{" "}
          <a href={storefront.launchUrl} target="_blank" rel="noreferrer" style={{ color: "#60A5FA" }}>
            {storefront.launchUrl}
          </a>
        </div>
        <div style={{ fontSize: "0.66rem", color: "#64748B", lineHeight: 1.5 }}>
          {storefront.verification.message} · assetlinks:{" "}
          <span style={{ fontFamily: "monospace" }}>{storefront.assetlinksUrl}</span>
        </div>
        {/* Pre-build health: origin reachable / TLS valid / assetlinks (acceptance 5) */}
        <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
          {[
            { label: "Origin reachable", ok: storefront.originHealth.reachable, msg: storefront.originHealth.message },
            { label: "TLS valid", ok: storefront.originHealth.tlsValid, msg: storefront.originHealth.tlsValid ? "HTTPS with a valid certificate" : "HTTP — development only" },
            { label: "assetlinks", ok: storefront.verification.status === "verified" || storefront.verification.status === "skipped", msg: storefront.verification.message },
          ].map((h) => (
            <span
              key={h.label}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                fontSize: "0.62rem",
                fontWeight: 700,
                color: h.ok ? "#34D399" : "#F87171",
                background: h.ok ? "rgba(52,211,153,0.08)" : "rgba(248,113,113,0.08)",
                border: `1px solid ${h.ok ? "rgba(52,211,153,0.2)" : "rgba(248,113,113,0.2)"}`,
                borderRadius: 999,
                padding: "0.15rem 0.55rem",
              }}
              title={h.msg}
            >
              {h.ok ? "✔" : "✘"} {h.label}
            </span>
          ))}
        </div>
        {!storefront.valid ? (
          <div
            style={{
              fontSize: "0.72rem",
              color: "#F87171",
              background: "rgba(248,113,113,0.08)",
              border: "1px solid rgba(248,113,113,0.22)",
              borderRadius: 8,
              padding: "0.55rem 0.7rem",
            }}
          >
            {storefront.errors.join(" ")} Building is disabled until the launch URL is the public storefront.
          </div>
        ) : null}
      </div>

      {/* Status + build */}
      <div style={sectionCard}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", flexWrap: "wrap" }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: "0.78rem", fontWeight: 700, color: "#FFFFFF" }}>
            <span style={{ width: 8, height: 8, borderRadius: "50%", background: STATUS_DOT[app.status] }} />
            {app.status === "ready" ? "Ready" : app.status === "building" ? "Building…" : app.status === "failed" ? "Build failed" : "Draft"}
          </span>
          <span style={{ fontSize: "0.72rem", color: "#64748B" }}>
            v{app.versionName} (code {app.versionCode}) · {app.packageName}
          </span>
          <div style={{ flex: 1 }} />
          <button
            type="button"
            onClick={() => void build()}
            disabled={busy !== null || building || !canBuild}
            title={canBuild ? "Compile and sign the Android app" : "Fix the launch URL first"}
            style={{
              ...blueButton,
              opacity: busy !== null || building || !canBuild ? 0.6 : 1,
              cursor: busy !== null || building || !canBuild ? "wait" : "pointer",
            }}
          >
            {building ? "Building…" : busy === "build" ? "Starting…" : "⚙ Build Android app"}
          </button>
        </div>

        {needsRebuild && app.status === "ready" ? (
          <div style={{ fontSize: "0.72rem", color: "#FBBF24", background: "rgba(251,191,36,0.1)", border: "1px solid rgba(251,191,36,0.25)", borderRadius: 8, padding: "0.55rem 0.7rem" }}>
            Native settings changed (name, icon, colours, features or domain) — press <strong>Build Android app</strong> to publish the update. Content and theme edits do not need a rebuild.
          </div>
        ) : null}

        {app.status === "ready" ? (
          <div style={{ fontSize: "0.72rem", color: "#34D399", background: "rgba(52,211,153,0.08)", border: "1px solid rgba(52,211,153,0.2)", borderRadius: 8, padding: "0.55rem 0.7rem" }}>
            Customers can download the APK: <a href={urls.apkUrl} style={{ color: "#34D399" }}>{urls.apkUrl}</a>
          </div>
        ) : null}

        {failedBuild && app.status === "failed" ? (
          <div style={{ fontSize: "0.72rem", color: "#F87171", background: "rgba(248,113,113,0.08)", border: "1px solid rgba(248,113,113,0.22)", borderRadius: 8, padding: "0.55rem 0.7rem" }}>
            Last build failed: {failedBuild.error?.message ?? "unknown error"}
          </div>
        ) : null}
      </div>

      {/* Identity */}
      <div style={sectionCard}>
        <div style={labelStyle}>Identity</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.55rem" }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={{ fontSize: "0.68rem", color: "#94A3B8" }}>App name (≤ 30)</span>
            <input style={inputStyle} value={form.appName} maxLength={30} onChange={(e) => setForm({ ...form, appName: e.target.value })} />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={{ fontSize: "0.68rem", color: "#94A3B8" }}>Short name (≤ 12)</span>
            <input style={inputStyle} value={form.shortName} maxLength={12} onChange={(e) => setForm({ ...form, shortName: e.target.value })} />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={{ fontSize: "0.68rem", color: "#94A3B8", display: "flex", alignItems: "center", gap: 6 }}>
              Package name
              {app.lockedPackageAt ? (
                <span
                  style={{
                    fontSize: "0.56rem",
                    fontWeight: 700,
                    color: "#94A3B8",
                    background: "rgba(148,163,184,0.12)",
                    border: "1px solid rgba(148,163,184,0.25)",
                    borderRadius: 999,
                    padding: "0.1rem 0.45rem",
                    textTransform: "uppercase",
                    letterSpacing: "0.05em",
                  }}
                >
                  Locked
                </span>
              ) : null}
            </span>
            <input
              style={{ ...inputStyle, opacity: app.lockedPackageAt ? 0.55 : 1 }}
              value={form.packageName}
              disabled={app.lockedPackageAt != null}
              onChange={(e) => setForm({ ...form, packageName: e.target.value })}
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={{ fontSize: "0.68rem", color: "#94A3B8" }}>Version</span>
            <input style={inputStyle} value={form.versionName} placeholder="1.0.0" onChange={(e) => setForm({ ...form, versionName: e.target.value })} />
          </label>
        </div>
        {app.lockedPackageAt ? (
          <div style={{ fontSize: "0.66rem", color: "#64748B" }}>
            Locked on {new Date(app.lockedPackageAt).toLocaleDateString()} after the Play upload — Play treats a
            changed package as a different app.
          </div>
        ) : (
          <button
            type="button"
            style={{ ...smallButton, alignSelf: "flex-start" }}
            title="Locks the package name forever — only do this after uploading the AAB to Google Play"
            onClick={() => {
              if (window.confirm("Lock the package name? Do this only after the app is uploaded to Google Play.")) {
                void saveIcon({ confirmPlayUpload: true });
              }
            }}
          >
            Mark published on Google Play (locks the package)
          </button>
        )}
      </div>

      {/* Launcher icon — generated logo with mask previews (PROBLEM 2) */}
      <div style={sectionCard}>
        <div style={labelStyle}>Launcher icon</div>
        <div style={{ display: "flex", gap: "0.75rem", alignItems: "center", flexWrap: "wrap" }}>
          {ICON_MASKS.map((m) => (
            <div key={m.mask} style={{ textAlign: "center" }}>
              <img
                src={iconUrl(m.mask)}
                alt={`${m.label} launcher preview`}
                width={72}
                height={72}
                style={{ borderRadius: m.radius, display: "block", background: "rgba(255,255,255,0.04)" }}
              />
              <div style={{ fontSize: "0.62rem", color: "#64748B", marginTop: 4 }}>{m.label}</div>
            </div>
          ))}
          <div style={{ fontSize: "0.68rem", color: "#64748B", lineHeight: 1.5, flex: 1, minWidth: 160 }}>
            {app.icon.logoUrl
              ? "Your uploaded logo — regenerated at every launcher size and adaptive layer."
              : `Auto-generated monogram “${app.icon.monogram}” on your brand colours (66% safe zone).`}
          </div>
        </div>

        <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap", alignItems: "center" }}>
          <span style={{ fontSize: "0.66rem", color: "#94A3B8" }}>Style</span>
          {(Object.keys(STYLE_LABEL) as MobileAppIconView["style"][]).map((s) => (
            <button
              key={s}
              type="button"
              disabled={busy !== null}
              onClick={() => void saveIcon({ icon: { style: s } })}
              style={{
                ...smallButton,
                background: app.icon.style === s ? "#2563EB" : "rgba(255,255,255,0.06)",
                color: app.icon.style === s ? "#FFFFFF" : "#CBD5E1",
                borderColor: app.icon.style === s ? "#2563EB" : "rgba(255,255,255,0.12)",
              }}
            >
              {STYLE_LABEL[s]}
            </button>
          ))}
          <div style={{ flex: 1 }} />
          <button
            type="button"
            disabled={busy !== null}
            style={smallButton}
            title="Regenerate the mark (fresh gradient variation)"
            onClick={() => void saveIcon({ icon: { seed: app.icon.seed + 1 } })}
          >
            ⟳ Regenerate
          </button>
          <button type="button" disabled={busy !== null} style={smallButton} onClick={() => logoInputRef.current?.click()}>
            ⬆ Upload my logo
          </button>
          {app.icon.logoUrl ? (
            <button
              type="button"
              disabled={busy !== null}
              style={smallButton}
              onClick={() => void saveIcon({ icon: { logoUrl: null } })}
            >
              Remove logo
            </button>
          ) : null}
          <input
            ref={logoInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            style={{ display: "none" }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void uploadLogo(file);
            }}
          />
        </div>
      </div>

      {/* Distribution */}
      <div style={sectionCard}>
        <div style={labelStyle}>Distribution</div>
        <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
          {(Object.keys(CHANNEL_LABEL) as AppRecord["distribution"]["channel"][]).map((ch) => (
            <button
              key={ch}
              type="button"
              onClick={() => setForm({ ...form, channel: ch })}
              style={{
                background: form.channel === ch ? "#2563EB" : "rgba(255,255,255,0.06)",
                color: form.channel === ch ? "#FFFFFF" : "#CBD5E1",
                border: `1px solid ${form.channel === ch ? "#2563EB" : "rgba(255,255,255,0.1)"}`,
                borderRadius: 999,
                padding: "0.4rem 0.85rem",
                fontSize: "0.72rem",
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              {CHANNEL_LABEL[ch]}
            </button>
          ))}
        </div>
        {(form.channel === "play" || form.channel === "both") ? (
          <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={{ fontSize: "0.68rem", color: "#94A3B8" }}>Google Play listing URL</span>
            <input style={inputStyle} placeholder="https://play.google.com/store/apps/details?id=…" value={form.playUrl} onChange={(e) => setForm({ ...form, playUrl: e.target.value })} />
          </label>
        ) : null}
        <label style={{ display: "flex", alignItems: "center", gap: "0.55rem", fontSize: "0.74rem", color: "#CBD5E1", cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={form.showInstallButton}
            onChange={(e) => setForm({ ...form, showInstallButton: e.target.checked })}
          />
          Show the “Install App” button on the shop
        </label>
        <div style={{ fontSize: "0.66rem", color: "#64748B", lineHeight: 1.5 }}>
          Install page: <a href={urls.installPageUrl} style={{ color: "#60A5FA" }}>{urls.installPageUrl}</a> ·
          Privacy policy: <a href={urls.privacyUrl} style={{ color: "#60A5FA" }}>{urls.privacyUrl}</a>
        </div>
      </div>

      {/* Builds & downloads */}
      <div style={sectionCard}>
        <div style={labelStyle}>Builds &amp; downloads</div>
        {artifacts.length === 0 ? (
          <div style={{ fontSize: "0.72rem", color: "#64748B" }}>
            No build yet — press <strong style={{ color: "#FFFFFF" }}>Build Android app</strong> to produce the APK,
            the Android Studio project and the Play Store kit.
          </div>
        ) : (
          artifacts.map((a) => (
            <div key={a.id} style={{ display: "flex", alignItems: "center", gap: "0.55rem", fontSize: "0.72rem" }}>
              <span style={{ color: "#CBD5E1", fontWeight: 700, minWidth: 132 }}>{TYPE_LABEL[a.type] ?? a.type}</span>
              <span style={{ color: "#64748B" }}>{formatBytes(a.sizeBytes)}</span>
              <span style={{ color: "#475569", fontFamily: "monospace", fontSize: "0.62rem" }} title={a.sha256}>
                sha256 {a.sha256.slice(0, 10)}…
              </span>
              <div style={{ flex: 1 }} />
              <a
                href={a.downloadUrl}
                style={{ color: "#34D399", fontWeight: 700, textDecoration: "none" }}
                onClick={() => toast(`Downloading ${a.fileName}`, "info")}
              >
                ⬇
              </a>
            </div>
          ))
        )}
        {latestApk ? (
          <div style={{ fontSize: "0.66rem", color: "#64748B", lineHeight: 1.5 }}>
            Signed APK · min Android {latestApk.minSdk} · target SDK {latestApk.targetSdk} ·
            cert SHA-256 <span style={{ fontFamily: "monospace" }}>{(latestApk.certSha256[0] ?? "").slice(0, 16) || "—"}</span>
          </div>
        ) : null}
      </div>

      {/* Play checklist */}
      <div style={sectionCard}>
        <div style={labelStyle}>Play Store checklist</div>
        {checklist.map((item: MobileAppChecklistItem) => (
          <div key={item.id} style={{ display: "flex", gap: "0.55rem", fontSize: "0.72rem", lineHeight: 1.5 }}>
            <span style={{ flexShrink: 0, fontSize: "0.8rem" }}>
              {item.state === "done" ? "✔" : item.state === "warn" ? "⚠" : "○"}
            </span>
            <span>
              <strong style={{ color: item.state === "warn" ? "#FBBF24" : "#E2E8F0" }}>{item.label}</strong>
              <span style={{ color: "#64748B" }}> — {item.hint}</span>
            </span>
          </div>
        ))}
      </div>

      {/* Release history */}
      {builds.length > 0 ? (
        <div style={sectionCard}>
          <div style={labelStyle}>Release history</div>
          {builds.map((b) => (
            <div key={b.id} style={{ display: "flex", alignItems: "center", gap: "0.55rem", fontSize: "0.72rem" }}>
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: "50%",
                  background: b.status === "ready" ? "#34D399" : b.status === "failed" ? "#F87171" : "#F59E0B",
                  flexShrink: 0,
                }}
              />
              <span style={{ color: "#E2E8F0", fontWeight: 700 }}>v{b.versionName}</span>
              <span style={{ color: "#64748B" }}>code {b.versionCode}</span>
              <span style={{ color: "#64748B" }}>{b.status}</span>
              <span style={{ color: "#475569" }}>{new Date(b.createdAt).toLocaleDateString()}</span>
              <div style={{ flex: 1 }} />
              <button
                type="button"
                style={{ background: "none", border: "none", color: "#60A5FA", cursor: "pointer", fontSize: "0.7rem" }}
                onClick={() => setLastBuild(lastBuild?.id === b.id ? null : b)}
              >
                {lastBuild?.id === b.id ? "hide log" : "log"}
              </button>
            </div>
          ))}
          {lastBuild ? (
            <pre
              style={{
                margin: 0,
                fontSize: "0.62rem",
                color: "#94A3B8",
                background: "rgba(0,0,0,0.35)",
                borderRadius: 8,
                padding: "0.55rem 0.7rem",
                maxHeight: 160,
                overflow: "auto",
              }}
            >
              {lastBuild.log.join("\n") || "(no log)"}
            </pre>
          ) : null}
        </div>
      ) : null}

      <button type="button" onClick={() => void save()} disabled={busy !== null} style={{ ...greenButton, opacity: busy !== null ? 0.6 : 1 }}>
        {busy === "save" ? "Saving…" : "Save app settings"}
      </button>

      <div style={{ fontSize: "0.66rem", color: "#64748B", lineHeight: 1.5, wordBreak: "break-word" }}>
        The app opens this store URL: {urls.shopUrl}
      </div>
    </div>
  );
}
