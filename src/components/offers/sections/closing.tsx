"use client";

import { useState, type ReactNode } from "react";
import type { OfferContent } from "@/lib/offers/types";
import { IconTile, Pane, Rich, colorOf } from "./common";
import { Stamp } from "./top";

/** "16 OCT BATCH ONLY · 4 DAYS": a stamp, the heading, two big tiles and the second-colour button. */
export function ClosingCard({ content, over, onCta, ctaDisabled }: { content: OfferContent["closing"]; over?: { background: string }; onCta: () => void; ctaDisabled?: boolean }) {
  if (!content.enabled) return null;
  return (
    <Pane over={over} style={{ maxWidth: 620, margin: "0 auto", padding: "1.8rem 1.4rem", textAlign: "center", ...(over ? {} : { background: "linear-gradient(170deg, color-mix(in srgb, var(--accent-3) 9%, var(--offer-card)), var(--offer-card))" }) }}>
      <div style={{ display: "flex", justifyContent: "center", marginBottom: "0.9rem" }}>
        <Stamp item={{ line1: content.stamp[0], line2: content.stamp[1], line3: content.stamp[2], color: "second" }} className="offer-stamp-card offer-stamp-still" style={{ position: "relative", ["--r" as string]: "-6deg" }} />
      </div>
      <h3 className="offer-heading" style={{ fontSize: "clamp(1.5rem, 5vw, 2.2rem)", fontWeight: 800, margin: "0 0 0.7rem", lineHeight: 1.15 }}><Rich text={content.heading} tone="accent" /></h3>
      <p style={{ color: "var(--offer-muted)", maxWidth: 480, margin: "0 auto 1.2rem", lineHeight: 1.65, fontSize: "0.88rem" }}><Rich text={content.body} /></p>
      <div style={{ display: "flex", justifyContent: "center", gap: "0.7rem", flexWrap: "wrap", marginBottom: "1.2rem" }}>
        {content.tiles.slice(0, 3).map((t, i) => (
          <div key={i} style={{ border: "1px solid var(--offer-line)", borderRadius: 12, padding: "0.7rem 1.4rem", background: "rgba(255,255,255,0.03)", minWidth: 120 }}>
            <div className="offer-display" style={{ fontSize: "1.5rem", color: colorOf(t.tone === "second" ? "second" : "accent") }}>{t.value}</div>
            <div style={{ fontSize: "0.66rem", color: "var(--offer-faint)" }}>{t.label}</div>
          </div>
        ))}
      </div>
      <button type="button" disabled={ctaDisabled} onClick={onCta} style={{ border: 0, borderRadius: 12, padding: "0.9rem 1.8rem", background: "var(--accent-2)", color: "var(--on-accent-2)", fontWeight: 900, fontSize: "0.95rem", cursor: ctaDisabled ? "not-allowed" : "pointer", boxShadow: "0 6px 24px var(--accent-2-glow)", opacity: ctaDisabled ? 0.6 : 1 }}>🚀 {content.cta}</button>
    </Pane>
  );
}

/** The last card: a gradient bar on its top edge, an icon, the title and what the payment includes, around the payment (or sign-in, or the reason it is closed) passed in. */
export function FinalPayCard({ content, over, children, status }: { content: OfferContent["final"]; over?: { background: string }; children: ReactNode; status?: ReactNode }) {
  if (!content.enabled) return null;
  return (
    <div style={{ maxWidth: 560, margin: "0 auto", textAlign: "center" }}>
      {content.eyebrow ? <div className="offer-mono" style={{ color: "var(--accent)", fontSize: "0.64rem", fontWeight: 800, letterSpacing: "0.18em" }}>{content.eyebrow}</div> : null}
      <h2 className="offer-heading" style={{ fontSize: "clamp(1.7rem, 6vw, 2.5rem)", fontWeight: 800, margin: "0.4rem 0 1.2rem", lineHeight: 1.15 }}><Rich text={content.heading} tone="gradient" /></h2>
      <div style={{ position: "relative", overflow: "hidden", borderRadius: 18, border: "1px solid var(--offer-line)", background: over?.background ?? "var(--offer-card)" }}>
        <div aria-hidden style={{ height: 4, background: "linear-gradient(90deg, var(--accent), var(--accent-3), var(--accent-2))" }} />
        <div style={{ padding: "1.6rem 1.4rem 1.4rem" }}>
          <div style={{ display: "flex", justifyContent: "center" }}><IconTile value={content.icon} size={46} /></div>
          <div style={{ fontWeight: 800, fontSize: "1.2rem", margin: "0.9rem 0 0.4rem" }}>{content.title}</div>
          <p style={{ color: "var(--offer-muted)", fontSize: "0.84rem", lineHeight: 1.6, margin: "0 auto 1.1rem", maxWidth: 420 }}><Rich text={content.body} /></p>
          {status}
          {children}
        </div>
      </div>
      {content.pill ? <div style={{ marginTop: "1rem" }}><span className="offer-mono" style={{ display: "inline-block", border: "1px solid var(--offer-line)", background: "var(--offer-card)", color: "var(--offer-muted)", borderRadius: 10, padding: "0.5rem 1rem", fontSize: "0.68rem" }}>👥 {content.pill}</span></div> : null}
    </div>
  );
}

/** The small print under the payment card; the terms open on a click. */
export function Terms({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  if (!text.trim()) return null;
  return (
    <div style={{ maxWidth: 560, margin: "1rem auto 0", textAlign: "center" }}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} style={{ background: "none", border: 0, color: "var(--offer-faint)", fontSize: "0.74rem", cursor: "pointer", textDecoration: "underline" }}>Terms and earnings disclaimer</button>
      {open ? <p style={{ color: "var(--offer-faint)", fontSize: "0.74rem", lineHeight: 1.6, margin: "0.5rem 0 0" }}>{text}</p> : null}
    </div>
  );
}

export function Footer({ text }: { text: string }) {
  return text.trim() ? <div style={{ textAlign: "center", fontSize: "0.66rem", color: "var(--offer-faint)", padding: "3rem 1rem 2rem" }}>{text}</div> : null;
}
