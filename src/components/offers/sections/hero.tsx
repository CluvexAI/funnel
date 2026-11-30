"use client";

import type { ReactNode } from "react";
import type { OfferContent } from "@/lib/offers/types";
import { Rich, type SectionProps } from "./common";

/** The pass: tilted, in the main colour, two halves with a dashed tear line and a notch at each end of it. */
export function Ticket({ content }: { content: OfferContent["hero"]["ticket"] }) {
  if (!content.enabled) return null;
  const dark = "var(--on-accent)";
  const notch: React.CSSProperties = { position: "absolute", left: "58%", width: 18, height: 18, borderRadius: "50%", background: "var(--page-bg)", transform: "translateX(-50%)" };
  return (
    <div style={{ maxWidth: 380, margin: "1.8rem auto 0", transform: "rotate(-2.5deg)", filter: "drop-shadow(0 14px 32px var(--accent-glow))" }}>
      <div style={{ position: "relative", background: "var(--accent)", color: dark, borderRadius: 14, display: "grid", gridTemplateColumns: "58% 42%", overflow: "hidden", textAlign: "left" }}>
        <span aria-hidden style={{ ...notch, top: -9 }} /><span aria-hidden style={{ ...notch, bottom: -9 }} />
        <div style={{ padding: "0.9rem 1rem 0.9rem 1.2rem" }}>
          <div className="offer-mono" style={{ fontSize: "0.52rem", fontWeight: 800, letterSpacing: "0.16em", opacity: 0.8 }}>{content.label}</div>
          <div className="offer-display" style={{ fontSize: "clamp(2.2rem, 9vw, 3rem)", lineHeight: 1, margin: "0.2rem 0 0.35rem" }}>{content.big}</div>
          <div className="offer-mono" style={{ fontSize: "0.56rem", fontWeight: 800, letterSpacing: "0.14em" }}>{content.footer}</div>
        </div>
        <div style={{ borderLeft: "2px dashed color-mix(in srgb, currentColor 45%, transparent)", padding: "0.9rem 1rem", display: "flex", flexDirection: "column", justifyContent: "center", gap: 2 }}>
          <div className="offer-mono" style={{ fontSize: "0.52rem", fontWeight: 800, letterSpacing: "0.16em", opacity: 0.8 }}>{content.validLabel}</div>
          <div className="offer-display" style={{ fontSize: "1.45rem", lineHeight: 1.05 }}>{content.validValue}</div>
          <div className="offer-mono" style={{ fontSize: "0.52rem", fontWeight: 800, letterSpacing: "0.1em" }}>{content.validNote}</div>
        </div>
      </div>
    </div>
  );
}

/** The top of the page: pill, kicker, the two-line headline, the sentence under it, the ticket, the help pill and the countdown (passed in). */
export function Hero({ content, design, countdown }: { content: OfferContent["hero"]; countdown: ReactNode } & SectionProps) {
  const longest = Math.max(content.headline[0].length, content.headline[1].length, 8);
  // A long edit shrinks the type instead of overflowing: the size falls as the longer line grows, and never passes 14vw on a phone.
  const size = `min(${Math.max(1.7, Math.min(6.2, 78 / longest)).toFixed(2)}rem, 14vw)`;
  const grad: React.CSSProperties = design.headlineGradient
    ? { background: "linear-gradient(90deg, var(--accent), var(--accent-3))", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent", WebkitTextFillColor: "transparent" }
    : { color: "var(--accent)" };
  return (
    <div style={{ textAlign: "center", position: "relative" }}>
      {content.pill ? (
        <span className="offer-mono" style={{ display: "inline-flex", alignItems: "center", gap: 7, border: "1px solid color-mix(in srgb, var(--accent) 40%, transparent)", background: "color-mix(in srgb, var(--accent) 8%, transparent)", color: "var(--accent)", borderRadius: 999, padding: "0.35rem 0.95rem", fontSize: "0.66rem", fontWeight: 700, letterSpacing: "0.06em" }}>
          <span aria-hidden>▦</span>{content.pill}
        </span>
      ) : null}
      {content.kicker ? <div style={{ color: "var(--offer-muted)", fontSize: "1.02rem", margin: "1.1rem 0 0.1rem" }}>{content.kicker}</div> : null}
      <h1 className="offer-display" style={{ fontSize: size, lineHeight: 1, margin: "0.2rem 0 1rem", textTransform: "uppercase", letterSpacing: "0.005em" }}>
        <span style={{ display: "block", ...grad }}>{content.headline[0]}</span>
        <span style={{ display: "block", color: "var(--offer-text)" }}>{content.headline[1]}</span>
      </h1>
      {content.sub ? <p style={{ color: "var(--offer-muted)", fontSize: "0.98rem", lineHeight: 1.65, maxWidth: 560, margin: "0 auto" }}><Rich text={content.sub} /></p> : null}
      <Ticket content={content.ticket} />
      {content.helpPill.enabled && content.helpPill.text ? (
        <div style={{ marginTop: "1.5rem" }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 7, border: "1px solid color-mix(in srgb, var(--accent) 38%, transparent)", background: "color-mix(in srgb, var(--accent) 7%, transparent)", color: "var(--accent)", borderRadius: 999, padding: "0.4rem 1rem", fontSize: "0.78rem", fontWeight: 700 }}>
            <span aria-hidden>♡</span>{content.helpPill.text}
          </span>
        </div>
      ) : null}
      {countdown}
      {content.validity?.enabled && content.validity.text?.trim() ? (
        <div className="offer-mono" style={{ color: "var(--offer-muted)", fontSize: "0.72rem", letterSpacing: "0.04em", marginTop: "-0.3rem" }}>{content.validity.text}</div>
      ) : null}
    </div>
  );
}
