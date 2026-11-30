"use client";

// /app/:slug/privacy — the auto-generated privacy policy for the store's
// Android app (plan §9). This URL is what the Play Store listing points at.

import { Suspense, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import type { PublicAppInfo } from "@/lib/client-portals/mobile-app";

export default function AppPrivacyPage() {
  return (
    <Suspense fallback={<div style={{ minHeight: "100vh" }} />}>
      <PrivacyInner />
    </Suspense>
  );
}

function PrivacyInner() {
  const params = useParams<{ slug: string }>();
  const slug = typeof params?.slug === "string" ? params.slug : "";
  const [info, setInfo] = useState<PublicAppInfo | null>(null);

  useEffect(() => {
    if (!slug) return;
    fetch(`/api/app/${slug}`)
      .then((res) => (res.ok ? (res.json() as Promise<PublicAppInfo>) : null))
      .then((payload) => payload && payload.ok && setInfo(payload))
      .catch(() => undefined);
  }, [slug]);

  const businessName = info?.businessName ?? "This store";

  return (
    <div style={{ minHeight: "100vh", background: "var(--bg-base)" }}>
      <div style={{ maxWidth: 640, margin: "0 auto", padding: "2rem 1.15rem 3rem" }}>
        <h1 style={{ fontSize: "1.3rem", fontWeight: 800, color: "var(--text-primary)" }}>
          {businessName} — Privacy Policy
        </h1>
        <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginTop: "0.35rem" }}>
          Applies to the {info?.appName ?? businessName} Android app and website · last updated November 2026
        </div>

        <div className="card" style={{ padding: "1.25rem 1.35rem", marginTop: "1.15rem", fontSize: "0.82rem", color: "var(--text-secondary)", lineHeight: 1.8 }}>
          <p style={{ margin: "0 0 0.85rem" }}>
            The {info?.appName ?? "app"} Android app is a companion to this store&apos;s website and collects
            no more information than the website itself.
          </p>
          <p style={{ margin: "0 0 0.85rem" }}>
            <strong style={{ color: "var(--text-primary)" }}>What we collect.</strong> Order and contact details
            you submit (name, phone, delivery address, order contents) are used only to fulfil your order and
            provide support. Anonymous app analytics (installs, launches, and which app version is in use) are
            recorded to improve the app.
          </p>
          <p style={{ margin: "0 0 0.85rem" }}>
            <strong style={{ color: "var(--text-primary)" }}>Sharing.</strong> Personal data is never sold. It is
            shared only with the services needed to operate the store (payment and delivery partners) and only to
            the extent needed for your order.
          </p>
          <p style={{ margin: "0 0 0.85rem" }}>
            <strong style={{ color: "var(--text-primary)" }}>Permissions.</strong> The app requests only the
            network access needed to load the shop. Phone and WhatsApp buttons open your own dialler or WhatsApp —
            the app itself never places calls.
          </p>
          <p style={{ margin: 0 }}>
            <strong style={{ color: "var(--text-primary)" }}>Your rights.</strong> To request access to or
            deletion of your data, contact {info ? `${businessName} via the contact details in the app or shop` : "the store"}.
          </p>
        </div>

        <a
          className="btn-secondary"
          style={{ marginTop: "1.15rem", display: "inline-block" }}
          href={info ? `/app/${info.slug}` : `/app/${slug}`}
        >
          ← Back to the app page
        </a>
      </div>
    </div>
  );
}
