"use client";

// Pieces every section of the offer page shares. Nothing here writes a colour: it all comes from the CSS variables the page root sets.

import type { CSSProperties, ReactNode } from "react";
import { parseRich } from "@/lib/offers/content";
import type { OfferDesign } from "@/lib/offers/types";

export interface SectionProps { design: OfferDesign }

const GRADIENT_TEXT: CSSProperties = { background: "linear-gradient(90deg, var(--accent), var(--accent-3))", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent", WebkitTextFillColor: "transparent" };

/** Text with **bold** spans. Each part is a React text node, so no markup from the admin can reach the page.
 *  `tone` is how a bold span looks: "strong" (white), "accent" (the main colour) or "gradient" (main colour into the third, as in the section headings). */
export function Rich({ text, tone = "strong" }: { text: string; tone?: "strong" | "accent" | "gradient" }) {
  return (
    <>
      {parseRich(text).map((p, i) =>
        !p.bold ? <span key={i}>{p.text}</span>
          : tone === "gradient" ? <span key={i} style={{ fontWeight: "inherit", ...GRADIENT_TEXT }}>{p.text}</span>
          : tone === "accent" ? <span key={i} style={{ color: "var(--accent)", fontWeight: "inherit" }}>{p.text}</span>
          : <strong key={i} style={{ color: "var(--offer-text)", fontWeight: 800 }}>{p.text}</strong>)}
    </>
  );
}

/** The icon of a list item or a card: a short text (an emoji or a symbol). */
export function Icon({ value, size = "1.1em" }: { value: string; size?: string }) {
  return value ? <span aria-hidden style={{ fontSize: size, lineHeight: 1 }}>{value}</span> : null;
}

/** A small rounded square holding an icon, tinted with one of the three accents. */
export function IconTile({ value, tone = "accent", size = 34 }: { value: string; tone?: "accent" | "second" | "third"; size?: number }) {
  const c = tone === "second" ? "var(--accent-2)" : tone === "third" ? "var(--accent-3)" : "var(--accent)";
  return (
    <span aria-hidden style={{ width: size, height: size, borderRadius: Math.round(size / 3.4), flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center", color: c, background: `color-mix(in srgb, ${c} 13%, transparent)`, border: `1px solid color-mix(in srgb, ${c} 38%, transparent)`, fontSize: size * 0.5 }}>
      {value}
    </span>
  );
}

/** A card with the page's border and fill, optionally with the admin's own background colour. */
export function Pane({ children, style, over }: { children: ReactNode; style?: CSSProperties; over?: { background: string } }) {
  return (
    <div style={{ background: over?.background ?? "var(--offer-card)", border: "1px solid var(--offer-line)", borderRadius: 20, padding: "1.4rem", backdropFilter: "blur(6px)", ...style }}>
      {children}
    </div>
  );
}

/** A card with a gradient border from one accent to another (and optionally a middle one). */
export function GradientPane({ children, from = "var(--accent)", to = "var(--accent-2)", via, over, style, glow = true }: { children: ReactNode; from?: string; to?: string; via?: string; over?: { background: string }; style?: CSSProperties; glow?: boolean }) {
  return (
    <div style={{ padding: 1.5, borderRadius: 22, background: `linear-gradient(135deg, ${from}${via ? `, ${via}` : ""}, ${to})`, boxShadow: glow ? "0 0 46px color-mix(in srgb, var(--accent) 16%, transparent)" : undefined, ...style }}>
      <div style={{ background: over?.background ?? "var(--page-bg)", borderRadius: 21, height: "100%", boxSizing: "border-box" }}>
        <div style={{ background: over?.background ? "transparent" : "var(--offer-card)", borderRadius: 21, height: "100%", padding: "1.6rem", boxSizing: "border-box" }}>{children}</div>
      </div>
    </div>
  );
}

/** The big main-colour button of the payment card (and the look the real payment button is given). */
export const payButtonStyle: CSSProperties = { display: "flex", alignItems: "center", justifyContent: "center", gap: 8, width: "100%", maxWidth: 380, margin: "0 auto", border: 0, borderRadius: 12, padding: "0.95rem 1.4rem", background: "var(--accent)", color: "var(--on-accent)", fontWeight: 900, fontSize: "1rem", cursor: "pointer", boxShadow: "var(--shadow-button)", textDecoration: "none", boxSizing: "border-box" };

/** The button under "Pay Securely & Get Activated": always there. A link when it takes the visitor to sign in, a disabled button when the offer cannot be taken. */
export function PayButton({ label, href, disabled, onClick }: { label: string; href?: string; disabled?: boolean; onClick?: () => void }) {
  const text = <><span aria-hidden>♛</span> {label}</>;
  if (href && !disabled) return <a href={href} style={payButtonStyle}>{text}</a>;
  return <button type="button" disabled={disabled} onClick={onClick} style={{ ...payButtonStyle, ...(disabled ? { opacity: 0.55, cursor: "not-allowed", boxShadow: "none" } : {}) }}>{text}</button>;
}

export const pill = (bg: string, fg: string): CSSProperties => ({ display: "inline-block", background: bg, color: fg, borderRadius: 999, padding: "0.3rem 0.9rem", fontSize: "0.72rem", fontWeight: 800, letterSpacing: "0.06em" });

export const colorOf = (c: "accent" | "second" | "third"): string => (c === "second" ? "var(--accent-2)" : c === "third" ? "var(--accent-3)" : "var(--accent)");
export const inr = (n: number): string => `₹${Math.round(n).toLocaleString("en-IN")}`;

/** A band: a full-width block with the admin's background colour when one is set. */
export function Band({ children, over, style, section }: { children: ReactNode; over?: { background: string }; style?: CSSProperties; section?: string }) {
  return (
    <section data-offer-section={section} style={{ position: "relative", padding: "2.2rem 1rem", ...(over ?? {}), ...style }}>
      <div style={{ maxWidth: 980, margin: "0 auto", position: "relative" }}>{children}</div>
    </section>
  );
}
