"use client";

import { useState } from "react";
import { fillPlaceholders } from "@/lib/offers/content";
import type { OfferContent } from "@/lib/offers/types";
import { IconTile, Pane, Rich, inr } from "./sections/common";

/** "RUN THE NUMBERS": a heading and a card with a sales-per-month slider, the monthly and yearly income, the break-even month and a sentence. An illustration, and the page says so. */
export function OfferIncomeCalculator({ content, price, over }: { content: OfferContent["calculator"]; price: number; over?: { background: string } }) {
  const min = Math.max(1, Math.min(content.minSales, content.maxSales));
  const max = Math.max(min, content.maxSales);
  const [sales, setSales] = useState(Math.min(max, Math.max(min, content.defaultSales)));

  const monthly = sales * content.perSaleInr;
  // Months to earn back the price: never below 1 (a month's income arrives after a month).
  const months = monthly > 0 ? Math.max(1, Math.ceil(price / monthly)) : 0;
  const month = months ? `Month ${months}` : "—";
  const fill = ((sales - min) / Math.max(1, max - min)) * 100;
  const vars = { sales: String(sales), month, perSale: inr(content.perSaleInr), monthly: inr(monthly) };

  return (
    <div>
      <div style={{ textAlign: "center", marginBottom: "1.1rem" }}>
        <div className="offer-mono" style={{ color: "var(--accent)", fontSize: "0.64rem", fontWeight: 800, letterSpacing: "0.18em" }}>{content.eyebrow}</div>
        <h3 className="offer-heading" style={{ fontSize: "clamp(1.5rem, 5vw, 2.1rem)", fontWeight: 800, margin: "0.4rem 0 0", lineHeight: 1.2 }}><Rich text={content.heading} tone="gradient" /></h3>
      </div>
      <Pane over={over} style={{ maxWidth: 560, margin: "0 auto", padding: "1.2rem" }}>
        <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: "1.1rem" }}>
          <IconTile value="▦" size={36} />
          <div>
            <div style={{ fontWeight: 800, fontSize: "0.95rem" }}>{content.title}</div>
            <div style={{ color: "var(--offer-faint)", fontSize: "0.72rem" }}>{fillPlaceholders(content.sub, vars)}</div>
          </div>
        </div>

        <div style={{ borderTop: "1px solid var(--offer-line)", paddingTop: "1rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
            <span style={{ fontSize: "0.78rem", color: "var(--offer-muted)" }}>Sales per month</span>
            <span className="offer-display" style={{ fontSize: "1.1rem", color: "var(--accent)" }}>{sales} sale{sales === 1 ? "" : "s"}</span>
          </div>
          <input
            type="range" min={min} max={max} value={sales} onChange={(e) => setSales(Number(e.target.value))} aria-label="Sales per month"
            style={{ width: "100%", margin: "0.7rem 0 0.2rem", accentColor: "var(--accent)", background: `linear-gradient(90deg, var(--accent) ${fill}%, var(--offer-line) ${fill}%)`, height: 4, borderRadius: 4, appearance: "none", WebkitAppearance: "none" }}
          />
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.6rem", color: "var(--offer-faint)" }}><span>{min} sale{min === 1 ? "" : "s"}</span><span>{max} sales</span></div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "0.6rem", margin: "1.1rem 0" }}>
          {([[inr(monthly), "Monthly income", "var(--accent)"], [inr(monthly * 12), "Yearly income", "var(--accent-3)"], [month, "Break-even", "var(--accent-2)"]] as const).map(([v, l, c]) => (
            <div key={l} style={{ background: "rgba(255,255,255,0.03)", border: "1px solid var(--offer-line)", borderRadius: 10, padding: "0.7rem 0.3rem", textAlign: "center" }}>
              <div style={{ fontWeight: 800, fontSize: "clamp(0.82rem, 3vw, 1.05rem)", color: c }}>{v}</div>
              <div style={{ fontSize: "0.58rem", color: "var(--offer-faint)", marginTop: 3 }}>{l}</div>
            </div>
          ))}
        </div>

        {content.recoverText ? (
          <p style={{ background: "color-mix(in srgb, var(--accent) 8%, transparent)", border: "1px solid color-mix(in srgb, var(--accent) 28%, transparent)", borderRadius: 10, padding: "0.75rem 0.9rem", margin: 0, fontSize: "0.78rem", color: "var(--offer-muted)", lineHeight: 1.55 }}>
            <Rich text={fillPlaceholders(content.recoverText, { ...vars, price: inr(price) })} tone="accent" />
          </p>
        ) : null}
      </Pane>
    </div>
  );
}
