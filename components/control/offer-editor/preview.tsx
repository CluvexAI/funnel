"use client";

// The live preview in the offer editor: the real offer page, rendered from the unsaved draft (no iframe, no round trip). Nothing is fetched and no
// payment can start. A "Preview as" switch shows the page the way an eligible reseller, a visitor who is not signed in, an ineligible reseller, and the
// scheduled and ended states see it. Laptop / Mobile changes the width of the frame.

import { useEffect, useMemo, useRef, useState } from "react";
import { ResellerOfferPage, type OfferPageData } from "@/components/offers/offer-page";
import { OfferPayPage } from "@/components/offers/pay-page";
import { OfferThanksPage } from "@/components/offers/thanks-page";
import { funnelPages } from "@/components/offers/claim";
import type { FunnelPage } from "./content-panels";
import { renderOfferContent } from "@/lib/offers/content";
import type { OfferContent, OfferDesign, ResellerOffer } from "@/lib/offers/types";

export type PreviewAs = "eligible" | "signed-out" | "not-eligible" | "scheduled" | "ended";
const AS_LABEL: Record<PreviewAs, string> = { eligible: "Eligible reseller", "signed-out": "Not signed in", "not-eligible": "Not eligible", scheduled: "Before it opens", ended: "After it ends" };

export function OfferPreview({ offer, content, design, scrollTo, page, onPage }: { offer: ResellerOffer; content: OfferContent; design: OfferDesign; scrollTo: { band: string; n: number } | null; page: FunnelPage; onPage: (p: FunnelPage) => void }) {
  const [device, setDevice] = useState<"laptop" | "mobile">("laptop");
  const [as, setAs] = useState<PreviewAs>("eligible");
  const frame = useRef<HTMLDivElement>(null);

  const data = useMemo<OfferPageData>(() => {
    const seatsLeft = offer.limits.totalSeats;
    const rendered = renderOfferContent(content, { pricing: offer.pricing, startsAt: offer.startsAt, endsAt: offer.endsAt, audience: offer.audience, seatsLeft, buyerName: "Asha" });
    // A fixed clock, so the countdown in the preview is steady while you edit.
    const serverNow = as === "scheduled" ? offer.startsAt - 6 * 3_600_000 : as === "ended" ? offer.endsAt + 3_600_000 : Math.min(Math.max(Date.now(), offer.startsAt + 1000), offer.endsAt - 1000);
    return {
      offer: {
        id: offer.id, slug: offer.slug, name: offer.name, startsAt: offer.startsAt, endsAt: offer.endsAt, pricing: offer.pricing,
        limits: { totalSeats: offer.limits.totalSeats, seatsTaken: 0, seatsLeft }, content: rendered, design,
        computedStatus: as === "scheduled" ? "scheduled" : as === "ended" ? "ended" : "live",
      },
      eligibility: as === "not-eligible" ? { eligible: false, reason: "This offer is for accounts whose access has ended." } : { eligible: true },
      user: as === "signed-out" ? null : { name: "Asha Rao", email: "asha@example.com", workspace: "rs_demo" },
      serverNow,
    };
  }, [offer, content, design, as]);

  // Scroll to the section being edited.
  useEffect(() => {
    if (!scrollTo) return;
    const el = frame.current?.querySelector(`[data-offer-section="${scrollTo.band}"]`);
    if (el) (el as HTMLElement).scrollIntoView({ block: "start", behavior: "smooth" });
  }, [scrollTo]);

  return (
    <div style={{ display: "grid", gridTemplateRows: "auto 1fr", height: "100%", minHeight: 0 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", padding: "0 0 8px" }}>
        <div role="tablist" aria-label="Funnel page" style={{ display: "flex", gap: 4 }}>
          {funnelPages(offer.slug).map((p, i) => <button key={p.key} role="tab" aria-selected={page === p.key} type="button" className={page === p.key ? "btn-primary" : "btn-secondary"} onClick={() => onPage(p.key)} style={{ fontSize: "0.74rem", padding: "4px 10px" }}>{i + 1}. {p.label}</button>)}
        </div>
        <div role="group" aria-label="Preview size" style={{ display: "flex", gap: 4 }}>
          {(["laptop", "mobile"] as const).map((d) => <button key={d} type="button" aria-pressed={device === d} className={device === d ? "btn-primary" : "btn-secondary"} onClick={() => setDevice(d)} style={{ fontSize: "0.74rem", padding: "4px 10px" }}>{d === "laptop" ? "Laptop" : "Mobile"}</button>)}
        </div>
        <label style={{ fontSize: "0.74rem", color: "var(--text-secondary)", display: "flex", gap: 6, alignItems: "center" }}>Preview as
          <select className="input" value={as} onChange={(e) => setAs(e.target.value as PreviewAs)} style={{ fontSize: "0.76rem" }}>
            {(Object.keys(AS_LABEL) as PreviewAs[]).map((k) => <option key={k} value={k}>{AS_LABEL[k]}</option>)}
          </select>
        </label>
      </div>
      <div ref={frame} style={{ overflowY: "auto", border: "1px solid var(--border)", borderRadius: 12, background: "#0b0f1a", minHeight: 0 }}>
        <div style={{ width: device === "mobile" ? 390 : "100%", maxWidth: "100%", margin: "0 auto" }}>
          {page === "landing" ? <ResellerOfferPage slug={offer.slug} preview={data} />
            : page === "upload" ? <OfferPayPage slug={offer.slug} preview={{ data: { offer: data.offer, eligibility: data.eligibility, user: { name: "Asha Rao", email: "asha@example.com", workspace: "rs_demo", kind: "reseller" } }, quote: null, paidOrder: { id: "sub_demo", status: "paid", amountMinor: Math.round(offer.pricing.basePriceInr * (1 + offer.pricing.gstPercent / 100) * 100), gateway: "razorpay" } }} />
            : <OfferThanksPage slug={offer.slug} preview={{ offer: data.offer }} />}
        </div>
      </div>
      {device === "mobile" ? <p style={{ fontSize: "0.68rem", color: "var(--text-muted)", margin: "6px 0 0" }}>The mobile frame shows the narrow width. Check the real phone layout on the live page too.</p> : null}
    </div>
  );
}
