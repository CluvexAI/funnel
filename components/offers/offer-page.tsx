"use client";

// Reseller offer landing page (/offer/<slug>). A thin shell: it loads the offer (or takes a draft to preview), turns the design into CSS variables on the
// page root, and lays out the sections in order. All writing is in `content`, all colour in `design`; nothing here is a hard-coded colour.
// States: loading, error, scheduled, live, ended, paused, signed out, not eligible. In `preview` nothing is fetched and no payment can start.

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { OfferCountdown } from "./countdown";
import { OfferIncomeCalculator } from "./income-calculator";
import { SubscriptionPay } from "@/components/billing/subscription-pay";
import { afterPaymentUrl, claimOffer } from "./claim";
import { offerCssVars, bandStyle, cardStyle } from "@/lib/offers/design";
import type { EffectiveOfferStatus, OfferEligibility, PublicOfferPayload } from "@/lib/offers/types";
import { Band, PayButton, inr, payButtonStyle } from "./sections/common";
import { Marquee, Stamps, TopBar } from "./sections/top";
import { Hero } from "./sections/hero";
import { CutDivider, InfoChips, PriceCard } from "./sections/pricing";
import { FounderCard } from "./sections/founder";
import { ClosingCard, Footer, FinalPayCard, Terms } from "./sections/closing";

export interface OfferPageData {
  offer: PublicOfferPayload;
  eligibility: OfferEligibility;
  user: { name: string; email: string; workspace: string; accountState?: string; kind?: "admin" | "reseller" } | null;
  serverNow: number;
}

interface OfferPageProps {
  slug: string;
  /** The editor's draft: shown as is, with no fetch and no payment. */
  preview?: OfferPageData;
}

const centered: React.CSSProperties = { minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#050811", color: "#94a3b8" };

export function ResellerOfferPage({ slug, preview }: OfferPageProps) {
  const [fetched, setFetched] = useState<OfferPageData | null>(null);
  const [loading, setLoading] = useState(!preview);
  const [error, setError] = useState("");
  const [expired, setExpired] = useState(false);
  const [claimBusy, setClaimBusy] = useState(false);
  const [claimError, setClaimError] = useState("");
  const [claimLink, setClaimLink] = useState<{ href: string; label: string } | null>(null);
  const checkoutRef = useRef<HTMLDivElement>(null);
  const data = preview ?? fetched;

  useEffect(() => {
    if (preview) return;
    let alive = true;
    fetch(`/api/offers/${slug}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((res) => {
        if (!alive) return;
        if (res.ok) { setFetched(res as OfferPageData); setError(""); } else setError(res.error ?? "Offer not found.");
        setLoading(false);
      })
      .catch(() => { if (alive) { setError("Couldn't reach server. Please check your internet connection."); setLoading(false); } });
    return () => { alive = false; };
  }, [slug, preview]);

  const vars = useMemo(() => (data ? offerCssVars(data.offer.design) : {}), [data]);

  if (loading) return <div style={centered}><p style={{ fontSize: "1rem" }}>Loading exclusive offer…</p></div>;

  if (error || !data) {
    return (
      <div style={{ ...centered, flexDirection: "column", color: "#f8fafc", padding: "2rem" }}>
        <div style={{ maxWidth: 440, textAlign: "center", background: "rgba(15, 23, 42, 0.8)", border: "1px solid rgba(239, 68, 68, 0.3)", borderRadius: 16, padding: "2rem" }}>
          <h2 style={{ fontSize: "1.3rem", fontWeight: 700, color: "#f87171", marginBottom: "0.5rem" }}>Offer Unavailable</h2>
          <p style={{ fontSize: "0.88rem", color: "#94a3b8", lineHeight: 1.5, marginBottom: "1.5rem" }}>{error || "This reseller offer could not be loaded or has expired."}</p>
          <Link href="/reselling" className="btn-primary" style={{ display: "inline-block" }}>Return to Dashboard</Link>
        </div>
      </div>
    );
  }

  const { offer, eligibility, user, serverNow } = data;
  const { content, design } = offer;
  const status: EffectiveOfferStatus = expired && offer.computedStatus === "live" ? "ended" : offer.computedStatus;
  const isLive = status === "live";
  const price = inr(offer.pricing.basePriceInr);
  const total = inr(offer.pricing.basePriceInr * (1 + offer.pricing.gstPercent / 100));
  // "Claim This Offer" and "Claim Your Offer Now": see claim.ts. (In the editor preview they do nothing.)
  const paidPage = (id?: string) => afterPaymentUrl(offer.slug, id);
  const goPay = () => {
    if (preview || claimBusy) return;
    claimOffer({
      slug: offer.slug, user, navigate: (u) => window.location.assign(u), setBusy: setClaimBusy,
      showError: (m, link) => { setClaimError(m); setClaimLink(link ?? null); },
      clearError: () => { setClaimError(""); setClaimLink(null); },
    });
  };
  // Back from Stripe or PayPal: the payment is confirmed here, then the buyer goes to the screenshot page.
  const returning = !preview && !!user && /[?&](sub_session|sub_paypal|sub_cancelled)=/.test(window.location.search);

  const countdown = status === "scheduled"
    ? <OfferCountdown endsAt={offer.startsAt} serverNow={serverNow} label="OFFER OPENS IN" frozen={!!preview} onExpire={() => window.location.reload()} />
    : isLive && content.hero.countdown.enabled
      ? <OfferCountdown endsAt={offer.endsAt} serverNow={serverNow} label={content.hero.countdown.label} frozen={!!preview} onExpire={() => setExpired(true)} />
      : !isLive ? <p role="status" style={{ color: "var(--accent-2)", fontWeight: 800, margin: "1.2rem 0" }}>{status === "paused" ? "This offer is paused right now." : "This offer window has closed."}</p> : null;

  const closedNote = !isLive ? (
    <div role="status" style={{ textAlign: "center", color: "var(--offer-muted)", padding: "1rem" }}>
      {status === "scheduled" ? "This offer has not opened yet. Come back when the countdown ends." : status === "paused" ? "This offer is paused right now." : "This offer window has closed."}
    </div>
  ) : null;

  const caption = (text: string, danger = false) => <p role={danger ? "alert" : undefined} style={{ textAlign: "center", fontSize: "0.82rem", lineHeight: 1.5, margin: "0 0 0.8rem", color: danger ? "#f87171" : "var(--offer-muted)" }}>{text}</p>;
  // The main button is always under the title and text, as in the design. It pays when the visitor can, takes them to sign in when they are not signed in,
  // and is switched off (with the reason above it) when the offer cannot be taken.
  const payArea = returning ? (
    <SubscriptionPay purpose="reseller" offerSlug={offer.slug} returnTo="offer" hideHeader onPaid={() => window.location.assign(paidPage())} buttonLabel={`♛ ${content.final.cta}`} buttonStyle={payButtonStyle} style={{ background: "transparent", border: "none", padding: 0 }} />
  ) : !isLive ? (
    <PayButton label={content.final.cta} disabled />
  ) : preview ? (
    <>
      {!user ? caption("Visitors who are not signed in are taken to Sign in from this button.") : !eligibility.eligible ? caption(`Not available: ${eligibility.reason ?? ""}`, true) : caption("Payment is off in the preview.")}
      <PayButton label={content.final.cta} disabled={!!user && !eligibility.eligible} />
    </>
  ) : !user ? (
    <>{caption("Sign in to your reseller account to claim this offer.")}<PayButton label={content.final.cta} href={`/reseller/login?next=${encodeURIComponent(`/offer/${offer.slug}/pay`)}`} /></>
  ) : user.kind === "admin" ? (
    <>{caption("You are signed in as an admin, so payments are off here. Resellers can pay from this card.")}<PayButton label={content.final.cta} href={`/offer/${encodeURIComponent(offer.slug)}/pay`} /></>
  ) : !eligibility.eligible ? (
    <>{caption(`Not available: ${eligibility.reason ?? ""}`, true)}<PayButton label={content.final.cta} disabled /></>
  ) : (
    <SubscriptionPay purpose="reseller" offerSlug={offer.slug} returnTo="offer" hideHeader onPaid={() => window.location.assign(paidPage())} buttonLabel={`♛ ${content.final.cta}`} buttonStyle={payButtonStyle} style={{ background: "transparent", border: "none", padding: 0 }} />
  );

  const noPay = !isLive || claimBusy;
  return (
    <div className="offer-root" style={vars as React.CSSProperties}>
      {claimBusy || claimError ? (
        <div role={claimError ? "alert" : "status"} style={{ position: "fixed", top: 14, left: "50%", transform: "translateX(-50%)", zIndex: 60, maxWidth: "min(92vw, 520px)", padding: "0.7rem 1.1rem", borderRadius: 12, fontSize: "0.88rem", fontWeight: 700, textAlign: "center", background: claimError ? "#3b1218" : "var(--offer-card)", color: claimError ? "#fca5a5" : "var(--offer-text)", border: `1px solid ${claimError ? "#7f1d1d" : "var(--offer-line)"}`, boxShadow: "0 10px 30px rgba(0,0,0,0.4)" }}>
          {claimError ? <>{claimError}{claimLink ? <> <a href={claimLink.href} style={{ color: "inherit", textDecoration: "underline", marginLeft: 6 }}>{claimLink.label} →</a></> : null} <button type="button" onClick={() => { setClaimError(""); setClaimLink(null); }} aria-label="Close" style={{ marginLeft: 8, background: "none", border: 0, color: "inherit", cursor: "pointer", fontSize: "1rem" }}>×</button></> : "Opening the payment window…"}
        </div>
      ) : null}
      {design.grid ? <div className="offer-grid-bg" aria-hidden="true" /> : null}
      {design.aurora ? <><div className="offer-aurora" aria-hidden="true" /><div className="offer-aurora-2" aria-hidden="true" /></> : null}

      <div className="offer-zoom" style={{ position: "relative" }}>
        <TopBar content={content.topBar} />
        <Marquee content={content.marquee} design={design} />

        <Band section="hero" over={bandStyle(design, "hero")} style={{ paddingTop: "2.6rem" }}>
          <Stamps content={content.stamps} design={design} />
          <Hero content={content.hero} design={design} countdown={countdown} />
        </Band>

        <Band section="pricing" over={bandStyle(design, "pricing")}>
          <PriceCard content={content.priceCard} price={price} total={total} over={cardStyle(design, "priceCard")} onCta={goPay} ctaDisabled={noPay} stamp={design.stamps && content.stamps.enabled ? content.stamps.items[0] : undefined} />
          <InfoChips content={content.chips} />
          <CutDivider content={content.divider} />
        </Band>

        {content.founder.enabled ? <Band section="founder" over={bandStyle(design, "founder")}><FounderCard content={content.founder} over={cardStyle(design, "founderCard")} /></Band> : null}

        {content.calculator.enabled ? (
          <Band section="calculator" over={bandStyle(design, "calculator")}>
            <div style={{ maxWidth: 660, margin: "0 auto" }}><OfferIncomeCalculator content={content.calculator} price={offer.pricing.basePriceInr} over={cardStyle(design, "calcCard")} /></div>
          </Band>
        ) : null}

        {content.closing.enabled ? <Band section="closing" over={bandStyle(design, "closing")}><ClosingCard content={content.closing} over={cardStyle(design, "closingCard")} onCta={goPay} ctaDisabled={noPay} /></Band> : null}

        <Band section="final" over={bandStyle(design, "final")}>
          <div ref={checkoutRef}>
            <FinalPayCard content={content.final} over={cardStyle(design, "finalCard")} status={closedNote}>{payArea}</FinalPayCard>
          </div>
          {user ? <p style={{ textAlign: "center", fontSize: "0.74rem", color: "var(--offer-faint)", marginTop: "0.9rem" }}>Signed in as <b style={{ color: "var(--offer-text)" }}>{user.name}</b></p> : null}
          <Terms text={content.terms.text} />
        </Band>

        <Footer text={content.footer.text} />
      </div>
    </div>
  );
}
