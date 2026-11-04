"use client";

// /app/:slug — public Android install page (plan §10): app identity, version,
// size and checksum, the APK download, "install unknown apps" guidance and a QR
// code for desktop visitors. Buyer-safe — no owner data.

import { Suspense, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { qrImageUrl } from "@/lib/client-portals/pwa";
import type { PublicAppInfo } from "@/lib/client-portals/mobile-app";

export default function AppInstallPage() {
  return (
    <Suspense fallback={<InstallShell businessName="Loading…"><div className="skeleton" style={{ height: 220, borderRadius: 12 }} /></InstallShell>}>
      <InstallPageInner />
    </Suspense>
  );
}

function InstallPageInner() {
  const params = useParams<{ slug: string }>();
  const slug = typeof params?.slug === "string" ? params.slug : "";
  const [info, setInfo] = useState<PublicAppInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);

  useEffect(() => {
    if (!slug) return;
    fetch(`/api/app/${slug}`)
      .then(async (res) => {
        const payload = (await res.json()) as Record<string, unknown>;
        if (!res.ok || payload.ok === false) throw new Error(String(payload.error ?? "App not found"));
        setInfo(payload as unknown as PublicAppInfo);
        setQr(qrImageUrl(`${window.location.origin}/app/${slug}`, 320));
      })
      .catch((e: Error) => setError(e.message));
  }, [slug]);

  if (error || !info) {
    return (
      <InstallShell businessName="App">
        <div className="card" style={{ padding: "2rem 1.25rem", textAlign: "center" }}>
          <div style={{ fontSize: "2.2rem" }}>🔍</div>
          <h1 style={{ fontSize: "1.15rem", fontWeight: 800, color: "var(--text-primary)", marginTop: "0.6rem" }}>
            {error ?? "Loading…"}
          </h1>
          <a className="btn-secondary" style={{ marginTop: "1rem", display: "inline-block" }} href={`/shop/${slug}`}>
            Back to the shop
          </a>
        </div>
      </InstallShell>
    );
  }

  return (
    <InstallShell businessName={info.businessName}>
      <div className="card" style={{ padding: "1.35rem 1.4rem", textAlign: "center" }}>
        <img
          src={`/api/shop/${info.slug}/icon.svg?size=96`}
          alt={`${info.appName} icon`}
          width={84}
          height={84}
          style={{ borderRadius: 20, margin: "0 auto" }}
        />
        <h1 style={{ fontSize: "1.35rem", fontWeight: 800, color: "var(--text-primary)", marginTop: "0.7rem" }}>
          {info.appName}
        </h1>
        <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)", marginTop: "0.25rem" }}>
          Android app · v{info.versionName} ({info.versionCode}) · {info.sizeBytes ? `${(info.sizeBytes / 1024 / 1024).toFixed(1)} MB` : "building…"}
        </div>

        {info.hasApk ? (
          <a
            id="download-apk-btn"
            className="btn-primary"
            href={info.apkUrl}
            download={`${info.slug}-${info.versionName}.apk`}
            style={{ marginTop: "1.15rem", display: "block", textAlign: "center", textDecoration: "none" }}
          >
            ⬇ Download Android app (APK)
          </a>
        ) : (
          <a
            id="download-apk-btn"
            className="btn-primary"
            href={info.apkUrl}
            style={{ marginTop: "1.15rem", display: "block", textAlign: "center", textDecoration: "none" }}
          >
            ⬇ Download Android app (APK)
          </a>
        )}

        {info.playUrl ? (
          <a className="btn-secondary" href={info.playUrl} target="_blank" rel="noreferrer" style={{ marginTop: "0.65rem", display: "block", textAlign: "center", textDecoration: "none" }}>
            ▶ Get it on Google Play
          </a>
        ) : null}

        <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", marginTop: "0.85rem", wordBreak: "break-all" }}>
          SHA-256: {info.sha256 ?? "—"} · min Android {info.minSdk} · {info.packageName}
        </div>
      </div>

      <div className="card" style={{ padding: "1.15rem 1.35rem", marginTop: "1rem" }}>
        <div style={{ fontSize: "0.85rem", fontWeight: 800, color: "var(--text-primary)" }}>How to install</div>
        <ol style={{ fontSize: "0.8rem", color: "var(--text-secondary)", lineHeight: 1.85, paddingLeft: "1.15rem", marginTop: "0.55rem" }}>
          {info.installHelp.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginTop: "0.6rem", lineHeight: 1.6 }}>
          Android shows a Play Protect prompt for apps installed outside the Play Store — that is expected for
          this direct download. The file is signed by {info.businessName}&apos;s app certificate and its SHA-256
          checksum is listed above.
        </div>
      </div>

      {qr ? (
        <div className="card" style={{ padding: "1.15rem 1.35rem", marginTop: "1rem", textAlign: "center" }}>
          <div style={{ fontSize: "0.85rem", fontWeight: 800, color: "var(--text-primary)" }}>Install from your phone</div>
          <img src={qr} alt="QR code to this install page" width={180} height={180} style={{ marginTop: "0.65rem", borderRadius: 12 }} />
          <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginTop: "0.55rem" }}>
            Scan with your Android camera to open this page on the phone.
          </div>
        </div>
      ) : null}

      <div style={{ textAlign: "center", marginTop: "1.25rem", display: "flex", gap: "0.6rem", justifyContent: "center", flexWrap: "wrap" }}>
        <a className="btn-secondary" href={`/shop/${info.slug}`}>🛍 Open the shop</a>
        <a className="btn-secondary" href={info.privacyUrl}>Privacy policy</a>
      </div>
    </InstallShell>
  );
}

function InstallShell({ businessName, children }: { businessName: string; children: React.ReactNode }) {
  return (
    <div style={{ minHeight: "100vh", background: "var(--bg-base)" }}>
      <div style={{ maxWidth: 560, margin: "0 auto", padding: "1.35rem 1.15rem 3rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", marginBottom: "1.15rem" }}>
          <div style={{ width: 30, height: 30, borderRadius: 8, background: "var(--accent)", display: "grid", placeItems: "center", color: "#fff", fontWeight: 800, fontSize: "0.8rem" }}>
            {businessName.slice(0, 1).toUpperCase()}
          </div>
          <div style={{ fontSize: "0.85rem", fontWeight: 700, color: "var(--text-primary)" }}>{businessName}</div>
          <div style={{ flex: 1 }} />
          <span className="badge badge-neutral" style={{ fontSize: "0.58rem" }}>ANDROID APP</span>
        </div>
        {children}
      </div>
    </div>
  );
}
