"use client";

// /shop/:slug — the public customer shop (CP-7): browse the menu, cart, checkout and
// install the shop app (PWA). Buyers never see orders, customers or business data.

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { createShopPaymentLink, fetchShop, submitCheckout } from "@/components/client-portals/api";
import type { ShopCatalog } from "@/lib/client-portals/shop";
import { promptInstall, useInstallState } from "@/components/client-portals/pwa-install";
import { GoogleGIcon, GoogleReviewFlow, GoogleWordmark } from "@/components/client-portals/google-review-flow";

type CartLine = { productId: string; name: string; price: number; qty: number };

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

// Default export: thin shell — wraps the real page in Suspense so that
// useParams() / useRouter() don't block prerendering (Next.js requirement).
export default function ShopPage() {
  return (
    <Suspense
      fallback={
        <ShopShell businessName="Loading…">
          <div className="skeleton" style={{ height: 220, borderRadius: "var(--radius-card)" }} />
        </ShopShell>
      }
    >
      <ShopPageInner />
    </Suspense>
  );
}

function ShopPageInner() {
  const params = useParams<{ slug: string }>();
  const router = useRouter();
  const slug = typeof params?.slug === "string" ? params.slug : "";


  const [catalog, setCatalog] = useState<ShopCatalog | null>(null);
  const [notFound, setNotFound] = useState<string | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [category, setCategory] = useState<string | null>(null);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [iosHelp, setIosHelp] = useState(false);
  const [confirmed, setConfirmed] = useState<Record<string, unknown> | null>(null);
  const installPromptSeen = useRef(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [bannerHidden, setBannerHidden] = useState(false);
  const [copiedLink, setCopiedLink] = useState<string | null>(null);
  const installState = useInstallState();

  useEffect(() => {
    try {
      if (localStorage.getItem(`shop-install-banner-${slug}`) === "1") setBannerHidden(true);
    } catch {
      // storage blocked — the banner just stays visible
    }
  }, [slug]);

  function dismissBanner() {
    setBannerHidden(true);
    try {
      localStorage.setItem(`shop-install-banner-${slug}`, "1");
    } catch {
      // ignore
    }
  }

  async function shareItem(id: string, name: string) {
    const url = `${location.origin}${location.pathname}#${id}`;
    try {
      if (navigator.share) await navigator.share({ title: name, url });
      else {
        await navigator.clipboard.writeText(url);
        setCopiedLink(id);
        setTimeout(() => setCopiedLink(null), 1600);
      }
    } catch {
      // share cancelled
    }
  }

  const load = useCallback(() => {
    if (!slug) return;
    fetchShop(slug)
      .then((res) => setCatalog(res.catalog))
      .catch((e: Error & { code?: string; payload?: Record<string, unknown> }) => {
        if (e.code === "moved_permanently" && typeof e.payload?.redirectTo === "string") {
          router.replace(`/shop/${e.payload.redirectTo}`);
          return;
        }
        setNotFound(e.message);
      });
  }, [slug, router]);

  useEffect(load, [load]);

  useEffect(() => {
    if (!slug || typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register(`/api/shop/${slug}/sw.js`, { scope: `/shop/${slug}/` }).catch(() => undefined);
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e as BeforeInstallPromptEvent);
      installPromptSeen.current = true;
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, [slug]);

  const items = useMemo(() => {
    if (!catalog) return [];
    return category ? catalog.items.filter((i) => i.categoryId === category) : catalog.items;
  }, [catalog, category]);

  const cartTotal = cart.reduce((sum, l) => sum + l.price * l.qty, 0);

  function addLine(productId: string) {
    if (!catalog) return;
    const item = catalog.items.find((i) => i.id === productId);
    if (!item) return;
    setCart((c) => {
      const existing = c.find((l) => l.productId === productId);
      return existing
        ? c.map((l) => (l.productId === productId ? { ...l, qty: l.qty + 1 } : l))
        : [...c, { productId, name: item.name, price: item.price, qty: 1 }];
    });
  }

  function setQty(productId: string, qty: number) {
    setCart((c) => (qty <= 0 ? c.filter((l) => l.productId !== productId) : c.map((l) => (l.productId === productId ? { ...l, qty } : l))));
  }

  async function install() {
    // Install funnel analytics (plan §4) — fire and forget.
    const track = (event: string) =>
      void fetch("/api/app-events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug, event, source: "shop" }),
      }).catch(() => undefined);

    const isIOS = typeof navigator !== "undefined" && /iPhone|iPad|iPod/i.test(navigator.userAgent);
    const info = catalog?.install;

    if (isIOS) {
      // iOS can't install an APK — show the Add to Home Screen guide (plan §4).
      track("install_click");
      setIosHelp(true);
      return;
    }

    // Owner distributes via Google Play → open the listing (plan §4).
    if (info && info.channel === "play" && info.playUrl) {
      track("play_click");
      window.open(info.playUrl, "_blank");
      return;
    }

    // Browser's own "Install app" dialog first (laptop + Android Chrome/Edge).
    const result = await promptInstall();
    if (result === "accepted") {
      track("pwa_prompt_accepted");
      return;
    }
    if (result === "dismissed") return;

    // No native prompt available (already installed / unsupported browser):
    // Android falls back to the signed APK; everything else gets the guide.
    if (info && /Android/i.test(navigator.userAgent)) {
      track("install_click");
      const a = document.createElement("a");
      a.href = info.apkUrl;
      a.download = `${slug}.apk`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      return;
    }
    setIosHelp(true);
  }

  if (notFound !== null && catalog === null) {
    return (
      <ShopShell businessName="Shop">
        <div style={{ textAlign: "center", padding: "3rem 1rem" }}>
          <div style={{ fontSize: "2.2rem" }}>🔍</div>
          <h1 style={{ fontSize: "1.15rem", fontWeight: 800, color: "var(--text-primary)", marginTop: "0.6rem" }}>Shop not found</h1>
          <p style={{ fontSize: "0.82rem", color: "var(--text-secondary)", marginTop: "0.4rem" }}>{notFound}</p>
        </div>
      </ShopShell>
    );
  }

  if (!catalog) {
    return (
      <ShopShell businessName="Loading…">
        <div className="skeleton" style={{ height: 220, borderRadius: "var(--radius-card)" }} />
      </ShopShell>
    );
  }

  if (!catalog.open) {
    return (
      <ShopShell
        businessName={catalog.businessName}
        primary={catalog.theme.primary}
        background={catalog.theme.background}
        backgroundMode={catalog.theme.mode}
      >
        <div style={{ textAlign: "center", padding: "3rem 1rem", maxWidth: 440 }}>
          <div style={{ fontSize: "2.4rem" }}>{catalog.availability === "temporarily_closed" ? "🔧" : "🔒"}</div>
          <h1 style={{ fontSize: "1.25rem", fontWeight: 800, color: "var(--text-primary)", marginTop: "0.6rem" }}>
            {catalog.availability === "temporarily_closed" ? "Temporarily closed" : "Shop unavailable"}
          </h1>
          <p style={{ fontSize: "0.85rem", color: "var(--text-secondary)", marginTop: "0.55rem", lineHeight: 1.65 }}>
            {catalog.availability === "temporarily_closed"
              ? `${catalog.businessName} is taking a short break. Please check back soon — the menu is still saved.`
              : "This shop isn't accepting orders right now. Nothing was lost — it will be back shortly."}
          </p>
          {catalog.contact.phone ? (
            <a className="btn-secondary" style={{ marginTop: "1.1rem", display: "inline-block" }} href={`tel:${catalog.contact.phone}`}>
              Call {catalog.businessName}
            </a>
          ) : null}
        </div>
      </ShopShell>
    );
  }

  const primary = catalog.theme.primary;
  const groups: { id: string; name: string; items: typeof items }[] = [];
  for (const c of catalog.categories) {
    const list = items.filter((i) => i.categoryId === c.id);
    if (list.length > 0) groups.push({ id: c.id, name: c.name, items: list });
  }
  const loose = items.filter((i) => !i.categoryId || !catalog.categories.some((c) => c.id === i.categoryId));
  if (loose.length > 0) groups.push({ id: "_all", name: catalog.categories.length ? "More" : "Our Products", items: loose });

  return (
    <ShopShell
      bare
      businessName={catalog.businessName}
      primary={catalog.theme.primary}
      background={catalog.theme.background}
      backgroundMode={catalog.theme.mode}
    >
      <link rel="manifest" href={`/api/shop/${catalog.slug}/manifest.webmanifest`} />

      {/* ── Hero: full-bleed cover fading into the page, logo tile + meta ── */}
      <div style={{ position: "relative" }}>
        <div
          aria-hidden="true"
          style={{
            height: "clamp(190px, 30vw, 300px)",
            position: "relative",
            overflow: "hidden",
            background: `radial-gradient(120% 140% at 50% 0%, ${primary}55 0%, transparent 70%)`,
            WebkitMaskImage: "linear-gradient(to bottom, #000 45%, transparent 100%)",
            maskImage: "linear-gradient(to bottom, #000 45%, transparent 100%)",
          }}
        >
          {catalog.about.coverImageUrl ? (
            <img src={catalog.about.coverImageUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
          ) : null}
        </div>
        <div style={{ maxWidth: 860, margin: "-62px auto 0", padding: "0 1.15rem", position: "relative" }}>
          <div style={{ display: "flex", alignItems: "flex-end", gap: "1rem", flexWrap: "wrap" }}>
            <div
              style={{
                width: 84,
                height: 84,
                borderRadius: 20,
                background: primary,
                color: "#fff",
                display: "grid",
                placeItems: "center",
                fontSize: "2rem",
                fontWeight: 800,
                border: "2px solid rgba(255,255,255,0.18)",
                boxShadow: `0 12px 34px ${primary}66`,
                flexShrink: 0,
              }}
            >
              {catalog.businessName.slice(0, 1).toUpperCase()}
            </div>
            <div style={{ minWidth: 0, flex: 1, paddingBottom: 4 }}>
              <h1 style={{ fontSize: "clamp(1.5rem, 4vw, 1.9rem)", fontWeight: 800, color: "var(--text-primary)", letterSpacing: "-0.02em", lineHeight: 1.15 }}>
                {catalog.businessName}
              </h1>
              {catalog.tagline ? <div style={{ fontSize: "0.86rem", color: "var(--text-secondary)", marginTop: 4 }}>{catalog.tagline}</div> : null}
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "0.9rem", flexWrap: "wrap", marginTop: "0.8rem", fontSize: "0.72rem", color: "var(--text-secondary)" }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontWeight: 700, color: "var(--text-primary)" }}>
              <span style={{ color: primary, letterSpacing: 1 }}>★★★★★</span> New
            </span>
            {(catalog.contact.city || catalog.contact.address) ? <span>📍 {catalog.contact.city || catalog.contact.address}</span> : null}
            <span style={{ color: "#22C55E", fontWeight: 700 }}>◔ Open now</span>
            {catalog.contact.phone ? (
              <a href={`tel:${catalog.contact.phone}`} style={{ color: "inherit", textDecoration: "none" }}>📞 {catalog.contact.phone}</a>
            ) : null}
          </div>

          {catalog.categories.length > 0 ? (
            <div className="shop-cat-scroll" style={{ marginTop: "1.2rem" }}>
              <div style={{ display: "flex", gap: "0.55rem", flexWrap: "wrap" }}>
                {catalog.categories.map((c) => {
                  const active = category === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setCategory(active ? null : c.id)}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 8,
                        padding: "0.35rem 0.9rem 0.35rem 0.4rem",
                        borderRadius: 999,
                        border: `1px solid ${active ? primary : "var(--border)"}`,
                        background: active ? `${primary}22` : "var(--bg-panel)",
                        color: "var(--text-primary)",
                        fontSize: "0.74rem",
                        fontWeight: 700,
                        cursor: "pointer",
                      }}
                    >
                      <span style={{ width: 24, height: 24, borderRadius: "50%", background: `${primary}33`, color: primary, display: "grid", placeItems: "center", fontSize: "0.6rem", fontWeight: 800 }}>
                        {c.name.slice(0, 1).toUpperCase()}
                      </span>
                      {c.name}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      </div>

      <div style={{ borderTop: "1px solid var(--border)", marginTop: "1.2rem" }} />

      <div style={{ maxWidth: 860, margin: "0 auto", padding: "1.6rem 1.15rem 6.5rem" }}>
        <h2 style={{ fontSize: "clamp(1.4rem, 3.5vw, 1.75rem)", fontWeight: 800, color: "var(--text-primary)", letterSpacing: "-0.02em" }}>
          Shop Our {catalog.niche ? catalog.niche.replace(/\b\w/g, (m) => m.toUpperCase()) : "Products"}
        </h2>
        {catalog.tagline ? <div style={{ fontSize: "0.85rem", color: "var(--text-secondary)", marginTop: 6 }}>{catalog.tagline}</div> : null}

        {groups.map((g) => (
          <section key={g.id} style={{ marginTop: "1.8rem" }}>
            <h3 style={{ fontSize: "1.25rem", fontWeight: 800, color: "var(--text-primary)" }}>{g.name}</h3>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(244px, 100%), 244px))", gap: "1rem", marginTop: "0.9rem" }}>
              {g.items.map((item) => {
                const line = cart.find((l) => l.productId === item.id);
                const off =
                  item.compareAtPrice && item.compareAtPrice > item.price
                    ? Math.round(((item.compareAtPrice - item.price) / item.compareAtPrice) * 100)
                    : 0;
                return (
                  <article
                    key={item.id}
                    id={item.id}
                    style={{
                      background: "var(--bg-panel)",
                      border: "1px solid var(--border)",
                      borderRadius: 20,
                      overflow: "hidden",
                      display: "flex",
                      flexDirection: "column",
                      opacity: item.isAvailable ? 1 : 0.55,
                      scrollMarginTop: "1rem",
                      boxShadow: "0 10px 30px rgba(0,0,0,0.25)",
                    }}
                  >
                    <div style={{ position: "relative", height: 243, background: `linear-gradient(135deg, ${primary}33, transparent)` }}>
                      {item.imageUrl ? (
                        <img src={item.imageUrl} alt={item.name} loading="lazy" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                      ) : (
                        <div style={{ height: "100%", display: "grid", placeItems: "center", fontSize: "2.4rem", fontWeight: 800, color: primary }}>
                          {item.name.slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      <div style={{ position: "absolute", top: 10, left: 10, display: "flex", flexDirection: "column", gap: 5, alignItems: "flex-start" }}>
                        {(item.badges ?? []).slice(0, 2).map((b) => (
                          <span key={b} style={{ background: primary, color: "#fff", fontSize: "0.58rem", fontWeight: 800, padding: "3px 9px", borderRadius: 999 }}>{b}</span>
                        ))}
                        {off > 0 ? (
                          <span style={{ background: "#16A34A", color: "#fff", fontSize: "0.58rem", fontWeight: 800, padding: "3px 9px", borderRadius: 999 }}>{off}% OFF</span>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        aria-label={`Share ${item.name}`}
                        onClick={() => void shareItem(item.id, item.name)}
                        style={{ position: "absolute", top: 10, right: 10, width: 32, height: 32, borderRadius: "50%", border: "none", background: "rgba(0,0,0,0.55)", color: "#fff", cursor: "pointer", fontSize: "0.85rem" }}
                      >
                        {copiedLink === item.id ? "✓" : "⤴"}
                      </button>
                    </div>
                    <div style={{ padding: "0.9rem 0.95rem 1rem", display: "flex", flexDirection: "column", gap: 6, flex: 1 }}>
                      <div style={{ fontSize: "0.95rem", fontWeight: 800, color: "var(--text-primary)", overflowWrap: "anywhere" }}>{item.name}</div>
                      {item.description ? (
                        <div style={{ fontSize: "0.74rem", color: "var(--text-secondary)", lineHeight: 1.5 }}>{item.description}</div>
                      ) : null}
                      {item.tags.length > 0 ? (
                        <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
                          {item.tags.map((t) => (
                            <span key={t} className="badge badge-neutral" style={{ fontSize: "0.56rem" }}>
                              {t === "veg" ? "🟢 veg" : t === "non-veg" ? "🔴 non-veg" : t}
                            </span>
                          ))}
                        </div>
                      ) : null}
                      <div
                        style={{
                          marginTop: "auto",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 8,
                          padding: "0.6rem 0.75rem",
                          borderRadius: 14,
                          background: "var(--bg-hover)",
                          border: "1px solid var(--border)",
                        }}
                      >
                        <div>
                          <div style={{ fontSize: "0.52rem", letterSpacing: "0.08em", fontWeight: 800, color: "var(--text-muted)" }}>REGULAR PRICE</div>
                          <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
                            <span style={{ fontSize: "1.2rem", fontWeight: 800, color: "var(--text-primary)" }}>₹{item.price.toLocaleString("en-IN")}</span>
                            {off > 0 ? (
                              <span style={{ fontSize: "0.62rem", color: "var(--text-muted)", textDecoration: "line-through" }}>
                                ₹{(item.compareAtPrice ?? 0).toLocaleString("en-IN")}
                              </span>
                            ) : null}
                          </div>
                        </div>
                        {line ? (
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <button type="button" aria-label="Remove one" className="btn-secondary" style={{ padding: 0, width: 32, height: 32 }} onClick={() => setQty(item.id, line.qty - 1)}>−</button>
                            <span style={{ fontSize: "0.85rem", fontWeight: 800, color: "var(--text-primary)" }}>{line.qty}</span>
                            <button type="button" aria-label="Add one" className="btn-secondary" style={{ padding: 0, width: 32, height: 32 }} onClick={() => addLine(item.id)}>+</button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={!item.isAvailable}
                            onClick={() => addLine(item.id)}
                            style={{ background: "none", border: "none", color: primary, fontWeight: 800, fontSize: "0.72rem", cursor: item.isAvailable ? "pointer" : "not-allowed", padding: "0.4rem 0.2rem" }}
                          >
                            {item.isAvailable ? (catalog.ordering.mode === "inquiry" ? "Enquire" : "Tap to add") : "Unavailable"}
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        ))}
        {items.length === 0 ? (
          <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", padding: "1.5rem 0" }}>The menu is being updated — check back soon.</div>
        ) : null}

        {/* About */}
        {catalog.about.story || catalog.about.highlights.length > 0 || catalog.about.videoUrl ? (
          <section style={{ borderTop: "1px solid var(--border)", marginTop: "2.4rem", paddingTop: "1.6rem" }}>
            {catalog.about.videoUrl ? (
              <video
                src={catalog.about.videoUrl}
                poster={catalog.about.coverImageUrl || undefined}
                controls
                playsInline
                preload="metadata"
                style={{ width: "100%", borderRadius: 16, marginBottom: "1rem", background: "#000", display: "block" }}
              />
            ) : null}
            <h3 style={{ fontSize: "0.95rem", fontWeight: 800, color: "var(--text-primary)" }}>About {catalog.businessName}</h3>
            {catalog.about.highlights.length > 0 ? (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: "0.7rem" }}>
                {catalog.about.highlights.map((h) => (
                  <span key={h} className="badge badge-accent" style={{ fontSize: "0.62rem" }}>✦ {h}</span>
                ))}
              </div>
            ) : null}
            {catalog.about.story ? (
              <p style={{ fontSize: "0.84rem", color: "var(--text-secondary)", lineHeight: 1.7, marginTop: "0.7rem" }}>{catalog.about.story}</p>
            ) : null}
          </section>
        ) : null}

        {/* Reviews */}
        <section style={{ borderTop: "1px solid var(--border)", marginTop: "2.2rem", paddingTop: "1.6rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "1rem", flexWrap: "wrap" }}>
            <div>
              <h3 style={{ fontSize: "1.45rem", fontWeight: 800, color: "var(--text-primary)" }}>Reviews</h3>
              <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 6, fontSize: "0.68rem", color: "var(--text-secondary)", fontWeight: 600 }}>
                <GoogleGIcon size={16} /> Reviews on <GoogleWordmark size={12} />
              </div>
            </div>
            <button
              type="button"
              onClick={() => setReviewOpen(true)}
              style={{ background: primary, color: "#fff", border: "none", borderRadius: 999, padding: "0.6rem 1.1rem", fontSize: "0.76rem", fontWeight: 800, cursor: "pointer" }}
            >
              ✎ Write a review
            </button>
          </div>
          <p style={{ fontSize: "0.84rem", color: "var(--text-secondary)", marginTop: "1.1rem" }}>
            Be the first to review {catalog.businessName}. Your feedback helps others choose with confidence.
          </p>
        </section>

        {/* Install + store info */}
        <section style={{ borderTop: "1px solid var(--border)", marginTop: "2rem", paddingTop: "1.6rem", textAlign: "center" }}>
          <button
            type="button"
            id="install-app-btn"
            onClick={() => void install()}
            style={{ background: primary, color: "#fff", border: "none", borderRadius: 999, padding: "0.7rem 1.5rem", fontSize: "0.82rem", fontWeight: 800, cursor: "pointer", boxShadow: `0 10px 26px ${primary}55` }}
          >
            ⤓ Install App
          </button>
          <div style={{ fontSize: "0.72rem", color: "var(--text-secondary)", marginTop: "1.2rem", lineHeight: 1.8 }}>
            {catalog.contact.address ? <div>📍 {catalog.contact.address}{catalog.contact.city ? `, ${catalog.contact.city}` : ""}</div> : null}
            <div>
              🚚 Delivery {catalog.delivery.enabled ? `₹${catalog.delivery.fee} (within ${catalog.delivery.radiusKm} km)` : "not available"} · Pickup available
            </div>
            <div>
              💳 {[
                catalog.payments.cod ? "Cash on delivery" : null,
                catalog.payments.upi ? "UPI" : null,
                catalog.payments.card ? "Card / Netbanking" : null,
                catalog.payments.links ? "Payment link" : null,
              ].filter(Boolean).join(" · ") || "Payment on delivery"}
            </div>
          </div>
          <div style={{ fontSize: "0.66rem", color: "var(--text-muted)", marginTop: "1rem" }}>© {new Date().getFullYear()} {catalog.businessName}</div>
        </section>
      </div>

      {/* Sticky install banner */}
      {!bannerHidden && !installState.installed && cart.length === 0 && !confirmed ? (
        <div
          style={{
            position: "fixed",
            left: "50%",
            transform: "translateX(-50%)",
            bottom: "calc(1rem + env(safe-area-inset-bottom, 0px))",
            width: "min(94vw, 404px)",
            display: "flex",
            alignItems: "center",
            gap: 12,
            padding: "0.7rem 0.8rem",
            background: "var(--bg-elevated)",
            border: "1px solid var(--border)",
            borderRadius: 20,
            boxShadow: "0 18px 50px rgba(0,0,0,0.5)",
            zIndex: 55,
          }}
        >
          <div style={{ width: 44, height: 44, borderRadius: 12, background: primary, color: "#fff", display: "grid", placeItems: "center", fontWeight: 800, fontSize: "1.1rem", flexShrink: 0 }}>
            {catalog.businessName.slice(0, 1).toUpperCase()}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: "0.8rem", fontWeight: 800, color: "var(--text-primary)" }}>Install {catalog.businessName}</div>
            <div style={{ fontSize: "0.68rem", color: "var(--text-secondary)", lineHeight: 1.35 }}>Add to your home screen for one-tap access.</div>
          </div>
          <button type="button" onClick={() => void install()} style={{ background: primary, color: "#fff", border: "none", borderRadius: 999, padding: "0.5rem 0.9rem", fontSize: "0.72rem", fontWeight: 800, cursor: "pointer", flexShrink: 0 }}>
            ⤓ Install App
          </button>
          <button type="button" aria-label="Dismiss" onClick={dismissBanner} style={{ width: 28, height: 28, borderRadius: "50%", border: "none", background: "var(--bg-hover)", color: "var(--text-secondary)", cursor: "pointer", flexShrink: 0 }}>
            ✕
          </button>
        </div>
      ) : null}

      {reviewOpen ? (
        <div
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setReviewOpen(false);
          }}
          style={{ position: "fixed", inset: 0, zIndex: 95, background: "rgba(2,6,23,0.72)", display: "grid", placeItems: "center", padding: "1rem", overflowY: "auto" }}
        >
          <GoogleReviewFlow businessName={catalog.businessName} reviewUrl={catalog.googleReviewUrl} onClose={() => setReviewOpen(false)} />
        </div>
      ) : null}

      {/* Floating cart bar */}
      {cart.length > 0 && !confirmed ? (
        <div
          style={{
            position: "fixed",
            left: "50%",
            transform: "translateX(-50%)",
            bottom: "calc(1.15rem + env(safe-area-inset-bottom, 0px))",
            width: "min(92vw, 560px)",
            display: "flex",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "0.65rem",
            padding: "0.75rem 1rem",
            background: "var(--bg-elevated)",
            border: "1px solid var(--border-accent)",
            borderRadius: "var(--radius-pill)",
            boxShadow: "0 18px 50px rgba(0,0,0,0.55)",
            zIndex: 60,
          }}
        >
          <span style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>
            {cart.reduce((n, l) => n + l.qty, 0)} item(s) · <strong style={{ color: "var(--text-primary)" }}>₹{cartTotal}</strong>
          </span>
          <div style={{ flex: 1 }} />
          <button type="button" id="view-cart-btn" className="btn-primary" style={{ fontSize: "0.76rem" }} onClick={() => setCheckoutOpen(true)}>
            Checkout →
          </button>
        </div>
      ) : null}

      {checkoutOpen ? (
        <CheckoutModal
          catalog={catalog}
          cart={cart}
          total={cartTotal}
          onClose={() => setCheckoutOpen(false)}
          onDone={(order) => {
            setConfirmed(order);
            setCheckoutOpen(false);
            setCart([]);
          }}
        />
      ) : null}

      {confirmed ? (
        <OrderConfirmedModal order={confirmed} catalog={catalog} onClose={() => setConfirmed(null)} onInstall={() => void install()} />
      ) : null}

      {iosHelp ? (
        <div style={{ position: "fixed", inset: 0, zIndex: 90, background: "rgba(0,0,0,0.8)", display: "grid", placeItems: "center", padding: "1rem" }} onClick={() => setIosHelp(false)}>
          <div className="card animate-fade-up" style={{ width: "min(92vw, 420px)", padding: "1.25rem" }} onClick={(e) => e.stopPropagation()}>
            <div style={{ fontSize: "0.95rem", fontWeight: 800, color: "var(--text-primary)" }}>Install {catalog.businessName}</div>
            <ol style={{ fontSize: "0.8rem", color: "var(--text-secondary)", lineHeight: 1.9, paddingLeft: "1.15rem", marginTop: "0.65rem" }}>
              <li>Tap the <strong>Share</strong> button in your browser</li>
              <li>Choose <strong>Add to Home Screen</strong></li>
              <li>Tap <strong>Add</strong> — the app icon appears on your home screen</li>
            </ol>
            <button type="button" className="btn-primary" style={{ marginTop: "0.9rem", width: "100%" }} onClick={() => setIosHelp(false)}>
              Got it
            </button>
          </div>
        </div>
      ) : null}
    </ShopShell>
  );
}

function ShopShell({
  businessName,
  primary,
  background,
  backgroundMode = "dark",
  bare = false,
  children,
}: {
  businessName: string;
  primary?: string;
  /** Owner's Appearance → BACKGROUND choice (CSS value). */
  background?: string;
  backgroundMode?: "dark" | "light";
  /** Full-bleed page: no header strip / width cap (the page lays itself out). */
  bare?: boolean;
  children: React.ReactNode;
}) {
  // Light canvases flip the shared CSS variables so cards/text stay readable
  // (same rule as the Store Studio preview — Image 2's light look).
  const lightVars =
    backgroundMode === "light"
      ? ({
          "--bg-base": "transparent",
          "--bg-panel": "rgba(255,255,255,0.78)",
          "--bg-elevated": "rgba(255,255,255,0.92)",
          "--bg-hover": "rgba(15,23,42,0.06)",
          "--border": "rgba(15,23,42,0.12)",
          "--border-accent": "rgba(15,23,42,0.2)",
          "--text-primary": "#1E293B",
          "--text-secondary": "#475569",
          "--text-muted": "#64748B",
          "--text-label": "#334155",
        } satisfies Record<string, string>)
      : {};

  return (
    <div
      className="shop-shell"
      style={{
        background: background ?? "var(--bg-base)",
        ...(lightVars as React.CSSProperties),
      }}
    >
      {bare ? children : <div style={{ maxWidth: 860, margin: "0 auto", padding: "1.35rem 1.15rem 4.5rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", marginBottom: "1.15rem" }}>
          <div style={{ width: 30, height: 30, borderRadius: 8, background: primary ?? "var(--accent)", display: "grid", placeItems: "center", color: "#fff", fontWeight: 800, fontSize: "0.8rem", flexShrink: 0 }}>
            {businessName.slice(0, 1).toUpperCase()}
          </div>
          <div style={{ fontSize: "0.85rem", fontWeight: 700, color: "var(--text-primary)", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{businessName}</div>
          <div style={{ flex: 1 }} />
          <span className="badge badge-neutral" style={{ fontSize: "0.58rem", flexShrink: 0 }}>SECURE CHECKOUT</span>
        </div>
        {children}
      </div>}
    </div>
  );
}

function CheckoutModal({
  catalog,
  cart,
  total,
  onClose,
  onDone,
}: {
  catalog: ShopCatalog;
  cart: CartLine[];
  total: number;
  onClose: () => void;
  onDone: (order: Record<string, unknown>) => void;
}) {
  const [form, setForm] = useState({
    name: "",
    phone: "",
    whatsapp: "",
    email: "",
    fulfillmentType: "delivery" as "delivery" | "pickup" | "dine_in",
    paymentMethod: (catalog.payments.cod ? "cod" : catalog.payments.upi ? "upi" : catalog.payments.card ? "card" : "link") as "cod" | "upi" | "link" | "card",
    address: "",
    notes: "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const deliveryFee = form.fulfillmentType === "delivery" ? catalog.delivery.fee : 0;

  /**
   * Checkout payment link (Store Studio → Payment): hosted gateway link when the
   * store configured one, else the UPI deep link. Only shared on WhatsApp /
   * shown for payment when it is a real pay link (not the shop fallback).
   */
  async function paymentLinkFor(amount: number): Promise<string | null> {
    try {
      const link = await createShopPaymentLink(catalog.slug, {
        amount,
        note: `${catalog.businessName} order`,
      });
      return link.method === "shop" ? null : link.url;
    } catch {
      return null;
    }
  }

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const res = await submitCheckout(catalog.slug, {
        items: cart.map((l) => ({ productId: l.productId, qty: l.qty })),
        customer: { name: form.name, phone: form.phone, whatsapp: form.whatsapp || undefined, email: form.email || undefined },
        fulfillmentType: form.fulfillmentType,
        paymentMethod: form.paymentMethod,
        address: form.fulfillmentType === "delivery" ? { line1: form.address, phone: form.phone } : undefined,
        notes: form.notes || undefined,
      });
      // Instant Cart + payment links: hand the buyer a pay link with the receipt.
      const wantsPayLink =
        catalog.ordering.mode === "instant" &&
        catalog.payments.links &&
        form.paymentMethod !== "cod";
      const paymentUrl = wantsPayLink ? await paymentLinkFor(total + deliveryFee) : null;
      onDone(paymentUrl ? { ...res.order, paymentUrl } : res.order);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Checkout failed.");
    } finally {
      setBusy(false);
    }
  }

  // Pre-filled WhatsApp order: item list, quantities, total and customer name (plan §4).
  // Instant Cart shares the payment link in the message; WhatsApp Inquiry sends
  // an enquiry instead (Sell / Inquiry ordering mode).
  async function orderOnWhatsApp() {
    const waPhone = catalog.contact.phone?.replace(/\D/g, "");
    if (!waPhone) return;
    const inquiry = catalog.ordering.mode === "inquiry";
    const grandTotal = total + deliveryFee;
    const paymentLink = !inquiry && catalog.payments.links ? await paymentLinkFor(grandTotal) : null;
    const lines = cart.map((l, i) => `${i + 1}. ${l.qty}x ${l.name} — ₹${l.price * l.qty}`);
    const text = [
      `Hi ${catalog.businessName}! I'd like to ${inquiry ? "enquire about" : "place an order"}:`,
      "",
      ...lines,
      deliveryFee > 0 ? `\nDelivery: ₹${deliveryFee}` : "",
      `Total: ₹${grandTotal}`,
      paymentLink ? `Pay ₹${grandTotal} here: ${paymentLink}` : "",
      "",
      `Name: ${form.name || "Guest"}`,
      form.whatsapp ? `WhatsApp: ${form.whatsapp}` : "",
      form.phone ? `Phone: ${form.phone}` : "",
      `Fulfillment: ${form.fulfillmentType === "dine_in" ? "Dine-in" : form.fulfillmentType === "pickup" ? "Pickup" : "Delivery"}`,
      form.fulfillmentType === "delivery" && form.address ? `Address: ${form.address}` : "",
      form.notes ? `Notes: ${form.notes}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    window.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(text)}`, "_blank");
  }

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 80, background: "rgba(0,0,0,0.82)", display: "grid", placeItems: "center", padding: "1rem" }} onClick={onClose}>
      <div className="card animate-fade-up" style={{ width: "min(94vw, 520px)", padding: "1.25rem", maxHeight: "90vh", overflow: "auto" }} onClick={(e) => e.stopPropagation()}>
        <div style={{ fontSize: "1.02rem", fontWeight: 800, color: "var(--text-primary)" }}>Checkout — {catalog.businessName}</div>

        <div style={{ margin: "0.85rem 0", fontSize: "0.78rem", color: "var(--text-secondary)" }}>
          {cart.map((l) => (
            <div key={l.productId} style={{ display: "flex", justifyContent: "space-between", gap: "0.55rem", padding: "0.28rem 0" }}>
              <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{l.qty}× {l.name}</span>
              <span style={{ color: "var(--text-primary)", fontWeight: 700, flexShrink: 0, whiteSpace: "nowrap" }}>₹{l.price * l.qty}</span>
            </div>
          ))}
          {deliveryFee > 0 ? (
            <div style={{ display: "flex", justifyContent: "space-between", padding: "0.28rem 0", borderTop: "1px solid var(--border)" }}>
              <span>Delivery</span>
              <span>₹{deliveryFee}</span>
            </div>
          ) : null}
          <div style={{ display: "flex", justifyContent: "space-between", padding: "0.45rem 0", borderTop: "1px solid var(--border)", fontWeight: 800, color: "var(--text-primary)" }}>
            <span>Total</span>
            <span>₹{total + deliveryFee}</span>
          </div>
        </div>

        <input className="input" placeholder="Your name *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <input className="input" style={{ marginTop: "0.55rem" }} placeholder="Phone (for order updates) *" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        <input
          className="input"
          style={{ marginTop: "0.55rem" }}
          placeholder="WhatsApp number (if different from phone)"
          aria-label="WhatsApp number"
          inputMode="tel"
          value={form.whatsapp}
          onChange={(e) => setForm({ ...form, whatsapp: e.target.value })}
        />
        <input className="input" style={{ marginTop: "0.55rem" }} placeholder="Email (optional)" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />

        <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.7rem", flexWrap: "wrap" }}>
          {(["delivery", "pickup", "dine_in"] as const).map((f) => (
            <button key={f} type="button" className={`badge ${form.fulfillmentType === f ? "badge-accent" : "badge-neutral"}`} style={{ border: "none", cursor: "pointer", fontSize: "0.68rem", padding: "0.45rem 0.85rem" }} onClick={() => setForm({ ...form, fulfillmentType: f })}>
              {f === "dine_in" ? "Dine-in" : f.charAt(0).toUpperCase() + f.slice(1)}
            </button>
          ))}
        </div>

        {form.fulfillmentType === "delivery" ? (
          <input className="input" style={{ marginTop: "0.7rem" }} placeholder="Delivery address *" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
        ) : null}

        <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.7rem", flexWrap: "wrap" }}>
          {(catalog.payments.cod ? ["cod"] : []).concat(catalog.payments.upi ? ["upi"] : []).concat(catalog.payments.card ? ["card"] : []).concat(catalog.payments.links ? ["link"] : []).map((p) => (
            <button key={p} type="button" className={`badge ${form.paymentMethod === p ? "badge-accent" : "badge-neutral"}`} style={{ border: "none", cursor: "pointer", fontSize: "0.68rem", padding: "0.45rem 0.85rem" }} onClick={() => setForm({ ...form, paymentMethod: p as typeof form.paymentMethod })}>
              {p === "cod" ? "Cash on delivery" : p === "upi" ? "UPI" : p === "card" ? "Card / Netbanking" : "Payment link"}
            </button>
          ))}
        </div>

        <input className="input" style={{ marginTop: "0.7rem" }} placeholder="Notes (optional)" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />

        {error ? <div style={{ fontSize: "0.75rem", color: "#F87171", marginTop: "0.6rem" }}>{error}</div> : null}

        <div style={{ display: "flex", gap: "0.6rem", marginTop: "0.95rem", flexWrap: "wrap" }}>
          <button type="button" className="btn-secondary" style={{ flex: "1 1 120px" }} onClick={onClose}>Back</button>
          <button
            type="button"
            id="place-order-btn"
            className="btn-primary"
            style={{ flex: "2 1 180px" }}
            disabled={busy || !form.name || !form.phone || (form.fulfillmentType === "delivery" && !form.address)}
            onClick={() => void submit()}
          >
            {busy ? "Placing order…" : `Place order · ₹${total + deliveryFee}`}
          </button>
        </div>

        {catalog.contact.phone && !busy ? (
          <button
            type="button"
            className="btn-secondary"
            style={{ marginTop: "0.6rem", width: "100%" }}
            disabled={!form.name || !form.phone || cart.length === 0}
            title={
              catalog.ordering.mode === "instant" && catalog.payments.links
                ? "Opens WhatsApp with your items, total, contact details and the payment link pre-filled"
                : "Opens WhatsApp with your items, quantities, total and contact details pre-filled"
            }
            onClick={() => void orderOnWhatsApp()}
          >
            {catalog.ordering.mode === "inquiry"
              ? "💬 Send this enquiry on WhatsApp"
              : catalog.payments.links
                ? "💬 Send order + payment link on WhatsApp"
                : "💬 Send this order on WhatsApp instead"}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function OrderConfirmedModal({
  order,
  catalog,
  onClose,
  onInstall,
}: {
  order: Record<string, unknown>;
  catalog: ShopCatalog;
  onClose: () => void;
  onInstall: () => void;
}) {
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 85, background: "rgba(0,0,0,0.85)", display: "grid", placeItems: "center", padding: "1rem" }} onClick={onClose}>
      <div className="card animate-fade-up" style={{ width: "min(92vw, 430px)", padding: "1.5rem", textAlign: "center" }} onClick={(e) => e.stopPropagation()}>
        <div style={{ fontSize: "2.6rem" }}>🎉</div>
        <div style={{ fontSize: "1.15rem", fontWeight: 800, color: "var(--text-primary)", marginTop: "0.55rem" }}>Order placed!</div>
        <div style={{ fontSize: "0.82rem", color: "var(--text-secondary)", marginTop: "0.45rem", lineHeight: 1.6 }}>
          {catalog.businessName} received your order and will confirm it shortly.
          {" "}<strong style={{ color: "var(--text-primary)" }}>Total ₹{String(order.total ?? "")}</strong> · {String(order.fulfillmentType ?? "")} · {String(order.paymentMethod ?? "").toUpperCase()}
        </div>
        {typeof order.paymentUrl === "string" && order.paymentUrl ? (
          <button
            type="button"
            className="btn-primary"
            style={{ marginTop: "1.1rem", width: "100%" }}
            onClick={() => window.open(String(order.paymentUrl), "_blank")}
          >
            💳 Pay ₹{String(order.total ?? "")} now
          </button>
        ) : null}
        <button type="button" className="btn-primary" style={{ marginTop: typeof order.paymentUrl === "string" && order.paymentUrl ? "0.6rem" : "1.1rem", width: "100%" }} onClick={onInstall}>
          📲 Install our app to track orders
        </button>
        <button type="button" className="btn-secondary" style={{ marginTop: "0.6rem", width: "100%" }} onClick={onClose}>
          Back to the menu
        </button>
      </div>
    </div>
  );
}
