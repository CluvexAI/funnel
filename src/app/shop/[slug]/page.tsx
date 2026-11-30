"use client";

// /shop/:slug — the public customer shop (CP-7): browse the menu, cart, checkout and
// install the shop app (PWA). Buyers never see orders, customers or business data.

import { visitorGet, visitorSet } from "@/lib/visitor/client";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { createShopPaymentLink, fetchShop, submitCheckout, submitInquiry } from "@/components/client-portals/api";
import type { ShopCatalog, ShopItem } from "@/lib/client-portals/shop";
import { shopLookVars, type ShopLook } from "@/lib/client-portals/shop-look";
import { shopAccentVars } from "@/lib/client-portals/theme-color";
import { DEFAULT_COVER_FILTER } from "@/lib/client-portals/default-cover";
import { STUDIO_READY_MSG, applyStudioDraft, isStudioDraftMessage, type StudioDraft } from "@/lib/client-portals/studio-draft";
import { isAndroidDevice, isIOSDevice, promptInstall, useInstallState } from "@/components/client-portals/pwa-install";
import { GoogleGIcon, GoogleReviewFlow, GoogleWordmark } from "@/components/client-portals/google-review-flow";

function cleanMojibake(text: string | null | undefined): string {
  if (!text) return "";
  return text
    .replace(/â€”|â€"|â€“|Ã¢â‚¬â€|—/g, "·")
    .replace(/â€¢/g, "•")
    .replace(/âœ…/g, "✅")
    .replace(/ðŸ” /g, "🔐")
    .replace(/Ã¢â‚¬â„¢/g, "'");
}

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


  // ?studio=1 → this page is the Live Preview inside Store Studio: it shows the owner's unpublished edits
  // (sent by the studio) and never places real orders, sends analytics or registers the app.
  const studio = useSearchParams().get("studio") === "1";
  const [savedCatalog, setCatalog] = useState<ShopCatalog | null>(null);
  const [studioDraft, setStudioDraft] = useState<StudioDraft | null>(null);
  const catalog = useMemo(() => (savedCatalog && studioDraft ? applyStudioDraft(savedCatalog, studioDraft) : savedCatalog), [savedCatalog, studioDraft]);
  const [notFound, setNotFound] = useState<string | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [category, setCategory] = useState<string | null>(null);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  // Inquiry mode: the product whose enquiry form is open.
  const [inquiryItem, setInquiryItem] = useState<ShopItem | null>(null);
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [iosHelp, setIosHelp] = useState(false);
  // Pay what you want: the product the buyer is choosing an amount for.
  const [pwywItem, setPwywItem] = useState<ShopItem | null>(null);
  // Inside the Store Studio preview there is no install: the owner is told to use the live shop.
  const [previewHelp, setPreviewHelp] = useState(false);
  const [confirmed, setConfirmed] = useState<Record<string, unknown> | null>(null);
  const installPromptSeen = useRef(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [bannerHidden, setBannerHidden] = useState(false);
  const [copiedLink, setCopiedLink] = useState<string | null>(null);
  const installState = useInstallState();

  useEffect(() => {
    // Dismissal is remembered on the server (per anonymous visitor), not in the browser.
    let alive = true;
    void visitorGet(`banner:install:${slug}`, `shop-install-banner-${slug}`).then((v) => { if (alive && v === "1") setBannerHidden(true); });
    return () => { alive = false; };
  }, [slug]);

  function dismissBanner() {
    setBannerHidden(true);
    void visitorSet(`banner:install:${slug}`, "1");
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

  // Live Preview: receive the studio's unpublished edits, and tell it we're ready (also after a reload).
  useEffect(() => {
    if (!studio) return;
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.source !== window.parent) return;
      if (isStudioDraftMessage(e.data)) setStudioDraft(e.data.draft);
    };
    window.addEventListener("message", onMessage);
    window.parent?.postMessage({ type: STUDIO_READY_MSG }, window.location.origin);
    return () => window.removeEventListener("message", onMessage);
  }, [studio]);

  useEffect(() => {
    if (studio || !slug || typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      // updateViaCache:"none" + update(): every visit re-checks the worker, so a fixed version reaches installed apps
      // right away instead of after the browser's own (up to 24 h) update interval.
      .register(`/api/shop/${slug}/sw.js`, { scope: `/shop/${slug}/`, updateViaCache: "none" })
      .then((reg) => reg.update())
      .catch(() => undefined);
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e as BeforeInstallPromptEvent);
      installPromptSeen.current = true;
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, [slug, studio]);

  const items = useMemo(() => {
    if (!catalog) return [];
    return category ? catalog.items.filter((i) => i.categoryId === category) : catalog.items;
  }, [catalog, category]);

  const cartTotal = cart.reduce((sum, l) => sum + l.price * l.qty, 0);

  function addLine(productId: string, amount?: number) {
    if (!catalog) return;
    const item = catalog.items.find((i) => i.id === productId);
    if (!item) return;
    setCart((c) => {
      const existing = c.find((l) => l.productId === productId);
      // Pay what you want: choosing an amount again changes the price of the line; "+" on the line only adds one more at that price.
      const chosen = item.pwyw && amount !== undefined ? amount : null;
      return existing
        ? c.map((l) => (l.productId === productId ? { ...l, qty: chosen !== null ? l.qty : l.qty + 1, price: chosen ?? l.price } : l))
        : [...c, { productId, name: item.name, price: chosen ?? item.price, qty: 1 }];
    });
  }

  function setQty(productId: string, qty: number) {
    setCart((c) => (qty <= 0 ? c.filter((l) => l.productId !== productId) : c.map((l) => (l.productId === productId ? { ...l, qty } : l))));
  }

  async function install() {
    if (studio) { setPreviewHelp(true); return; } // a preview frame cannot install an app
    // Install funnel analytics (plan §4) — fire and forget.
    const track = (event: string) =>
      studio ? undefined : void fetch("/api/app-events", {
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
        look={catalog.look ?? null}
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
      look={catalog.look ?? null}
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
          ) : catalog.about.coverFallbackUrl ? (
            // No cover of their own yet: a photo that fits the business type, darkened so the title reads.
            // eslint-disable-next-line @next/next/no-img-element -- remote stock photo
            <img src={catalog.about.coverFallbackUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block", filter: DEFAULT_COVER_FILTER }} />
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
                {cleanMojibake(catalog.businessName)}
              </h1>
              {catalog.tagline ? <div style={{ fontSize: "0.86rem", color: "var(--text-secondary)", marginTop: 4 }}>{cleanMojibake(catalog.tagline)}</div> : null}
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "0.9rem", flexWrap: "wrap", marginTop: "0.8rem", fontSize: "0.72rem", color: "var(--text-secondary)" }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontWeight: 700, color: "var(--text-primary)" }}>
              <span style={{ color: primary, letterSpacing: 1 }}>★★★★★</span> New
            </span>
            {(catalog.contact.city || catalog.contact.address) ? <span>📍 {cleanMojibake(catalog.contact.city || catalog.contact.address)}</span> : null}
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
                  const catIcon = (c as { icon?: string | null })?.icon;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setCategory(active ? null : c.id)}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 8,
                        padding: catIcon ? "0.35rem 0.9rem 0.35rem 0.5rem" : "0.45rem 1rem",
                        borderRadius: 999,
                        border: `1px solid ${active ? primary : "var(--border)"}`,
                        background: active ? `${primary}22` : "var(--bg-panel)",
                        color: "var(--text-primary)",
                        fontSize: "0.74rem",
                        fontWeight: 700,
                        cursor: "pointer",
                      }}
                    >
                      {catIcon ? (
                        <span style={{ fontSize: "0.85rem" }}>{catIcon}</span>
                      ) : null}
                      {cleanMojibake(c.name)}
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
        <h2 style={{ fontSize: "clamp(1.4rem, 3.5vw, 1.75rem)", fontWeight: 700, color: "var(--text-primary)", letterSpacing: "-0.01em", fontFamily: "'Playfair Display', Georgia, serif" }}>
          Shop Our {cleanMojibake(catalog.niche ? catalog.niche.replace(/\b\w/g, (m) => m.toUpperCase()) : "Products")}
        </h2>
        {catalog.tagline ? <div style={{ fontSize: "0.85rem", color: "var(--text-secondary)", marginTop: 6 }}>{cleanMojibake(catalog.tagline)}</div> : null}

        {groups.map((g) => (
          <section key={g.id} style={{ marginTop: "1.8rem" }}>
            <h3 style={{ fontSize: "1.35rem", fontWeight: 700, color: "var(--text-primary)", fontFamily: "'Playfair Display', Georgia, serif" }}>{cleanMojibake(g.name)}</h3>
            <div className="shop-grid" style={{ marginTop: "0.9rem" }}>
              {g.items.map((item) => {
                const line = cart.find((l) => l.productId === item.id);
                const off =
                  !item.pwyw && item.compareAtPrice && item.compareAtPrice > item.price
                    ? Math.round(((item.compareAtPrice - item.price) / item.compareAtPrice) * 100)
                    : 0;
                return (
                  <article
                    key={item.id}
                    id={item.id}
                    className="shop-card"
                    style={{
                      background: "var(--bg-panel)",
                      border: "var(--shop-card-border, 1px solid var(--border))",
                      borderRadius: "var(--shop-radius, 20px)",
                      backdropFilter: "var(--shop-blur, none)",
                      overflow: "hidden",
                      display: "flex",
                      flexDirection: "column",
                      opacity: item.isAvailable ? 1 : 0.55,
                      scrollMarginTop: "1rem",
                      boxShadow: "var(--shop-shadow, 0 10px 30px rgba(0,0,0,0.25))",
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
                        {(item.badges ?? []).map((b) => (
                          <span
                            key={b}
                            style={{
                              background: b === "bestseller" ? "#EA580C" : b === "chefs_pick" ? "#D97706" : primary,
                              color: "#fff",
                              fontSize: "0.6rem",
                              fontWeight: 800,
                              padding: "3px 8px",
                              borderRadius: 6,
                              boxShadow: "0 2px 6px rgba(0,0,0,0.3)",
                            }}
                          >
                            {b === "bestseller" ? "Bestseller" : b === "chefs_pick" ? "Chef's pick" : b}
                          </span>
                        ))}
                        {off > 0 ? (
                          <span
                            style={{
                              background: "#10B981",
                              color: "#fff",
                              fontSize: "0.6rem",
                              fontWeight: 800,
                              padding: "3px 8px",
                              borderRadius: 6,
                              boxShadow: "0 2px 6px rgba(0,0,0,0.3)",
                            }}
                          >
                            {off}% OFF
                          </span>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        aria-label={`Share ${item.name}`}
                        onClick={() => void shareItem(item.id, item.name)}
                        style={{ position: "absolute", top: 10, right: 10, width: 32, height: 32, borderRadius: "50%", border: "none", background: "rgba(0,0,0,0.55)", color: "#fff", cursor: "pointer", fontSize: "0.85rem", display: "grid", placeItems: "center" }}
                      >
                        {copiedLink === item.id ? "✓" : "⤴"}
                      </button>
                    </div>
                    <div style={{ padding: "0.9rem 0.95rem 1rem", display: "flex", flexDirection: "column", gap: 6, flex: 1 }}>
                      <div
                        style={{
                          fontSize: "calc(0.95rem * var(--shop-type, 1))",
                          fontWeight: 800,
                          color: "var(--text-primary)",
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                        title={item.name}
                      >
                        {cleanMojibake(item.name)}
                      </div>
                      {item.description ? (
                        <div
                          style={{
                            fontSize: "calc(0.74rem * var(--shop-type, 1))",
                            color: "var(--text-secondary)",
                            lineHeight: 1.45,
                            display: "-webkit-box",
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: "vertical",
                            overflow: "hidden",
                          }}
                        >
                          {cleanMojibake(item.description)}
                        </div>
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

                      {/* Boxed Price Block (Target Design Image 1 & 8) */}
                      <div
                        style={{
                          marginTop: "auto",
                          background: "var(--bg-hover, rgba(255,255,255,0.06))",
                          border: "1px solid var(--border)",
                          borderRadius: 14,
                          padding: "0.6rem 0.8rem",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 8,
                        }}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div
                            style={{
                              fontSize: "0.55rem",
                              color: "var(--text-muted)",
                              textTransform: "uppercase",
                              fontWeight: 700,
                              letterSpacing: "0.07em",
                            }}
                          >
                            {item.pwyw ? "Pay what you want" : "Regular price"}
                          </div>
                          <div style={{ display: "flex", alignItems: "baseline", gap: 6, marginTop: 1 }}>
                            <span style={{ fontSize: "1.15rem", fontWeight: 800, color: "var(--text-primary)" }}>
                              {item.pwyw ? `₹${item.pwyw.min.toLocaleString("en-IN")} – ₹${item.pwyw.max.toLocaleString("en-IN")}` : `₹${item.price.toLocaleString("en-IN")}`}
                            </span>
                          </div>
                          {off > 0 ? (
                            <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", textDecoration: "line-through" }}>
                              ₹{(item.compareAtPrice ?? 0).toLocaleString("en-IN")}
                            </div>
                          ) : null}
                        </div>

                        {line ? (
                          <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "0.25rem", borderRadius: 999, background: "var(--bg-panel)", border: "1px solid var(--border)" }}>
                            <button type="button" aria-label="Remove one" style={{ width: 28, height: 28, borderRadius: "50%", border: "none", background: primary, color: "#fff", cursor: "pointer", fontWeight: 800, fontSize: "1rem" }} onClick={() => setQty(item.id, line.qty - 1)}>−</button>
                            <span style={{ fontSize: "0.82rem", fontWeight: 800, color: "var(--text-primary)", minWidth: 16, textAlign: "center" }}>{line.qty}</span>
                            <button type="button" aria-label="Add one" style={{ width: 28, height: 28, borderRadius: "50%", border: "none", background: primary, color: "#fff", cursor: "pointer", fontWeight: 800, fontSize: "1rem" }} onClick={() => addLine(item.id)}>+</button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={!item.isAvailable}
                            onClick={() => {
                              // Pay what you want: ask for an amount first (an enquiry has no price, so it goes straight to the form).
                              if (item.pwyw && catalog.ordering.mode !== "inquiry") {
                                setPwywItem(item);
                                return;
                              }
                              // An Online Store in Sell mode: Tap to Order adds the product and opens the checkout form (delivery or pick-up
                              // details). It never jumps to WhatsApp before the customer has confirmed their details.
                              if (catalog.whatsappStore && catalog.ordering.mode === "instant") {
                                addLine(item.id);
                                setCheckoutOpen(true);
                                return;
                              }
                              if (catalog.ordering.mode === "instant" && catalog.ordering.whatsappOneTap && catalog.contact.phone) {
                                const text = `Hi, I would like to order: ${item.name} (₹${item.price.toLocaleString("en-IN")})`;
                                const phoneNum = catalog.contact.phone.replace(/[^0-9]/g, "");
                                window.open(`https://wa.me/${phoneNum}?text=${encodeURIComponent(text)}`, "_blank");
                                return;
                              }
                              if (catalog.ordering.mode === "inquiry") {
                                setInquiryItem(item);
                              } else {
                                addLine(item.id);
                              }
                            }}
                            style={{
                              background: primary,
                              color: "#FFFFFF",
                              border: "none",
                              borderRadius: 12,
                              padding: "0.45rem 0.9rem",
                              fontSize: "0.76rem",
                              fontWeight: 700,
                              cursor: item.isAvailable ? "pointer" : "not-allowed",
                              opacity: item.isAvailable ? 1 : 0.5,
                              whiteSpace: "nowrap",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 5,
                              boxShadow: `0 3px 10px ${primary}44`,
                            }}
                          >
                            {/* The label follows the store mode (Sell → "Tap to Order", Inquiry → the inquiry button), never the product type. */}
                            {!item.isAvailable
                              ? "Unavailable"
                              : catalog.ordering.mode === "inquiry"
                                ? catalog.inquiry.buttonLabel || "Enquire"
                                : "Tap to Order"}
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
          {catalog.install?.showButton !== false ? (
          <button
            type="button"
            id="install-app-btn"
            onClick={() => void install()}
            style={{ background: primary, color: "#fff", border: "none", borderRadius: 999, padding: "0.7rem 1.5rem", fontSize: "0.82rem", fontWeight: 800, cursor: "pointer", boxShadow: `0 10px 26px ${primary}55` }}
          >
            ⤓ Install App
          </button>
          ) : null}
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
      {!bannerHidden && catalog.install?.showButton !== false && !installState.installed && cart.length === 0 && !confirmed ? (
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
        // An Online Store in Sell mode has its own short checkout form; the order goes to the owner on WhatsApp, with the payment link.
        catalog.whatsappStore && catalog.ordering.mode === "instant" ? (
          <WhatsAppCheckoutSheet
            preview={studio}
            catalog={catalog}
            cart={cart}
            total={cartTotal}
            primary={primary}
            onClose={() => setCheckoutOpen(false)}
            onDone={(order) => {
              setConfirmed(order);
              setCheckoutOpen(false);
              setCart([]);
            }}
          />
        ) : (
          <CheckoutModal
            preview={studio}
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
        )
      ) : null}

      {inquiryItem ? <InquiryModal preview={studio} catalog={catalog} item={inquiryItem} onClose={() => setInquiryItem(null)} /> : null}

      {confirmed ? (
        catalog.whatsappStore && typeof confirmed.whatsappText === "string" ? (
          <WhatsAppOrderSent order={confirmed} catalog={catalog} primary={primary} onClose={() => setConfirmed(null)} />
        ) : (
          <OrderConfirmedModal order={confirmed} catalog={catalog} onClose={() => setConfirmed(null)} onInstall={() => void install()} />
        )
      ) : null}

      {pwywItem && pwywItem.pwyw ? (
        <PwywAmountModal
          item={pwywItem}
          primary={primary}
          onClose={() => setPwywItem(null)}
          onConfirm={(amount) => {
            const item = pwywItem;
            setPwywItem(null);
            if (catalog.whatsappStore) {
              addLine(item.id, amount);
              setCheckoutOpen(true); // the chosen amount goes to the checkout form
              return;
            }
            if (catalog.ordering.whatsappOneTap && catalog.contact.phone) {
              const text = `Hi, I would like to order: ${item.name} (₹${amount.toLocaleString("en-IN")})`;
              const phoneNum = catalog.contact.phone.replace(/[^0-9]/g, "");
              window.open(`https://wa.me/${phoneNum}?text=${encodeURIComponent(text)}`, "_blank");
              return;
            }
            addLine(item.id, amount);
          }}
        />
      ) : null}

      {iosHelp ? (
        // The browser's own install dialog was not available, so say how to install on THIS device (iPhone, Android or computer).
        <div style={{ position: "fixed", inset: 0, zIndex: 90, background: "rgba(0,0,0,0.8)", display: "grid", placeItems: "center", padding: "1rem" }} onClick={() => setIosHelp(false)}>
          <div className="card animate-fade-up" style={{ width: "min(92vw, 420px)", padding: "1.25rem" }} onClick={(e) => e.stopPropagation()}>
            <div style={{ fontSize: "0.95rem", fontWeight: 800, color: "var(--text-primary)" }}>Install {catalog.businessName}</div>
            <ol style={{ fontSize: "0.8rem", color: "var(--text-secondary)", lineHeight: 1.9, paddingLeft: "1.15rem", marginTop: "0.65rem" }}>
              {isIOSDevice() ? (
                <>
                  <li>Tap the <strong>Share</strong> button in Safari</li>
                  <li>Choose <strong>Add to Home Screen</strong></li>
                  <li>Tap <strong>Add</strong>: the app icon appears on your home screen</li>
                </>
              ) : isAndroidDevice() ? (
                <>
                  <li>Tap the <strong>⋮</strong> menu in Chrome</li>
                  <li>Choose <strong>Install app</strong> (or <strong>Add to Home screen</strong>)</li>
                  <li>Tap <strong>Install</strong></li>
                </>
              ) : (
                <>
                  <li>Click the <strong>install icon</strong> at the right end of the address bar</li>
                  <li>Or open the browser menu (<strong>⋮</strong>) and choose <strong>Install app</strong> / <strong>Install page as app</strong></li>
                  <li>Click <strong>Install</strong>: the app opens in its own window</li>
                </>
              )}
            </ol>
            {!isIOSDevice() && !isAndroidDevice() ? <p style={{ fontSize: "0.72rem", color: "var(--text-muted)", margin: "0.4rem 0 0" }}>No install option? Open this page in Chrome or Edge: Firefox on a computer can&apos;t install apps.</p> : null}
            <button type="button" className="btn-primary" style={{ marginTop: "0.9rem", width: "100%" }} onClick={() => setIosHelp(false)}>
              Got it
            </button>
          </div>
        </div>
      ) : null}

      {previewHelp ? (
        <div style={{ position: "fixed", inset: 0, zIndex: 90, background: "rgba(0,0,0,0.8)", display: "grid", placeItems: "center", padding: "1rem" }} onClick={() => setPreviewHelp(false)}>
          <div className="card animate-fade-up" style={{ width: "min(92vw, 420px)", padding: "1.25rem" }} onClick={(e) => e.stopPropagation()}>
            <div style={{ fontSize: "0.95rem", fontWeight: 800, color: "var(--text-primary)" }}>Install works on your live shop</div>
            <p style={{ fontSize: "0.8rem", color: "var(--text-secondary)", lineHeight: 1.6, margin: "0.6rem 0 0" }}>
              This is only a preview, and a preview can&apos;t install an app. Open your live shop in Chrome or Edge (or on your phone), then tap <strong>Install App</strong> there.
            </p>
            <a href={`/shop/${slug}`} target="_blank" rel="noreferrer" className="btn-primary" style={{ marginTop: "0.9rem", width: "100%", display: "block", textAlign: "center", textDecoration: "none" }} onClick={() => setPreviewHelp(false)}>
              Open live shop ↗
            </a>
            <button type="button" className="btn-secondary" style={{ marginTop: "0.5rem", width: "100%" }} onClick={() => setPreviewHelp(false)}>
              Close
            </button>
          </div>
        </div>
      ) : null}
    </ShopShell>
  );
}

/** Pay what you want: the buyer types the amount they will pay, between the minimum and maximum the seller set. */
function PwywAmountModal({ item, primary, onConfirm, onClose }: { item: ShopItem; primary: string; onConfirm: (amount: number) => void; onClose: () => void }) {
  const range = item.pwyw!;
  const start = item.price >= range.min && item.price <= range.max ? item.price : range.min;
  const [value, setValue] = useState(String(start));
  const amount = Number(value);
  const valid = Number.isFinite(amount) && amount >= range.min && amount <= range.max;
  const fmt = (n: number) => `₹${n.toLocaleString("en-IN")}`;
  return (
    <div role="dialog" aria-modal="true" aria-label={`Choose your price for ${item.name}`} style={{ position: "fixed", inset: 0, zIndex: 90, background: "rgba(0,0,0,0.8)", display: "grid", placeItems: "center", padding: "1rem" }} onClick={onClose}>
      <form className="card animate-fade-up" style={{ width: "min(92vw, 400px)", padding: "1.25rem" }} onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); if (valid) onConfirm(amount); }}>
        <div style={{ fontSize: "0.95rem", fontWeight: 800, color: "var(--text-primary)" }}>Pay what you want</div>
        <div style={{ fontSize: "0.8rem", color: "var(--text-secondary)", marginTop: 4 }}>{item.name}: choose any amount from {fmt(range.min)} to {fmt(range.max)}.</div>
        <label style={{ display: "block", marginTop: "0.9rem", fontSize: "0.7rem", fontWeight: 700, color: "var(--text-muted)", letterSpacing: "0.06em" }}>YOUR PRICE (₹)</label>
        <input className="input" inputMode="numeric" autoFocus value={value} onChange={(e) => setValue(e.target.value.replace(/\D/g, ""))} style={{ marginTop: 4, fontSize: "1.1rem", fontWeight: 800 }} aria-invalid={!valid} />
        <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
          {[range.min, Math.round((range.min + range.max) / 2), range.max].map((n, i) => (
            <button key={i} type="button" className="btn-secondary" style={{ flex: 1, fontSize: "0.74rem" }} onClick={() => setValue(String(n))}>{fmt(n)}</button>
          ))}
        </div>
        {!valid ? <div role="alert" style={{ fontSize: "0.72rem", color: "#F87171", marginTop: 8 }}>Enter an amount between {fmt(range.min)} and {fmt(range.max)}.</div> : null}
        <button type="submit" disabled={!valid} style={{ marginTop: "0.9rem", width: "100%", background: primary, color: "#fff", border: "none", borderRadius: 12, padding: "0.65rem 1rem", fontSize: "0.85rem", fontWeight: 800, cursor: valid ? "pointer" : "not-allowed", opacity: valid ? 1 : 0.5 }}>
          Continue with {valid ? fmt(amount) : "your price"}
        </button>
        <button type="button" className="btn-secondary" style={{ marginTop: 8, width: "100%" }} onClick={onClose}>Cancel</button>
      </form>
    </div>
  );
}

function ShopShell({
  businessName,
  primary,
  background,
  backgroundMode = "dark",
  look = null,
  bare = false,
  children,
}: {
  businessName: string;
  primary?: string;
  /** The owner's Appearance look (palette colours, finish, fonts, layout) — null = the shop's standard design. */
  look?: ShopLook | null;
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
      className={`shop-shell${look ? " shop-look" : ""}${look?.layout.bigFirst ? " shop-bigfirst" : ""}`}
      style={{
        background: background ?? "var(--bg-base)",
        ...(lightVars as React.CSSProperties),
        // The Appearance look (text/surface/border colours, fonts, card + grid style) — after lightVars so it wins.
        ...(look ? (shopLookVars(look) as React.CSSProperties) : {}),
        ...(look ? { fontFamily: look.bodyStack } : {}),
        // The store's own theme colour drives every primary button in the shop (Checkout, Place order, Send enquiry …).
        ...(shopAccentVars(primary) as React.CSSProperties),
      }}
    >
      {look ? (
        <>
          {look.fontsHref ? <link rel="stylesheet" href={look.fontsHref} precedence="default" /> : null}
          <style>{LOOK_CSS}</style>
        </>
      ) : null}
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

/** Layout + font rules for an Appearance look. Scoped to .shop-look so stores without one are untouched. */
const LOOK_CSS = `
.shop-look .shop-grid{gap:var(--shop-gap,16px);grid-template-columns:repeat(auto-fill,minmax(min(244px,100%),244px))}
.shop-look .shop-card{width:100%;max-width:244px}
.shop-look .shop-card img{width:100%;height:100%;object-fit:cover;display:block}
.shop-look h1,.shop-look h2,.shop-look h3{font-family:var(--shop-heading,inherit)}
`;

const PREVIEW_NOTE = "Preview only — ordering is switched off while you edit your store. Buyers can order on the live shop.";

function CheckoutModal({
  preview = false,
  catalog,
  cart,
  total,
  onClose,
  onDone,
}: {
  /** Store Studio Live Preview: never create orders, payment links or WhatsApp messages. */
  preview?: boolean;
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
    if (preview) return null;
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
    if (preview) {
      setError(PREVIEW_NOTE);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await submitCheckout(catalog.slug, {
        items: cart.map((l) => ({ productId: l.productId, qty: l.qty, amount: l.price })), // the server only uses `amount` for pay-what-you-want items, and checks it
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
      const receipt: Record<string, unknown> = paymentUrl ? { ...res.order, paymentUrl } : { ...res.order };
      // An Online Store has no inbox behind it: the order reaches the owner on WhatsApp. It opens at once, and the confirmation keeps a button
      // in case the browser blocked the new tab.
      const waTo = catalog.contact.phone?.replace(/\D/g, "");
      if (catalog.whatsappStore && waTo) {
        const text = orderText(paymentUrl);
        receipt.whatsappText = text;
        receipt.whatsappTo = waTo;
        window.open(`https://wa.me/${waTo}?text=${encodeURIComponent(text)}`, "_blank");
      }
      onDone(receipt);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Checkout failed.");
    } finally {
      setBusy(false);
    }
  }

  // Pre-filled WhatsApp order: item list, quantities, total and customer name (plan §4).
  // Instant Cart shares the payment link in the message; WhatsApp Inquiry sends
  // an enquiry instead (Sell / Inquiry ordering mode).
  /** The WhatsApp message for this cart: items, total, the buyer's details and (when there is one) the payment link. */
  function orderText(paymentLink: string | null): string {
    const inquiry = catalog.ordering.mode === "inquiry";
    const grandTotal = total + deliveryFee;
    const lines = cart.map((l, i) => `${i + 1}. ${l.qty}x ${l.name} — ₹${l.price * l.qty}`);
    return [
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
  }

  async function orderOnWhatsApp() {
    if (preview) {
      setError(PREVIEW_NOTE);
      return;
    }
    const waPhone = catalog.contact.phone?.replace(/\D/g, "");
    if (!waPhone) return;
    const inquiry = catalog.ordering.mode === "inquiry";
    const paymentLink = !inquiry && catalog.payments.links ? await paymentLinkFor(total + deliveryFee) : null;
    window.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(orderText(paymentLink))}`, "_blank");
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

// ─── Online Store (WhatsApp shop): Sell checkout and "Order sent" ────────────────────────────────────────

/** The store's payment link for an amount: the gateway's hosted link (https) or a UPI deep link (upi://, opens a UPI app); null when it has neither. */
async function storePaymentLink(catalog: ShopCatalog, amount: number): Promise<{ url: string; method: string } | null> {
  try {
    const link = await createShopPaymentLink(catalog.slug, { amount, note: `${catalog.businessName} order` });
    return link.method === "shop" ? null : { url: link.url, method: link.method };
  } catch {
    return null;
  }
}

const sheetField: React.CSSProperties = { width: "100%", boxSizing: "border-box", padding: "0.8rem 0.95rem", borderRadius: 14, border: "1px solid var(--border)", background: "var(--bg-hover)", color: "var(--text-primary)", fontSize: "0.9rem" };
const sheetLabel: React.CSSProperties = { display: "block", fontSize: "0.78rem", fontWeight: 700, color: "var(--text-secondary)", margin: "0.95rem 0 0.35rem" };

/**
 * Sell checkout of an Online Store: delivery or pick-up, name, phone, address, notes. "Place order" saves the order, makes the payment
 * link for its total and opens WhatsApp to the owner with the order and the link filled in. There is no payment-method choice: the link is the payment.
 */
function WhatsAppCheckoutSheet({ preview, catalog, cart, total, primary, onClose, onDone }: {
  preview: boolean; catalog: ShopCatalog; cart: CartLine[]; total: number; primary: string; onClose: () => void; onDone: (order: Record<string, unknown>) => void;
}) {
  const canDeliver = catalog.delivery.enabled;
  const [form, setForm] = useState({ name: "", phone: "", fulfillment: (canDeliver ? "delivery" : "pickup") as "delivery" | "pickup", address: "", pickupTime: "", notes: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fee = form.fulfillment === "delivery" ? catalog.delivery.fee : 0;
  const valid = form.name.trim() !== "" && form.phone.replace(/\D/g, "").length >= 7 && (form.fulfillment !== "delivery" || form.address.trim() !== "");
  const waTo = catalog.contact.phone?.replace(/\D/g, "") ?? "";

  async function placeOrder() {
    if (preview) { setError(PREVIEW_NOTE); return; }
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      // 1. Save the order: the server prices it (and adds the delivery fee), so its total is the one to pay.
      const res = await submitCheckout(catalog.slug, {
        items: cart.map((l) => ({ productId: l.productId, qty: l.qty, amount: l.price })),
        customer: { name: form.name.trim(), phone: form.phone.trim() },
        fulfillmentType: form.fulfillment,
        paymentMethod: "link",
        address: form.fulfillment === "delivery" ? { line1: form.address.trim(), phone: form.phone.trim() } : undefined,
        notes: [form.fulfillment === "pickup" && form.pickupTime.trim() ? `Pick-up time: ${form.pickupTime.trim()}` : "", form.notes.trim()].filter(Boolean).join("\n") || undefined,
      });
      const grand = Number(res.order.total) || total + fee;
      const deliveryCharged = Number(res.order.deliveryFee) || 0;
      // 2. Payment: whatever the owner set up under Store Studio → Payment. The gateway's link (https, clickable in WhatsApp), the UPI ID,
      //    the QR code image and the payment note all go with the order; a UPI deep link is kept for the confirmation screen's "Pay with UPI app".
      const found = catalog.payments.links ? await storePaymentLink(catalog, grand) : null;
      const payLink = found && found.method !== "upi" ? found.url : null;
      const upiLink = found && found.method === "upi" ? found.url : null;
      const upiId = catalog.payments.upi ? catalog.payments.upiId.trim() : "";
      const qr = catalog.payments.qrUrl ? (catalog.payments.qrUrl.startsWith("http") ? catalog.payments.qrUrl : `${window.location.origin}${catalog.payments.qrUrl}`) : "";
      const note = catalog.payments.note.trim();
      // 3. The WhatsApp message: the order, the total, the payment link and the buyer's details.
      const text = [
        `Hi ${catalog.businessName}! I'd like to place an order:`,
        "",
        ...cart.map((l, i) => `${i + 1}. ${l.qty}x ${l.name} — ₹${l.price * l.qty}`),
        deliveryCharged > 0 ? `\nDelivery: ₹${deliveryCharged}` : "",
        `Total: ₹${grand}`,
        payLink ? `Pay ₹${grand} here: ${payLink}` : "",
        upiId ? `UPI ID: ${upiId} (pay ₹${grand})` : "",
        qr ? `Scan to pay: ${qr}` : "",
        note ? `Payment note: ${note}` : "",
        catalog.payments.cod ? "(You can also pay on delivery / at the store.)" : "",
        "",
        `Name: ${form.name.trim()}`,
        `Phone: ${form.phone.trim()}`,
        `${form.fulfillment === "delivery" ? "Delivery" : "Store pick-up"}`,
        form.fulfillment === "delivery" ? `Address: ${form.address.trim()}` : "",
        form.fulfillment === "pickup" && form.pickupTime.trim() ? `Pick-up time: ${form.pickupTime.trim()}` : "",
        form.notes.trim() ? `Notes: ${form.notes.trim()}` : "",
        typeof res.order.id === "string" ? `Order: ${res.order.id}` : "",
      ].filter((l, i) => l !== "" || i === 1).join("\n");
      if (waTo) window.open(`https://wa.me/${waTo}?text=${encodeURIComponent(text)}`, "_blank");
      onDone({ ...res.order, total: grand, paymentUrl: payLink ?? undefined, upiLink: upiLink ?? undefined, upiId: upiId || undefined, qrUrl: catalog.payments.qrUrl || undefined, payNote: note || undefined, whatsappText: text, whatsappTo: waTo, buyerPhone: form.phone.trim() });
    } catch (e) {
      setError(e instanceof Error ? e.message : "We couldn't send your order. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const pick = (kind: "delivery" | "pickup", label: string, icon: string) => (
    <button type="button" aria-pressed={form.fulfillment === kind} onClick={() => setForm({ ...form, fulfillment: kind })}
      style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "0.8rem 0.6rem", borderRadius: 14, fontSize: "0.88rem", fontWeight: 800, cursor: "pointer",
        border: form.fulfillment === kind ? "none" : "1px solid var(--border)", background: form.fulfillment === kind ? primary : "var(--bg-hover)", color: form.fulfillment === kind ? "#fff" : "var(--text-primary)" }}>
      <span aria-hidden>{icon}</span>{label}
    </button>
  );

  return (
    <div role="dialog" aria-modal="true" aria-label="Checkout" style={{ position: "fixed", inset: 0, zIndex: 80, background: "rgba(0,0,0,0.6)", display: "grid", placeItems: "center", padding: "1rem" }} onClick={onClose}>
      <div className="card animate-fade-up" style={{ width: "min(94vw, 440px)", maxHeight: "92vh", overflowY: "auto", padding: "1.25rem 1.25rem 1.4rem", borderRadius: 22 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <div style={{ flex: 1, fontSize: "1.25rem", fontWeight: 900, color: "var(--text-primary)" }}>Checkout</div>
          <button type="button" onClick={onClose} aria-label="Close" style={{ width: 38, height: 38, borderRadius: "50%", border: "none", background: "var(--bg-hover)", color: "var(--text-primary)", fontSize: "1rem", cursor: "pointer" }}>✕</button>
        </div>

        <div style={{ marginTop: "0.9rem", padding: "0.85rem 1rem", borderRadius: 16, background: "var(--bg-hover)", fontSize: "0.86rem", color: "var(--text-secondary)" }}>
          {cart.map((l) => (
            <div key={l.productId} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "0.15rem 0" }}>
              <span><strong style={{ color: "var(--text-primary)" }}>{l.qty}×</strong> {l.name}</span>
              <span style={{ color: "var(--text-primary)", fontWeight: 700 }}>₹{(l.price * l.qty).toLocaleString("en-IN")}</span>
            </div>
          ))}
          {fee > 0 ? <div style={{ display: "flex", justifyContent: "space-between", padding: "0.15rem 0" }}><span>Delivery</span><span>₹{fee}</span></div> : null}
          <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8, paddingTop: 8, borderTop: "1px solid var(--border)", fontWeight: 900, color: "var(--text-primary)" }}>
            <span>Total</span><span style={{ color: primary }}>₹{(total + fee).toLocaleString("en-IN")}</span>
          </div>
        </div>

        <span style={sheetLabel}>How would you like it?</span>
        <div style={{ display: "flex", gap: 8 }}>
          {canDeliver ? pick("delivery", "Delivery", "🚚") : null}
          {pick("pickup", "Store Pick Up", "🏪")}
        </div>

        <label htmlFor="wc-name" style={sheetLabel}>Your name</label>
        <input id="wc-name" style={sheetField} placeholder="John Smith" autoComplete="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <label htmlFor="wc-phone" style={sheetLabel}>Phone number</label>
        <input id="wc-phone" style={sheetField} placeholder="+91 98765 43210" type="tel" inputMode="tel" autoComplete="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        {form.fulfillment === "delivery" ? (
          <>
            <label htmlFor="wc-addr" style={sheetLabel}>Delivery address</label>
            <textarea id="wc-addr" rows={3} style={{ ...sheetField, resize: "vertical" }} placeholder="House, street, area, city" autoComplete="street-address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </>
        ) : (
          <>
            <label htmlFor="wc-pickup" style={sheetLabel}>Preferred pick-up time (optional)</label>
            <input id="wc-pickup" style={sheetField} placeholder="e.g. 6:30 PM" maxLength={60} value={form.pickupTime} onChange={(e) => setForm({ ...form, pickupTime: e.target.value })} />
          </>
        )}
        <label htmlFor="wc-notes" style={sheetLabel}>Notes (optional)</label>
        <textarea id="wc-notes" rows={3} style={{ ...sheetField, resize: "vertical" }} placeholder="Any special instructions?" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />

        {error ? <div role="alert" style={{ fontSize: "0.78rem", color: "#F87171", marginTop: "0.7rem" }}>{error}</div> : null}
        <button type="button" disabled={!valid || busy} onClick={() => void placeOrder()}
          style={{ marginTop: "1rem", width: "100%", padding: "0.95rem 1rem", borderRadius: 16, border: "none", background: primary, color: "#fff", fontSize: "0.95rem", fontWeight: 900, cursor: valid && !busy ? "pointer" : "not-allowed", opacity: valid && !busy ? 1 : 0.45 }}>
          {busy ? "Sending your order…" : "Place order →"}
        </button>
      </div>
    </div>
  );
}

/** After the order: WhatsApp has been opened with it. Open it again, pay, call the shop, or finish. */
function WhatsAppOrderSent({ order, catalog, primary, onClose }: { order: Record<string, unknown>; catalog: ShopCatalog; primary: string; onClose: () => void }) {
  const wa = typeof order.whatsappTo === "string" ? order.whatsappTo : "";
  const link = wa ? `https://wa.me/${wa}?text=${encodeURIComponent(String(order.whatsappText ?? ""))}` : "";
  const buyer = typeof order.buyerPhone === "string" ? order.buyerPhone : "";
  const storePhone = catalog.contact.phone ?? "";
  // What the owner set up under Store Studio → Payment, shown so the buyer can pay at once.
  const payUrl = typeof order.paymentUrl === "string" ? order.paymentUrl : "";
  const upiLink = typeof order.upiLink === "string" ? order.upiLink : "";
  const upiId = typeof order.upiId === "string" ? order.upiId : "";
  const qr = typeof order.qrUrl === "string" ? order.qrUrl : "";
  const payNote = typeof order.payNote === "string" ? order.payNote : "";
  return (
    <div role="dialog" aria-modal="true" aria-label="Order sent" style={{ position: "fixed", inset: 0, zIndex: 85, background: "rgba(0,0,0,0.6)", display: "grid", placeItems: "center", padding: "1rem" }} onClick={onClose}>
      <div className="card animate-fade-up" style={{ width: "min(92vw, 400px)", maxHeight: "92vh", overflowY: "auto", padding: "1.25rem 1.25rem 1.4rem", borderRadius: 22, textAlign: "center" }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", alignItems: "center" }}>
          <div style={{ flex: 1, textAlign: "left", fontSize: "1.2rem", fontWeight: 900, color: "var(--text-primary)" }}>Order sent!</div>
          <button type="button" onClick={onClose} aria-label="Close" style={{ width: 38, height: 38, borderRadius: "50%", border: "none", background: "var(--bg-hover)", color: "var(--text-primary)", fontSize: "1rem", cursor: "pointer" }}>✕</button>
        </div>
        <div aria-hidden style={{ width: 84, height: 84, borderRadius: "50%", margin: "1.4rem auto 0", display: "grid", placeItems: "center", border: `2px solid ${primary}`, background: `${primary}1f`, color: primary, fontSize: "2.2rem", fontWeight: 900 }}>✓</div>
        <div style={{ fontSize: "1.45rem", fontWeight: 900, color: "var(--text-primary)", marginTop: "1rem" }}>Order on its way!</div>
        <p style={{ fontSize: "0.86rem", color: "var(--text-secondary)", lineHeight: 1.6, margin: "0.6rem 0 0" }}>
          We&apos;ve opened WhatsApp with your order for {catalog.businessName}. Just hit send to confirm{buyer ? ` — they'll reply on ${buyer} shortly.` : "."}
        </p>
        {payUrl || upiLink || upiId || qr || payNote ? (
          <div style={{ marginTop: "1.1rem", padding: "0.9rem", borderRadius: 16, background: "var(--bg-hover)", textAlign: "center", display: "grid", gap: 8 }}>
            <div style={{ fontSize: "0.72rem", fontWeight: 800, letterSpacing: "0.06em", color: "var(--text-muted)" }}>PAY FOR YOUR ORDER{order.total ? ` · ₹${String(order.total)}` : ""}</div>
            {payUrl ? <a href={payUrl} target="_blank" rel="noreferrer" style={{ padding: "0.7rem 1rem", borderRadius: 14, background: primary, color: "#fff", fontWeight: 800, fontSize: "0.88rem", textDecoration: "none" }}>💳 Pay ₹{String(order.total ?? "")} now</a> : null}
            {upiLink ? <a href={upiLink} style={{ padding: "0.7rem 1rem", borderRadius: 14, background: primary, color: "#fff", fontWeight: 800, fontSize: "0.88rem", textDecoration: "none" }}>📲 Pay with UPI app</a> : null}
            {qr ? (
              <div>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={qr} alt="Payment QR code" style={{ width: 168, height: 168, objectFit: "contain", background: "#fff", borderRadius: 12, padding: 6 }} />
                <div style={{ fontSize: "0.72rem", color: "var(--text-secondary)", marginTop: 4 }}>Scan to pay</div>
              </div>
            ) : null}
            {upiId ? (
              <div style={{ fontSize: "0.8rem", color: "var(--text-secondary)" }}>
                UPI ID: <strong style={{ color: "var(--text-primary)" }}>{upiId}</strong>{" "}
                <button type="button" onClick={() => void navigator.clipboard?.writeText(upiId)} style={{ background: "none", border: "1px solid var(--border)", borderRadius: 8, padding: "1px 8px", color: "var(--text-secondary)", cursor: "pointer", fontSize: "0.72rem" }}>Copy</button>
              </div>
            ) : null}
            {payNote ? <div style={{ fontSize: "0.76rem", color: "var(--text-secondary)", lineHeight: 1.5 }}>{payNote}</div> : null}
          </div>
        ) : null}
        {link ? (
          <a href={link} target="_blank" rel="noreferrer" style={{ marginTop: "0.9rem", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "0.95rem 1rem", borderRadius: 18, background: "#25D366", color: "#052e16", fontSize: "0.95rem", fontWeight: 900, textDecoration: "none" }}>
            💬 Open WhatsApp again
          </a>
        ) : null}
        {storePhone ? <a href={`tel:${storePhone.replace(/[^+\d]/g, "")}`} style={{ display: "inline-block", marginTop: "0.9rem", fontSize: "0.8rem", fontWeight: 700, color: "var(--text-secondary)", textDecoration: "none" }}>📞 Call {storePhone}</a> : null}
        <button type="button" onClick={onClose} style={{ marginTop: "0.9rem", width: "100%", padding: "0.95rem 1rem", borderRadius: 18, border: "none", background: primary, color: "#fff", fontSize: "0.95rem", fontWeight: 900, cursor: "pointer" }}>Done</button>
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
        <div style={{ fontSize: "1.15rem", fontWeight: 800, color: "var(--text-primary)", marginTop: "0.55rem" }}>{typeof order.whatsappText === "string" ? "Send your order on WhatsApp" : "Order placed!"}</div>
        <div style={{ fontSize: "0.82rem", color: "var(--text-secondary)", marginTop: "0.45rem", lineHeight: 1.6 }}>
          {typeof order.whatsappText === "string" ? `${catalog.businessName} gets your order as a WhatsApp message. If WhatsApp did not open, tap the button below.` : `${catalog.businessName} received your order and will confirm it shortly.`}
          {" "}<strong style={{ color: "var(--text-primary)" }}>Total ₹{String(order.total ?? "")}</strong> · {String(order.fulfillmentType ?? "")} · {String(order.paymentMethod ?? "").toUpperCase()}
        </div>
        {typeof order.whatsappText === "string" && typeof order.whatsappTo === "string" ? (
          <button
            type="button"
            className="btn-primary"
            style={{ marginTop: "1.1rem", width: "100%", background: "#16A34A" }}
            onClick={() => window.open(`https://wa.me/${order.whatsappTo}?text=${encodeURIComponent(String(order.whatsappText))}`, "_blank")}
          >
            💬 Send order on WhatsApp
          </button>
        ) : null}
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


// ─── Enquiry form (Inquiry ordering mode) ────────────────────────────────────

function InquiryModal({ preview, catalog, item, onClose }: { preview: boolean; catalog: ShopCatalog; item: ShopItem; onClose: () => void }) {
  const form = catalog.inquiry;
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const today = new Date().toISOString().slice(0, 10);

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  const waTo = catalog.whatsappStore ? catalog.contact.phone?.replace(/\D/g, "") : "";
  const waText = [`Hi ${catalog.businessName}! I'd like to enquire about: ${item.name}`, "", ...form.fields.map((f) => (values[f.id]?.trim() ? `${f.label}: ${values[f.id].trim()}` : ""))].filter((l, i) => l !== "" || i === 1).join("\n");
  const waLink = waTo ? `https://wa.me/${waTo}?text=${encodeURIComponent(waText)}` : "";

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (preview) {
      // Store Studio Live Preview: show what the buyer would see, but send nothing.
      setDone(form.successMessage);
      return;
    }
    // An Online Store has no inbox behind it: the enquiry reaches the owner on WhatsApp. It opens at once (a button on the thank-you screen
    // opens it again if the browser blocked the new tab); the enquiry is also saved.
    if (waLink) window.open(waLink, "_blank");
    setBusy(true);
    try {
      const res = await submitInquiry(catalog.slug, { productId: item.id, values });
      setDone(res.message || form.successMessage);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't send your enquiry. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const inputType: Record<string, string> = { name: "text", phone: "tel", email: "email", date: "date", time: "time", text: "text", textarea: "text" };
  const placeholder: Record<string, string> = { name: "Your name", phone: "Your phone number", email: "you@example.com", text: "Your answer", textarea: "Write your message" };
  const auto: Record<string, string> = { name: "name", phone: "tel", email: "email" };

  return (
    <div role="dialog" aria-modal="true" aria-label={form.formTitle} onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 85, background: "rgba(0,0,0,0.82)", display: "grid", placeItems: "center", padding: "1rem" }}>
      <div className="card animate-fade-up" onClick={(e) => e.stopPropagation()} style={{ width: "min(94vw, 460px)", padding: "1.25rem", maxHeight: "92vh", overflow: "auto" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <div style={{ flex: 1, fontSize: "1.1rem", fontWeight: 800, color: "var(--text-primary)" }}>{form.formTitle}</div>
          <button type="button" onClick={onClose} aria-label="Close" className="btn-ghost" style={{ width: 32, height: 32, borderRadius: "50%", padding: 0, display: "grid", placeItems: "center" }}>✕</button>
        </div>

        {done ? (
          <div style={{ textAlign: "center", padding: "1.6rem 0.5rem 0.8rem", display: "grid", gap: 10 }}>
            <div style={{ width: 54, height: 54, borderRadius: "50%", background: "rgba(34,197,94,0.15)", color: "#4ADE80", display: "grid", placeItems: "center", margin: "0 auto", fontSize: 26 }}>✓</div>
            <div style={{ color: "var(--text-primary)", fontWeight: 700 }}>{done}</div>
            {preview ? <div style={{ color: "var(--text-muted)", fontSize: "0.74rem" }}>Preview mode — nothing was sent.</div> : null}
            {waLink && !preview ? (
              <a href={waLink} target="_blank" rel="noreferrer" className="btn-primary" style={{ justifySelf: "center", marginTop: 6, textDecoration: "none", background: "#16A34A" }}>💬 Send on WhatsApp</a>
            ) : null}
            <button type="button" className="btn-secondary" onClick={onClose} style={{ justifySelf: "center", marginTop: 6 }}>Close</button>
          </div>
        ) : (
          <form onSubmit={send} style={{ display: "grid", gap: "0.85rem", marginTop: "0.85rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "0.6rem 0.75rem", borderRadius: 14, background: "var(--bg-hover)", border: "1px solid var(--border)" }}>
              {item.imageUrl ? <img src={item.imageUrl} alt="" style={{ width: 44, height: 44, borderRadius: 10, objectFit: "cover" }} /> : null}
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: "0.62rem", letterSpacing: "0.08em", fontWeight: 800, color: "var(--text-muted)" }}>ENQUIRY ABOUT</div>
                <div style={{ fontWeight: 800, color: "var(--text-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.name}</div>
              </div>
            </div>

            {form.formSubtitle ? <div style={{ fontSize: "0.84rem", color: "var(--text-secondary)" }}>{form.formSubtitle}</div> : null}

            {preview ? (
              <div style={{ border: "1px dashed rgba(129,140,248,0.55)", background: "rgba(99,102,241,0.1)", color: "#C7D2FE", borderRadius: 10, padding: "0.6rem 0.75rem", fontSize: "0.76rem", lineHeight: 1.45 }}>
                Preview mode — enquiries are not sent from here. {catalog.whatsappStore ? "On your live store they open in WhatsApp on your number." : "On your live store they arrive in your inbox."}
              </div>
            ) : null}

            {form.fields.map((f) => (
              <label key={f.id} style={{ display: "grid", gap: 5 }}>
                <span style={{ fontSize: "0.74rem", fontWeight: 700, color: "var(--text-label)" }}>
                  {f.label}{f.required ? <span style={{ color: "#F87171" }}> *</span> : null}
                </span>
                {f.type === "textarea" ? (
                  <textarea className="input" rows={3} required={f.required} maxLength={2000} placeholder={placeholder.textarea} value={values[f.id] ?? ""} onChange={(e) => setValues({ ...values, [f.id]: e.target.value })} />
                ) : (
                  <input
                    className="input"
                    type={inputType[f.type] ?? "text"}
                    required={f.required}
                    min={f.type === "date" ? today : undefined}
                    maxLength={f.type === "date" || f.type === "time" ? undefined : 300}
                    autoComplete={auto[f.type]}
                    inputMode={f.type === "phone" ? "tel" : undefined}
                    placeholder={placeholder[f.type]}
                    value={values[f.id] ?? ""}
                    onChange={(e) => setValues({ ...values, [f.id]: e.target.value })}
                  />
                )}
              </label>
            ))}

            {error ? <div role="alert" style={{ color: "#F87171", fontSize: "0.8rem" }}>{error}</div> : null}
            <button type="submit" className="btn-primary" disabled={busy} style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "0.8rem 1rem", fontWeight: 800 }}>
              <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><path d="M17 3 8.5 11.5M17 3l-5.5 14-3-5.5L3 8.5 17 3Z" /></svg>
              {busy ? "Sending…" : form.submitLabel}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
