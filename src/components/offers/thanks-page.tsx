"use client";

// Page 3 of an offer's funnel: /offer/<slug>/thank-you. Shown after the payment screenshot is sent (or skipped). Its words are in the offer's content (`thanks`)
// and its colours come from the offer's design, like the landing page. `preview` shows it from data it is given (the editor, tests): nothing is fetched.

import { useEffect, useMemo, useState } from "react";
import { offerCssVars } from "@/lib/offers/design";
import type { PublicOfferPayload } from "@/lib/offers/types";
import { Band, IconTile, Pane, Rich } from "./sections/common";
import { Footer } from "./sections/closing";

const centered: React.CSSProperties = { minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#050811", color: "#94a3b8" };
const GRAD: React.CSSProperties = { background: "linear-gradient(90deg, var(--accent), var(--accent-3))", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent", WebkitTextFillColor: "transparent" };

export function OfferThanksPage({ slug, preview }: { slug: string; preview?: { offer: PublicOfferPayload } }) {
  const [offer, setOffer] = useState<PublicOfferPayload | null>(preview?.offer ?? null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (preview) return;
    let alive = true;
    fetch(`/api/offers/${encodeURIComponent(slug)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((res) => { if (!alive) return; if (res.ok) setOffer((res as { offer: PublicOfferPayload }).offer); else setError(res.error ?? "Offer not found."); })
      .catch(() => alive && setError("Could not reach the server. Check your internet connection."));
    return () => { alive = false; };
  }, [slug, preview]);

  const vars = useMemo(() => (offer ? offerCssVars(offer.design) : {}), [offer]);

  if (error) return <div style={centered}><p style={{ padding: "2rem", textAlign: "center" }}>{error}</p></div>;
  if (!offer) return <div style={centered}><p>Loading…</p></div>;

  const { thanks, footer } = offer.content;
  const design = offer.design;
  return (
    <div className="offer-root" style={vars as React.CSSProperties}>
      {design.grid ? <div className="offer-grid-bg" aria-hidden="true" /> : null}
      {design.aurora ? <><div className="offer-aurora" aria-hidden="true" /><div className="offer-aurora-2" aria-hidden="true" /></> : null}
      <div className="offer-zoom" style={{ position: "relative" }}>
        <Band section="thanks" style={{ paddingTop: "3.4rem", paddingBottom: "1rem" }}>
          <div style={{ textAlign: "center", maxWidth: 640, margin: "0 auto" }}>
            <div style={{ display: "flex", justifyContent: "center" }}><IconTile value={thanks.icon || "🎉"} size={72} /></div>
            {thanks.eyebrow ? <div className="offer-mono" style={{ color: "var(--accent)", fontSize: "0.7rem", fontWeight: 800, letterSpacing: "0.18em", marginTop: "1.2rem" }}>{thanks.eyebrow}</div> : null}
            <h1 className="offer-display" style={{ fontSize: "clamp(2.2rem, 8vw, 4rem)", lineHeight: 1.05, margin: "0.5rem 0 1rem", textTransform: "uppercase" }}><span style={GRAD}>{thanks.heading}</span></h1>
            {thanks.sub ? <p style={{ color: "var(--offer-muted)", fontSize: "1.02rem", lineHeight: 1.65, margin: 0 }}><Rich text={thanks.sub} /></p> : null}
          </div>
        </Band>

        {thanks.steps.length ? (
          <Band>
            <div style={{ maxWidth: 640, margin: "0 auto", display: "grid", gap: "0.8rem" }}>
              {thanks.steps.map((s, i) => (
                <Pane key={i} style={{ display: "flex", gap: 14, alignItems: "center", padding: "1rem 1.1rem", borderRadius: 16 }}>
                  <IconTile value={s.icon} tone={(["accent", "second", "third"] as const)[i % 3]} size={44} />
                  <div style={{ flex: 1, textAlign: "left" }}>
                    <div className="offer-mono" style={{ fontSize: "0.58rem", letterSpacing: "0.14em", color: "var(--offer-faint)" }}>STEP {i + 1}</div>
                    <div style={{ fontWeight: 800, fontSize: "1rem" }}>{s.title}</div>
                    <div style={{ color: "var(--offer-muted)", fontSize: "0.86rem", lineHeight: 1.5 }}>{s.text}</div>
                  </div>
                </Pane>
              ))}
            </div>
          </Band>
        ) : null}

        <Band style={{ paddingTop: "0.5rem" }}>
          <div style={{ textAlign: "center" }}>
            {thanks.cta ? (
              <a href={preview ? undefined : thanks.ctaHref} onClick={preview ? (e) => e.preventDefault() : undefined} style={{ display: "inline-flex", alignItems: "center", gap: 8, border: 0, borderRadius: 12, padding: "0.95rem 1.8rem", background: "var(--accent)", color: "var(--on-accent)", fontWeight: 900, fontSize: "1rem", textDecoration: "none", boxShadow: "var(--shadow-button)" }}>♛ {thanks.cta}</a>
            ) : null}
            {thanks.note ? <p style={{ color: "var(--offer-faint)", fontSize: "0.78rem", margin: "1.1rem auto 0", maxWidth: 480, lineHeight: 1.6 }}>{thanks.note}</p> : null}
          </div>
        </Band>
        <Footer text={footer.text} />
      </div>
    </div>
  );
}
