"use client";

import type { OfferContent } from "@/lib/offers/types";
import { Icon, colorOf, type SectionProps } from "./common";

type StampItem = OfferContent["stamps"]["items"][number];

/** The bar at the very top: one line in the first accent. */
export function TopBar({ content }: { content: OfferContent["topBar"] }) {
  if (!content.enabled || !content.text.trim()) return null;
  return (
    <div style={{ background: "var(--accent)", color: "var(--on-accent)", textAlign: "center", padding: "0.45rem 1rem", fontSize: "0.74rem", fontWeight: 800, letterSpacing: "0.05em" }}>
      <Icon value={content.icon} /> <span className="offer-mono">{content.text}</span>
    </div>
  );
}

/** The scrolling ticker under the bar: dark, with the phrases in the main colour and a second-colour star between them. Stops under "reduce motion". */
export function Marquee({ content, design }: { content: OfferContent["marquee"] } & SectionProps) {
  if (!design.marquee) return null;
  const row = content.items.filter((t) => t.trim());
  if (!row.length) return null;
  return (
    <div className="offer-marquee" aria-hidden="true">
      <div className="offer-marquee-track offer-mono">
        {[...row, ...row, ...row, ...row].map((t, i) => <span key={i}>{t} <span style={{ color: "var(--accent-2)", margin: "0 0.4rem" }}>✦</span></span>)}
      </div>
    </div>
  );
}

/** One round stamp: a small line, a big line, a small line. */
export function Stamp({ item, style, className = "" }: { item: StampItem; style?: React.CSSProperties; className?: string }) {
  return (
    <div className={`offer-stamp ${className}`} style={{ color: colorOf(item.color), ...style }}>
      <span className="offer-stamp-s">{item.line1}</span>
      <span className="offer-stamp-b">{item.line2}</span>
      <span className="offer-stamp-s">{item.line3}</span>
    </div>
  );
}

const SPOTS: { top: string; left?: string; right?: string; r: string; small?: boolean }[] = [
  { top: "2%", left: "2.5%", r: "-10deg" },
  { top: "3%", right: "2.5%", r: "9deg" },
  { top: "17%", left: "9%", r: "7deg", small: true },
  { top: "16%", right: "9%", r: "-7deg", small: true },
];

/** The four floating stamps behind the headline (the two small ones are hidden on a phone). */
export function Stamps({ content, design }: { content: OfferContent["stamps"] } & SectionProps) {
  if (!design.stamps || !content.enabled) return null;
  return (
    <div aria-hidden="true" className="offer-stamps-hero" style={{ position: "absolute", inset: 0, height: 720, overflow: "hidden", pointerEvents: "none" }}>
      {content.items.slice(0, 4).map((s, i) => {
        const spot = SPOTS[i];
        return <Stamp key={i} item={s} className={spot.small ? "offer-stamp-sm offer-stamp-extra" : ""} style={{ top: spot.top, left: spot.left, right: spot.right, ["--r" as string]: spot.r, animationDelay: `${i * 0.9}s` }} />;
      })}
    </div>
  );
}
