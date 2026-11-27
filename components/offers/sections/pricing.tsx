"use client";

import type { OfferContent } from "@/lib/offers/types";
import { GradientPane, IconTile, Rich } from "./common";
import { Stamp } from "./top";

/** The price card: a ribbon on its top edge, a badge and a small stamp in the corners, the title, the price, the bullets and the button. */
export function PriceCard({ content, price, total, over, onCta, ctaDisabled, stamp }: { content: OfferContent["priceCard"]; price: string; total: string; over?: { background: string }; onCta: () => void; ctaDisabled?: boolean; stamp?: OfferContent["stamps"]["items"][number] }) {
  return (
    <div style={{ position: "relative", maxWidth: 560, margin: "1.2rem auto 0", paddingTop: 14 }}>
      {content.chip ? (
        <div className="offer-mono" style={{ position: "absolute", top: 0, left: "50%", transform: "translateX(-50%)", zIndex: 2, background: "var(--accent)", color: "var(--on-accent)", borderRadius: 999, padding: "0.32rem 1rem", fontSize: "0.66rem", fontWeight: 800, letterSpacing: "0.08em", whiteSpace: "nowrap", boxShadow: "0 6px 20px var(--accent-glow)" }}>
          <span aria-hidden>♛ </span>{content.chip}
        </div>
      ) : null}
      <GradientPane from="color-mix(in srgb, var(--accent) 70%, transparent)" to="color-mix(in srgb, var(--accent-2) 70%, transparent)" over={over}>
        <div style={{ position: "relative", textAlign: "left", padding: "0.5rem 0.2rem 0.2rem" }}>
          {stamp ? <Stamp item={stamp} className="offer-stamp-card" style={{ top: -8, right: -4, ["--r" as string]: "10deg" }} /> : null}
          {content.badge ? <span className="offer-mono" style={{ display: "inline-block", border: "1px solid var(--offer-line)", background: "rgba(255,255,255,0.04)", color: "var(--accent)", borderRadius: 8, padding: "0.25rem 0.6rem", fontSize: "0.62rem", fontWeight: 800, letterSpacing: "0.1em" }}>▣ {content.badge}</span> : null}
          <h3 style={{ fontSize: "1.3rem", lineHeight: 1.25, fontWeight: 800, margin: "0.9rem 0 0.5rem", maxWidth: "80%" }}>{content.title}</h3>
          <div className="offer-display" style={{ fontSize: "clamp(2.8rem, 11vw, 3.6rem)", lineHeight: 1, color: "var(--accent)" }}>{price}</div>
          <div style={{ color: "var(--offer-muted)", fontSize: "0.78rem", marginTop: 4 }}>{content.priceNote} <span style={{ color: "var(--offer-faint)" }}>(total {total})</span></div>
          <ul style={{ listStyle: "none", padding: 0, margin: "1.3rem 0", display: "grid", gap: "0.8rem" }}>
            {content.bullets.filter((b) => b.text.trim()).map((b, i) => (
              <li key={i} style={{ display: "flex", gap: 12, alignItems: "center", fontSize: "0.9rem", color: "var(--offer-muted)" }}>
                <IconTile value={b.icon || "✓"} size={30} /><span><Rich text={b.text} /></span>
              </li>
            ))}
          </ul>
          <button type="button" disabled={ctaDisabled} onClick={onCta} style={{ width: "100%", border: 0, borderRadius: 12, padding: "0.95rem 1.2rem", background: "var(--accent)", color: "var(--on-accent)", fontWeight: 900, fontSize: "0.98rem", cursor: ctaDisabled ? "not-allowed" : "pointer", boxShadow: "var(--shadow-button)", opacity: ctaDisabled ? 0.6 : 1 }}>
            ♛ {content.cta}
          </button>
          {content.footnote ? <div style={{ color: "var(--offer-faint)", fontSize: "0.68rem", marginTop: "0.8rem", textAlign: "center" }}>🔒 {content.footnote}</div> : null}
        </div>
      </GradientPane>
    </div>
  );
}

/** Three small boxes: YOU PAY / YOU GET / BONUS. */
export function InfoChips({ content }: { content: OfferContent["chips"] }) {
  if (!content.enabled || !content.items.length) return null;
  return (
    <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.min(3, content.items.length)}, minmax(0, 1fr))`, gap: "0.7rem", maxWidth: 640, margin: "1.2rem auto 0" }}>
      {content.items.slice(0, 6).map((c, i) => (
        <div key={i} style={{ border: "1px solid var(--offer-line)", background: "var(--offer-card)", borderRadius: 12, padding: "0.8rem 0.6rem", textAlign: "center" }}>
          <div className="offer-mono" style={{ fontSize: "0.56rem", letterSpacing: "0.14em", color: "var(--offer-faint)" }}>{c.label}</div>
          <div style={{ fontSize: "0.82rem", fontWeight: 800, marginTop: 4, color: i === 0 ? "var(--accent)" : "var(--offer-text)" }}>{c.value}</div>
        </div>
      ))}
    </div>
  );
}

/** A dashed line with scissors and a short label. */
export function CutDivider({ content }: { content: OfferContent["divider"] }) {
  if (!content.enabled) return null;
  return (
    <div aria-hidden={!content.text} style={{ display: "flex", alignItems: "center", gap: 12, maxWidth: 760, margin: "2.4rem auto 0", color: "var(--offer-faint)" }}>
      <span style={{ fontSize: "1rem" }}>✂</span>
      <span style={{ flex: 1, borderTop: "1px dashed var(--offer-line)" }} />
      {content.text ? <span className="offer-mono" style={{ fontSize: "0.62rem", letterSpacing: "0.16em", fontWeight: 700 }}>{content.text}</span> : null}
      <span style={{ flex: 1, borderTop: "1px dashed var(--offer-line)" }} />
    </div>
  );
}
