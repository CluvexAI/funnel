"use client";

// The public face of a seller's digital store. The same component draws the real page (/s/<slug>) and the live preview in the
// Storefront tab. Colours come only from the fixed template table and a validated #rrggbb accent; seller text is rendered as text.
// Each product is a card (gradient cover, subtitle, highlights, price, sold count) with "View details", which opens the product with
// Buy now and Add to cart. A visitor can check out the cart: each product is paid in turn in the same checkout window.
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { CheckoutWindow, formatPrice, useProduct } from "./checkout";
import { STORE_FONT_CLASS } from "./store-fonts";
import { templateOf, type PublicProduct, type PublicStore } from "@/lib/digital-products/shared";

/** Black or white text, whichever reads on the accent colour. */
export const onAccent = (hex: string): string => {
  const n = parseInt(hex.slice(1), 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.62 ? "#15151f" : "#ffffff";
};

interface Buyer { name: string; email: string; phone: string; dial: string }

const BagIcon = ({ size = 56 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M6 7h12l1 13H5L6 7Z" /><path d="M9 10V6.5a3 3 0 0 1 6 0V10" />
  </svg>
);
const SparkIcon = () => (
  <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8L12 2Zm7 12l.9 3.1L23 18l-3.1.9L19 22l-.9-3.1L15 18l3.1-.9L19 14Z" /></svg>
);
const CheckIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7" /></svg>
);

function BuyHost({ productId, accent, buyer, left, onPaid, onNext, onClose }: {
  productId: string; accent: string; buyer: Buyer; left: number; onPaid: (b: Buyer) => void; onNext: () => void; onClose: () => void;
}) {
  const info = useProduct(productId);
  if (info.status !== "ready") {
    // Never fail silently: show that checkout is opening, or why it can't.
    return (
      <div role="dialog" aria-modal="true" aria-label="Checkout" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
        style={{ position: "fixed", inset: 0, zIndex: 2147483000, background: "rgba(5,4,12,0.72)", display: "grid", placeItems: "center", padding: 16 }}>
        <div style={{ background: "#0e0d1a", color: "#f3f2ff", borderRadius: 18, padding: 24, textAlign: "center", maxWidth: 360, display: "grid", gap: 12, fontFamily: "system-ui,sans-serif" }}>
          <span>{info.status === "missing" ? "This product isn't available right now." : "Opening checkout…"}</span>
          <button type="button" onClick={onClose} style={{ background: "none", border: "none", color: "#9ca3af", cursor: "pointer" }}>Close</button>
        </div>
      </div>
    );
  }
  return (
    <div style={{ "--btn-bg": accent, "--btn-text": onAccent(accent) } as CSSProperties}>
      <CheckoutWindow productId={productId} info={info} mode="live" pipelineId={null} onClose={onClose} prefill={buyer} onPaid={onPaid} next={left > 0 ? { left, go: onNext } : undefined} />
    </div>
  );
}

const cartKey = (slug: string) => `ds-cart-${slug}`;

export function StoreFront({ store, products: given, mode, compact = false }: { store: PublicStore; products: PublicProduct[]; mode: "live" | "preview"; compact?: boolean }) {
  // Data from before subtitles, highlights and sold counts existed (or a cached response) may lack those fields: fill them in.
  const products = useMemo<PublicProduct[]>(() => given.map((p) => ({ ...p, tagline: p.tagline ?? "", highlights: Array.isArray(p.highlights) ? p.highlights : [], sold: p.sold ?? 0 })), [given]);
  const t = templateOf(store.template);
  const layout = store.layout ?? "grid";
  const slug = store.slug;
  const accent = store.accent;
  const [cart, setCart] = useState<string[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [detail, setDetail] = useState("");
  /** The products being paid for, in order: [0] is in the checkout window now. */
  const [queue, setQueue] = useState<string[]>([]);
  const [buyer, setBuyer] = useState<Buyer>({ name: "", email: "", phone: "", dial: "" });

  useEffect(() => {
    if (mode !== "live") return;
    fetch(`/api/s/${encodeURIComponent(slug)}/view`, { method: "POST" }).catch(() => undefined);
  }, [mode, slug]);

  // The cart is remembered in this browser, per store. It is read after mount, so the first render is the same on server and client.
  useEffect(() => {
    if (mode !== "live") return;
    try { const raw = JSON.parse(window.localStorage.getItem(cartKey(slug)) ?? "[]"); if (Array.isArray(raw)) setCart(raw.filter((x): x is string => typeof x === "string")); } catch { /* an empty cart */ }
  }, [mode, slug]);
  const saveCart = (next: string[]) => { setCart(next); try { window.localStorage.setItem(cartKey(slug), JSON.stringify(next)); } catch { /* not remembered */ } };

  // Only products that are still for sale count (one may have been removed since it was added).
  const inCart = useMemo(() => products.filter((p) => cart.includes(p.id)), [products, cart]);
  const totals = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of inCart) m.set(p.currency, (m.get(p.currency) ?? 0) + p.price);
    return [...m.entries()].map(([c, n]) => formatPrice(n, c)).join(" + ");
  }, [inCart]);

  const live = mode === "live";
  const buyNow = (id: string) => { if (live) { setDetail(""); setQueue([id]); } };
  const toggleCart = (id: string) => { if (live) saveCart(cart.includes(id) ? cart.filter((x) => x !== id) : [...cart, id]); };
  const checkoutCart = () => { if (live && inCart.length) { setCartOpen(false); setQueue(inCart.map((p) => p.id)); } };
  const paid = (id: string, b: Buyer) => { setBuyer(b); saveCart(cart.filter((x) => x !== id)); };
  const next = () => setQueue((q) => q.slice(1));
  const opened = products.find((p) => p.id === detail) ?? null;

  const line = t.dark ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.1)";
  const pill: CSSProperties = { display: "inline-flex", alignItems: "center", gap: 6, padding: "6px 14px", borderRadius: 99, fontSize: 12, fontWeight: 700, background: `${accent}2e`, color: accent, whiteSpace: "nowrap", backdropFilter: "blur(6px)" };
  const logo = compact ? 64 : 80;
  const ghost: CSSProperties = { padding: "11px 16px", borderRadius: 99, border: `1.5px solid ${accent}`, background: "transparent", color: accent, fontWeight: 700, fontSize: 14, cursor: live ? "pointer" : "default" };
  const solid: CSSProperties = { padding: "12px 16px", borderRadius: 99, border: "none", background: accent, color: onAccent(accent), fontWeight: 700, fontSize: 14, cursor: live ? "pointer" : "default" };
  /** The cover: the picture, or an accent gradient with a shopping bag. */
  const coverBg = `linear-gradient(135deg, ${accent}, color-mix(in srgb, ${accent} 62%, #000))`;
  const Badge = ({ text }: { text: string }) => (
    <span style={{ position: "absolute", top: 10, left: 10, display: "inline-flex", alignItems: "center", gap: 5, padding: "4px 11px", borderRadius: 99, fontSize: 11, fontWeight: 800, background: `color-mix(in srgb, ${accent} 70%, #fff)`, color: "#1b1220" }}><SparkIcon />{text}</span>
  );

  /** One product, as a card, a wide row (list, and the first product of Spotlight) or a small card (compact). */
  const card = (p: PublicProduct, variant: "card" | "row" | "mini", wide: boolean) => {
    const row = variant === "row";
    const mini = variant === "mini";
    return (
      <article key={p.id} style={{ gridColumn: wide ? "1 / -1" : undefined, background: t.card, borderRadius: 22, overflow: "hidden", display: "flex", flexDirection: row ? "row" : "column", flexWrap: row ? "wrap" : "nowrap", border: `1px solid ${accent}40`, boxShadow: t.dark ? "0 10px 30px rgba(0,0,0,0.25)" : "0 10px 28px rgba(20,20,60,0.1)" }}>
        {/* A fixed-size frame: a tall picture is cropped to it and can never push the price and button out of view. */}
        <div style={{ position: "relative", flex: row ? `0 0 ${wide ? 320 : 220}px` : undefined, minHeight: row ? (wide ? 230 : 170) : undefined, height: row ? undefined : mini ? 100 : compact ? 96 : 150, flexShrink: 0, overflow: "hidden", background: coverBg, color: "#fff", display: "grid", placeItems: "center", maxWidth: row ? "100%" : undefined, width: row ? undefined : "100%" }}>
          {p.coverUrl ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={p.coverUrl} alt={p.title} loading="lazy" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} /> : <BagIcon size={mini || compact ? 40 : 56} />}
          {p.badge ? <Badge text={p.badge} /> : null}
        </div>
        <div style={{ padding: mini || compact ? "12px 12px 14px" : "18px 18px 20px", display: "flex", flexDirection: "column", gap: 8, flex: row ? "1 1 260px" : 1, minWidth: 0 }}>
          <b style={{ fontSize: mini || compact ? 15 : wide ? 24 : 19, lineHeight: 1.2, fontWeight: 800, overflowWrap: "anywhere" }}>{p.title}</b>
          {p.tagline ? <span style={{ color: t.muted, fontSize: 13 }}>{p.tagline}</span> : null}
          {!mini && p.description ? <p style={{ margin: 0, color: t.muted, fontSize: 14, lineHeight: 1.5, display: "-webkit-box", WebkitLineClamp: wide ? 4 : 3, WebkitBoxOrient: "vertical", overflow: "hidden", overflowWrap: "anywhere" }}>{p.description}</p> : null}
          {!mini && !compact && p.highlights.length ? (
            <ul style={{ margin: "2px 0 0", padding: 0, listStyle: "none", display: "grid", gap: 5 }}>
              {p.highlights.slice(0, 4).map((h, i) => <li key={i} style={{ display: "flex", gap: 7, alignItems: "center", fontSize: 13, color: t.muted }}><span style={{ color: accent, display: "inline-flex" }}><CheckIcon /></span>{h}</li>)}
            </ul>
          ) : null}
          <div style={{ marginTop: "auto", paddingTop: 12, borderTop: `1px solid ${line}`, display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
            <span style={{ fontSize: mini || compact ? 18 : 24, fontWeight: 800, color: accent }}>{p.price > 0 ? formatPrice(p.price, p.currency) : "Free"}</span>
            {p.compareAtPrice ? <s style={{ color: t.muted, fontSize: 13 }}>{formatPrice(p.compareAtPrice, p.currency)}</s> : null}
            {p.sold > 0 ? <span style={{ marginLeft: "auto", color: t.muted, fontSize: 12 }}>{p.sold} sold</span> : null}
          </div>
          <button type="button" onClick={() => { if (live) setDetail(p.id); }} style={{ ...solid, width: "100%", marginTop: 4 }}>View details</button>
        </div>
      </article>
    );
  };

  return (
    <div className={STORE_FONT_CLASS[store.font] ?? STORE_FONT_CLASS.poppins} style={{ background: t.bg, color: t.text, minHeight: live ? "100vh" : undefined, padding: compact ? "26px 14px 22px" : "56px 20px 36px", position: "relative" }}>
      {live && inCart.length > 0 ? (
        <button type="button" onClick={() => setCartOpen(true)} aria-label={`Open cart, ${inCart.length} item${inCart.length === 1 ? "" : "s"}`}
          style={{ ...solid, position: "fixed", top: 14, right: 14, zIndex: 50, boxShadow: "0 6px 20px rgba(0,0,0,0.3)" }}>🛒 Cart ({inCart.length})</button>
      ) : null}

      <div style={{ maxWidth: 1040, margin: "0 auto", textAlign: "center" }}>
        <div style={{ position: "relative", display: "inline-block" }}>
          {store.logoUrl ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={store.logoUrl} alt="" width={logo} height={logo} style={{ borderRadius: 20, objectFit: "cover", border: `2px solid ${accent}`, display: "block", boxShadow: `0 0 36px ${accent}55` }} />
            : <div aria-hidden style={{ width: logo, height: logo, borderRadius: 20, background: accent, color: onAccent(accent), display: "grid", placeItems: "center", fontSize: compact ? 26 : 36, fontWeight: 800, boxShadow: `0 0 36px ${accent}55` }}>{(store.name || "S").slice(0, 1).toUpperCase()}</div>}
          <span style={{ ...pill, position: "absolute", left: "72%", bottom: -12 }}><BagIcon size={12} /> Digital Store</span>
        </div>
        <h1 style={{ margin: compact ? "26px 0 8px" : "34px 0 10px", fontSize: compact ? 26 : 44, lineHeight: 1.1, fontWeight: 800, letterSpacing: "-0.01em", overflowWrap: "anywhere" }}>{store.headline || store.name}</h1>
        {store.tagline ? <p style={{ margin: "0 auto", maxWidth: 560, color: t.muted, fontSize: compact ? 14 : 17, overflowWrap: "anywhere" }}>{store.tagline}</p> : null}

        {products.length === 0 ? (
          <div style={{ margin: "36px auto 0", maxWidth: 440, padding: "36px 20px", borderRadius: 20, border: `1.5px dashed ${accent}66`, background: `${accent}14` }}>
            <div aria-hidden style={{ fontSize: 28, color: accent }}>✦</div>
            <b style={{ display: "block", marginTop: 6 }}>No products yet</b>
            <span style={{ color: t.muted, fontSize: 14 }}>Products you publish will appear here.</span>
          </div>
        ) : (
          <div style={{ display: "grid", gap: layout === "compact" ? 14 : 20, gridTemplateColumns: layout === "list" ? "minmax(0, 1fr)" : `repeat(auto-fit, minmax(${layout === "compact" ? (compact ? 120 : 200) : compact ? 150 : 270}px, 1fr))`, marginTop: 38, textAlign: "left", maxWidth: layout === "list" ? 760 : undefined, marginLeft: layout === "list" ? "auto" : undefined, marginRight: layout === "list" ? "auto" : undefined }}>
            {products.map((p, i) => card(p, layout === "list" || (layout === "spotlight" && i === 0) ? "row" : layout === "compact" ? "mini" : "card", layout === "spotlight" && i === 0))}
          </div>
        )}
        <p style={{ margin: compact ? "22px 0 0" : "44px 0 0", fontSize: 12, color: `color-mix(in srgb, ${accent} 70%, ${t.muted})` }}>Powered by Cluvex Creators</p>
      </div>

      {opened ? (
        <div role="dialog" aria-modal="true" aria-label={opened.title} onClick={(e) => { if (e.target === e.currentTarget) setDetail(""); }}
          style={{ position: "fixed", inset: 0, zIndex: 2147482500, background: "rgba(5,4,12,0.7)", display: "grid", placeItems: "center", padding: 16, overflowY: "auto" }}>
          <div className={STORE_FONT_CLASS[store.font] ?? STORE_FONT_CLASS.poppins} style={{ width: "100%", maxWidth: 480, maxHeight: "92vh", overflowY: "auto", borderRadius: 24, background: t.dark ? "#161019" : "#ffffff", color: t.text, border: `1px solid ${accent}55`, position: "relative" }}>
            <button type="button" aria-label="Close" onClick={() => setDetail("")} style={{ position: "absolute", top: 10, right: 10, zIndex: 2, width: 32, height: 32, borderRadius: 99, border: "none", background: "rgba(0,0,0,0.45)", color: "#fff", fontSize: 16, cursor: "pointer" }}>✕</button>
            <div style={{ position: "relative", height: 190, overflow: "hidden", background: coverBg, color: "#fff", display: "grid", placeItems: "center" }}>
              {opened.coverUrl ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={opened.coverUrl} alt={opened.title} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} /> : <BagIcon size={64} />}
              {opened.badge ? <Badge text={opened.badge} /> : null}
            </div>
            <div style={{ padding: 22, display: "grid", gap: 10 }}>
              <b style={{ fontSize: 24, lineHeight: 1.15, fontWeight: 800, overflowWrap: "anywhere" }}>{opened.title}</b>
              {opened.tagline ? <span style={{ color: t.muted }}>{opened.tagline}</span> : null}
              {opened.description ? <p style={{ margin: 0, color: t.muted, lineHeight: 1.6, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{opened.description}</p> : null}
              {opened.highlights.length ? (
                <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: 6 }}>
                  {opened.highlights.map((h, i) => <li key={i} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14 }}><span style={{ color: accent, display: "inline-flex" }}><CheckIcon /></span>{h}</li>)}
                </ul>
              ) : null}
              <div style={{ display: "flex", alignItems: "baseline", gap: 10, paddingTop: 10, borderTop: `1px solid ${line}` }}>
                <span style={{ fontSize: 28, fontWeight: 800, color: accent }}>{formatPrice(opened.price, opened.currency)}</span>
                {opened.compareAtPrice ? <s style={{ color: t.muted }}>{formatPrice(opened.compareAtPrice, opened.currency)}</s> : null}
                {opened.sold > 0 ? <span style={{ marginLeft: "auto", color: t.muted, fontSize: 13 }}>{opened.sold} sold</span> : null}
              </div>
              <p style={{ margin: 0, fontSize: 12, color: t.muted }}>Instant download after payment · {opened.fileCount} file{opened.fileCount === 1 ? "" : "s"}</p>
              <div style={{ display: "grid", gap: 8 }}>
                <button type="button" onClick={() => buyNow(opened.id)} style={solid}>Buy now</button>
                <button type="button" onClick={() => toggleCart(opened.id)} aria-pressed={cart.includes(opened.id)} style={ghost}>{cart.includes(opened.id) ? "✓ In cart · Remove" : "🛒 Add to cart"}</button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {cartOpen ? (
        <div role="dialog" aria-modal="true" aria-label="Your cart" onClick={(e) => { if (e.target === e.currentTarget) setCartOpen(false); }}
          style={{ position: "fixed", inset: 0, zIndex: 2147482800, background: "rgba(5,4,12,0.6)", display: "flex", justifyContent: "flex-end" }}>
          <div style={{ width: "100%", maxWidth: 400, height: "100%", background: "#0e0d1a", color: "#f3f2ff", padding: 20, display: "flex", flexDirection: "column", gap: 12, overflowY: "auto" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <b style={{ fontSize: 18 }}>Your cart</b>
              <button type="button" aria-label="Close cart" onClick={() => setCartOpen(false)} style={{ background: "none", border: "none", color: "#9ca3af", fontSize: 20, cursor: "pointer" }}>✕</button>
            </div>
            {inCart.length === 0 ? <p style={{ color: "#9ca3af" }}>Your cart is empty.</p> : inCart.map((p) => (
              <div key={p.id} style={{ display: "flex", gap: 10, alignItems: "center", padding: "10px 0", borderBottom: "1px solid rgba(255,255,255,0.1)" }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <b style={{ display: "block", overflowWrap: "anywhere", fontSize: 14 }}>{p.title}</b>
                  <span style={{ color: "#c9c8e0", fontSize: 13 }}>{formatPrice(p.price, p.currency)}</span>
                </div>
                <button type="button" onClick={() => toggleCart(p.id)} aria-label={`Remove ${p.title}`} style={{ background: "none", border: "none", color: "#fca5a5", cursor: "pointer", fontSize: 13 }}>Remove</button>
              </div>
            ))}
            {inCart.length ? (
              <>
                <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 800, fontSize: 16, marginTop: 6 }}><span>Total</span><span>{totals}</span></div>
                <p style={{ margin: 0, color: "#9ca3af", fontSize: 12 }}>You pay for each product in turn, and each download link is emailed to you.</p>
                <button type="button" onClick={checkoutCart} style={solid}>Checkout ({inCart.length})</button>
              </>
            ) : null}
          </div>
        </div>
      ) : null}

      {live && queue.length ? (
        <BuyHost key={queue[0]} productId={queue[0]} accent={accent} buyer={buyer} left={queue.length - 1}
          onPaid={(b) => paid(queue[0], b)} onNext={next} onClose={() => setQueue([])} />
      ) : null}
    </div>
  );
}
