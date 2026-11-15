"use client";

// Dynamic reseller offer landing page.
// Matches the visual architecture of Cluvex Reseller Batch Offer (neon matrix theme,
// boarding-pass batch ticket, live countdown, income calculator, founder commitment, and embedded checkout).

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { OfferCountdown } from "./countdown";
import { OfferIncomeCalculator } from "./income-calculator";
import { SubscriptionPay } from "@/components/billing/subscription-pay";
import type { PublicOfferPayload, OfferEligibility } from "@/lib/offers/types";

interface OfferPageProps {
  initialData?: {
    offer: PublicOfferPayload;
    eligibility: OfferEligibility;
    user: { name: string; email: string; workspace: string; accountState?: string } | null;
    serverNow: number;
  };
  slug: string;
}

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

export function ResellerOfferPage({ initialData, slug }: OfferPageProps) {
  const [data, setData] = useState(initialData ?? null);
  const [loading, setLoading] = useState(!initialData);
  const [error, setError] = useState("");
  const checkoutRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (initialData) return;
    let alive = true;
    fetch(`/api/offers/${slug}`)
      .then((r) => r.json())
      .then((res) => {
        if (!alive) return;
        if (res.ok) {
          setData(res);
          setError("");
        } else {
          setError(res.error ?? "Offer not found.");
        }
        setLoading(false);
      })
      .catch(() => {
        if (alive) {
          setError("Couldn't reach server. Please check your internet connection.");
          setLoading(false);
        }
      });
    return () => {
      alive = false;
    };
  }, [slug, initialData]);

  const scrollToCheckout = () => {
    checkoutRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  if (loading) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#050811", color: "#94a3b8" }}>
        <p style={{ fontSize: "1rem" }}>Loading exclusive offer…</p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: "#050811", color: "#f8fafc", padding: "2rem" }}>
        <div style={{ maxWidth: 440, textAlign: "center", background: "rgba(15, 23, 42, 0.8)", border: "1px solid rgba(239, 68, 68, 0.3)", borderRadius: 16, padding: "2rem" }}>
          <h2 style={{ fontSize: "1.3rem", fontWeight: 700, color: "#f87171", marginBottom: "0.5rem" }}>Offer Unavailable</h2>
          <p style={{ fontSize: "0.88rem", color: "#94a3b8", lineHeight: 1.5, marginBottom: "1.5rem" }}>
            {error || "This reseller offer could not be loaded or has expired."}
          </p>
          <Link href="/reselling" className="btn-primary" style={{ display: "inline-block" }}>
            Return to Dashboard
          </Link>
        </div>
      </div>
    );
  }

  const { offer, eligibility, user, serverNow } = data;
  const content = offer.content;
  const isEnded = offer.computedStatus === "ended";
  const isPaused = offer.computedStatus === "paused";
  const isScheduled = offer.computedStatus === "scheduled";
  const isLive = offer.computedStatus === "live";

  const totalWithGst = Math.round(offer.pricing.basePriceInr * (1 + offer.pricing.gstPercent / 100));

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "#060913",
        color: "#f8fafc",
        fontFamily: "var(--font-sans, system-ui, -apple-system, sans-serif)",
        position: "relative",
        overflowX: "hidden",
      }}
    >
      {/* Background Cyber Grid & Glows */}
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: 0,
          backgroundImage: `
            linear-gradient(to right, rgba(255, 255, 255, 0.03) 1px, transparent 1px),
            linear-gradient(to bottom, rgba(255, 255, 255, 0.03) 1px, transparent 1px)
          `,
          backgroundSize: "40px 40px",
          pointerEvents: "none",
        }}
      />
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          top: "10%",
          left: "50%",
          transform: "translateX(-50%)",
          width: 800,
          height: 600,
          background: "radial-gradient(circle, rgba(163, 230, 53, 0.06) 0%, rgba(56, 189, 248, 0.03) 50%, transparent 70%)",
          filter: "blur(60px)",
          pointerEvents: "none",
        }}
      />

      {/* Top Neon Marquee Ticker */}
      {content.topBannerText ? (
        <div
          style={{
            background: "#a3e635",
            color: "#050811",
            padding: "6px 0",
            overflow: "hidden",
            whiteSpace: "nowrap",
            fontSize: "0.72rem",
            fontWeight: 900,
            letterSpacing: "0.12em",
            textTransform: "uppercase",
            boxShadow: "0 0 20px rgba(163, 230, 53, 0.4)",
            position: "relative",
            zIndex: 10,
          }}
        >
          <div style={{ display: "inline-block", animation: "marquee 25s linear infinite" }}>
            {[...Array(6)].map((_, i) => (
              <span key={i} style={{ margin: "0 2rem" }}>
                ⚡ {content.topBannerText} ✦ {inr(offer.pricing.creditsGrant)} CREDITS + {offer.pricing.accessDays} DAYS ACCESS ✦
              </span>
            ))}
          </div>
        </div>
      ) : null}

      <div style={{ maxWidth: 960, margin: "0 auto", padding: "3rem 1.25rem 6rem", position: "relative", zIndex: 5 }}>
        {/* Top Header Badge & Navigation */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "2.5rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ fontSize: "1.2rem", fontWeight: 900, color: "#a3e635", letterSpacing: "0.05em" }}>
              CLUVEX
            </span>
            <span style={{ fontSize: "0.68rem", fontWeight: 700, background: "rgba(255, 255, 255, 0.1)", padding: "2px 8px", borderRadius: 4 }}>
              RESELLER SPECIAL
            </span>
          </div>

          {user ? (
            <div style={{ fontSize: "0.76rem", color: "#94a3b8" }}>
              Signed in as <b style={{ color: "#f8fafc" }}>{user.name}</b>
            </div>
          ) : (
            <Link
              href={`/sign-in?returnTo=/offer/${offer.slug}`}
              className="btn-secondary"
              style={{ fontSize: "0.74rem", padding: "4px 10px" }}
            >
              Sign In to Claim
            </Link>
          )}
        </div>

        {/* Hero Section */}
        <div style={{ textAlign: "center", marginBottom: "2rem" }}>
          {content.badgeText ? (
            <div
              style={{
                display: "inline-block",
                padding: "6px 16px",
                borderRadius: 50,
                background: "rgba(59, 130, 246, 0.1)",
                border: "1px solid rgba(59, 130, 246, 0.3)",
                color: "#60a5fa",
                fontSize: "0.75rem",
                fontWeight: 700,
                letterSpacing: "0.04em",
                marginBottom: "1.25rem",
              }}
            >
              {content.badgeText}
            </div>
          ) : null}

          <h1
            style={{
              fontSize: "clamp(2rem, 5.5vw, 3.4rem)",
              fontWeight: 900,
              lineHeight: 1.1,
              letterSpacing: "-0.03em",
              margin: "0 0 1rem",
              textTransform: "uppercase",
            }}
          >
            <span
              style={{
                background: "linear-gradient(135deg, #a3e635 0%, #38bdf8 100%)",
                WebkitBackgroundClip: "text",
                WebkitTextFillColor: "transparent",
                display: "block",
              }}
            >
              {content.headline?.split(".")[0] || `BUY ${inr(offer.pricing.basePriceInr)} CREDITS`}.
            </span>
            <span style={{ color: "#ffffff", display: "block" }}>
              {content.headline?.split(".")[1] || "GET 1 YEAR FREE."}
            </span>
          </h1>

          <p
            style={{
              fontSize: "clamp(0.9rem, 2vw, 1.05rem)",
              color: "#94a3b8",
              maxWidth: 680,
              margin: "0 auto 2rem",
              lineHeight: 1.6,
            }}
          >
            {content.subheadline}
          </p>
        </div>

        {/* Boarding Pass / Batch Ticket Visual */}
        <div
          style={{
            maxWidth: 420,
            margin: "0 auto 1.5rem",
            background: "#a3e635",
            color: "#050811",
            borderRadius: 16,
            padding: "1.25rem 1.5rem",
            position: "relative",
            boxShadow: "0 10px 30px rgba(163, 230, 53, 0.25)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          {/* Perforation decorative circles */}
          <div
            aria-hidden="true"
            style={{
              position: "absolute",
              left: -10,
              top: "50%",
              transform: "translateY(-50%)",
              width: 20,
              height: 20,
              borderRadius: "50%",
              background: "#060913",
            }}
          />
          <div
            aria-hidden="true"
            style={{
              position: "absolute",
              right: -10,
              top: "50%",
              transform: "translateY(-50%)",
              width: 20,
              height: 20,
              borderRadius: "50%",
              background: "#060913",
            }}
          />

          <div>
            <div style={{ fontSize: "1.75rem", fontWeight: 900, lineHeight: 1 }}>{content.ticketDateText}</div>
            <div style={{ fontSize: "0.68rem", fontWeight: 800, letterSpacing: "0.08em", opacity: 0.8, marginTop: 4 }}>
              {content.ticketSubtitle}
            </div>
          </div>

          <div style={{ borderLeft: "2px dashed rgba(5, 8, 17, 0.3)", paddingLeft: "1.25rem", textAlign: "right" }}>
            <div style={{ fontSize: "0.95rem", fontWeight: 900 }}>{content.ticketLabel}</div>
            <div style={{ fontSize: "0.68rem", fontWeight: 700, opacity: 0.75, marginTop: 2 }}>
              TICKET #{offer.slug.toUpperCase()}
            </div>
            {/* Barcode representation */}
            <div style={{ display: "flex", gap: 2, justifyContent: "flex-end", marginTop: 6, opacity: 0.7 }}>
              {[3, 1, 4, 2, 1, 3, 2, 4, 1, 2, 3, 1].map((w, idx) => (
                <div key={idx} style={{ width: w, height: 16, background: "#050811" }} />
              ))}
            </div>
          </div>
        </div>

        {/* Micro Banner Under Ticket */}
        <div style={{ textAlign: "center", marginBottom: "1rem" }}>
          <span
            style={{
              fontSize: "0.76rem",
              fontWeight: 700,
              color: "#a3e635",
              background: "rgba(163, 230, 53, 0.08)",
              border: "1px solid rgba(163, 230, 53, 0.25)",
              padding: "4px 14px",
              borderRadius: 30,
            }}
          >
            ⚡ {offer.limits.seatsLeft ?? 10} Seats reserved for your cohort. Claim your ticket below.
          </span>
        </div>

        {/* Live Countdown Timer */}
        <OfferCountdown
          endsAt={offer.endsAt}
          serverNow={serverNow}
          label={isEnded ? "OFFER EXPIRED" : isScheduled ? "OPENS IN" : "BATCH EXPIRES IN"}
        />

        {/* Main Pricing Offer Card */}
        <div
          style={{
            maxWidth: 480,
            margin: "2rem auto",
            background: "rgba(11, 17, 33, 0.95)",
            border: "2px solid #a3e635",
            borderRadius: 20,
            padding: "2rem 1.75rem",
            position: "relative",
            boxShadow: "0 0 40px rgba(163, 230, 53, 0.15)",
          }}
        >
          {/* Top Badges */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem" }}>
            <span
              style={{
                fontSize: "0.68rem",
                fontWeight: 800,
                background: "rgba(163, 230, 53, 0.15)",
                color: "#a3e635",
                padding: "3px 10px",
                borderRadius: 20,
                textTransform: "uppercase",
              }}
            >
              {offer.limits.totalSeats
                ? `ONLY ${offer.limits.totalSeats} TICKETS ISSUED · ${offer.limits.seatsLeft} LEFT`
                : "LIMITED TIME COHORT"}
            </span>
            <span
              style={{
                fontSize: "0.68rem",
                fontWeight: 800,
                color: "#38bdf8",
                background: "rgba(56, 189, 248, 0.1)",
                padding: "3px 10px",
                borderRadius: 20,
              }}
            >
              100% FREE SOFTWARE
            </span>
          </div>

          <h2 style={{ fontSize: "1.2rem", fontWeight: 800, color: "#f8fafc", margin: "0 0 0.5rem" }}>
            {inr(offer.pricing.creditsGrant)} Credits + {Math.round(offer.pricing.accessDays / 30)} Mo Software Access FREE
          </h2>

          <div style={{ margin: "1rem 0 1.5rem" }}>
            <div style={{ fontSize: "2.5rem", fontWeight: 900, color: "#a3e635", lineHeight: 1 }}>
              {inr(offer.pricing.basePriceInr)}
            </div>
            <div style={{ fontSize: "0.78rem", color: "#94a3b8", marginTop: 4 }}>
              + {offer.pricing.gstPercent}% GST (Fully recoverable input credit)
            </div>
          </div>

          {/* Value Checklist */}
          <ul style={{ listStyle: "none", padding: 0, margin: "0 0 2rem", display: "grid", gap: "0.85rem" }}>
            {content.highlights.map((h, i) => (
              <li key={i} style={{ display: "flex", alignItems: "flex-start", gap: 10, fontSize: "0.84rem", color: "#cbd5e1", lineHeight: 1.4 }}>
                <span style={{ color: "#a3e635", fontWeight: 900, flexShrink: 0 }}>✓</span>
                <span>{h}</span>
              </li>
            ))}
          </ul>

          {/* Primary CTA Button */}
          {isLive ? (
            <button
              onClick={scrollToCheckout}
              className="btn-primary"
              style={{
                width: "100%",
                padding: "1rem",
                fontSize: "1rem",
                fontWeight: 900,
                background: "#a3e635",
                color: "#050811",
                border: "none",
                borderRadius: 12,
                cursor: "pointer",
                boxShadow: "0 6px 20px rgba(163, 230, 53, 0.35)",
                letterSpacing: "0.02em",
              }}
            >
              ⚡ {content.ctaText || "Claim This Offer"}
            </button>
          ) : (
            <div
              style={{
                padding: "0.85rem",
                background: "rgba(239, 68, 68, 0.1)",
                border: "1px solid rgba(239, 68, 68, 0.3)",
                borderRadius: 10,
                textAlign: "center",
                color: "#f87171",
                fontSize: "0.85rem",
                fontWeight: 700,
              }}
            >
              {isEnded ? "This offer window has closed." : isPaused ? "This offer is currently paused." : "This offer opens soon."}
            </div>
          )}

          <p style={{ fontSize: "0.72rem", color: "#64748b", textAlign: "center", margin: "1rem 0 0" }}>
            30-day money-back guarantee with zero risk.
          </p>
        </div>

        {/* Proof Pills */}
        <div style={{ display: "flex", justifyContent: "center", gap: "0.75rem", flexWrap: "wrap", margin: "2rem 0 3.5rem" }}>
          {[
            `${inr(offer.pricing.creditsGrant)} in Credits`,
            `${Math.round(offer.pricing.accessDays / 30)} Months Free Access`,
            "3 Sales Guarantee",
          ].map((pill, idx) => (
            <div
              key={idx}
              style={{
                padding: "8px 18px",
                background: "rgba(15, 23, 42, 0.7)",
                border: "1px solid rgba(255, 255, 255, 0.08)",
                borderRadius: 30,
                fontSize: "0.78rem",
                fontWeight: 700,
                color: "#cbd5e1",
              }}
            >
              ✓ {pill}
            </div>
          ))}
        </div>

        {/* Founder Commitment Section */}
        {content.founderCommitment?.enabled ? (
          <div
            style={{
              maxWidth: 680,
              margin: "3rem auto",
              background: "rgba(13, 20, 38, 0.85)",
              border: "1px solid rgba(163, 230, 53, 0.2)",
              borderRadius: 20,
              padding: "2.25rem 2rem",
              textAlign: "center",
              boxShadow: "0 20px 40px rgba(0, 0, 0, 0.4)",
            }}
          >
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: "50%",
                background: "rgba(163, 230, 53, 0.1)",
                border: "1px solid rgba(163, 230, 53, 0.3)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                margin: "0 auto 1rem",
                fontSize: "1.2rem",
              }}
            >
              💎
            </div>

            <h3 style={{ fontSize: "1.35rem", fontWeight: 800, color: "#f8fafc", margin: "0 0 0.75rem" }}>
              {content.founderCommitment.title}
            </h3>

            <p style={{ fontSize: "0.85rem", color: "#94a3b8", lineHeight: 1.6, maxWidth: 560, margin: "0 auto 2rem" }}>
              {content.founderCommitment.subtitle}
            </p>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "1rem" }}>
              {content.founderCommitment.items?.map((item, idx) => (
                <div
                  key={idx}
                  style={{
                    background: "rgba(15, 23, 42, 0.7)",
                    border: "1px solid rgba(255, 255, 255, 0.06)",
                    borderRadius: 12,
                    padding: "1.25rem 1rem",
                    textAlign: "left",
                  }}
                >
                  <div style={{ fontSize: "1.25rem", marginBottom: 8 }}>
                    {item.icon === "phone" ? "📞" : item.icon === "chat" ? "💬" : "🎯"}
                  </div>
                  <b style={{ fontSize: "0.86rem", color: "#f8fafc", display: "block", marginBottom: 4 }}>
                    {item.title}
                  </b>
                  <p style={{ fontSize: "0.74rem", color: "#94a3b8", margin: 0, lineHeight: 1.4 }}>
                    {item.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {/* Interactive Income Calculator */}
        {content.calculator?.enabled ? (
          <OfferIncomeCalculator
            heading={content.calculator.heading}
            defaultClients={content.calculator.defaultClients}
            avgPricePerClient={content.calculator.avgPricePerClient}
            subtext={content.calculator.subtext}
          />
        ) : null}

        {/* Final Urgency Callout */}
        <div
          style={{
            maxWidth: 580,
            margin: "3.5rem auto 2.5rem",
            background: "rgba(15, 23, 42, 0.8)",
            border: "1px solid rgba(248, 113, 113, 0.3)",
            borderRadius: 16,
            padding: "2rem",
            textAlign: "center",
          }}
        >
          <div
            style={{
              display: "inline-block",
              padding: "4px 12px",
              background: "rgba(248, 113, 113, 0.15)",
              color: "#f87171",
              fontSize: "0.72rem",
              fontWeight: 800,
              borderRadius: 20,
              marginBottom: "1rem",
              textTransform: "uppercase",
            }}
          >
            {content.ticketDateText} BATCH ONLY · LIMITED ENROLLMENT
          </div>

          <h3 style={{ fontSize: "1.2rem", fontWeight: 800, color: "#f8fafc", margin: "0 0 0.75rem" }}>
            Don&apos;t Let Your Reseller Advantage Expire
          </h3>

          <p style={{ fontSize: "0.82rem", color: "#94a3b8", lineHeight: 1.5, margin: "0 auto 1.5rem", maxWidth: 460 }}>
            {content.urgencyNote}
          </p>

          <div style={{ display: "flex", justifyContent: "center", gap: "1rem", marginBottom: "1.5rem" }}>
            <div style={{ padding: "8px 16px", background: "rgba(0, 0, 0, 0.4)", borderRadius: 8, fontSize: "0.78rem", fontWeight: 700 }}>
              <span style={{ color: "#a3e635" }}>{content.ticketDateText}</span> COHORT
            </div>
            <div style={{ padding: "8px 16px", background: "rgba(0, 0, 0, 0.4)", borderRadius: 8, fontSize: "0.78rem", fontWeight: 700 }}>
              <span style={{ color: "#38bdf8" }}>{Math.round(offer.pricing.accessDays / 30)} MO</span> FREE ACCESS
            </div>
          </div>

          <button
            onClick={scrollToCheckout}
            className="btn-primary"
            style={{
              padding: "0.85rem 2rem",
              fontSize: "0.92rem",
              fontWeight: 900,
              background: "#a3e635",
              color: "#050811",
              border: "none",
              borderRadius: 10,
              cursor: "pointer",
            }}
          >
            ⚡ Reserve Your Batch Plan
          </button>
        </div>

        {/* Embedded Checkout Section */}
        <div ref={checkoutRef} style={{ maxWidth: 520, margin: "4rem auto 0" }}>
          <div style={{ textAlign: "center", marginBottom: "1.5rem" }}>
            <span
              style={{
                fontSize: "0.68rem",
                fontWeight: 800,
                letterSpacing: "0.15em",
                color: "#a3e635",
                textTransform: "uppercase",
                display: "block",
                marginBottom: 4,
              }}
            >
              ONE STEP AWAY
            </span>
            <h2 style={{ fontSize: "1.6rem", fontWeight: 900, margin: 0 }}>
              Reserve <span style={{ color: "#a3e635" }}>Your Batch Plan</span>
            </h2>
          </div>

          <div
            style={{
              background: "rgba(13, 20, 36, 0.95)",
              border: "1px solid rgba(255, 255, 255, 0.12)",
              borderRadius: 16,
              padding: "1.75rem",
              boxShadow: "0 20px 50px rgba(0, 0, 0, 0.5)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: "1.25rem", borderBottom: "1px solid rgba(255, 255, 255, 0.08)", paddingBottom: "1rem" }}>
              <div style={{ width: 36, height: 36, borderRadius: "50%", background: "rgba(163, 230, 53, 0.15)", display: "flex", alignItems: "center", justifyContent: "center", color: "#a3e635", fontSize: "1rem" }}>
                🔒
              </div>
              <div>
                <b style={{ fontSize: "0.95rem", color: "#f8fafc" }}>Pay Securely & Get Activated</b>
                <p style={{ fontSize: "0.72rem", color: "#94a3b8", margin: 0 }}>
                  Includes {inr(offer.pricing.creditsGrant)} build credits + {offer.pricing.accessDays} days software access.
                </p>
              </div>
            </div>

            {!user ? (
              <div style={{ textAlign: "center", padding: "1.5rem 1rem" }}>
                <p style={{ fontSize: "0.85rem", color: "#94a3b8", marginBottom: "1.25rem" }}>
                  Please sign in to your reseller account to unlock and claim this cohort offer.
                </p>
                <Link
                  href={`/sign-in?returnTo=/offer/${offer.slug}`}
                  className="btn-primary"
                  style={{
                    display: "inline-block",
                    padding: "0.85rem 2rem",
                    fontSize: "0.92rem",
                    fontWeight: 800,
                    background: "#a3e635",
                    color: "#050811",
                    borderRadius: 10,
                  }}
                >
                  Sign In to Continue
                </Link>
              </div>
            ) : !eligibility.eligible ? (
              <div
                style={{
                  padding: "1rem",
                  background: "rgba(239, 68, 68, 0.1)",
                  border: "1px solid rgba(239, 68, 68, 0.3)",
                  borderRadius: 10,
                  fontSize: "0.84rem",
                  color: "#f87171",
                  textAlign: "center",
                  lineHeight: 1.5,
                }}
              >
                <b>Offer Ineligible:</b> {eligibility.reason}
              </div>
            ) : (
              <SubscriptionPay
                purpose="reseller"
                offerSlug={offer.slug}
                returnTo="offer"
                hideHeader={false}
                buttonLabel={`Pay ${inr(totalWithGst)} · Instant Activation`}
                style={{
                  background: "transparent",
                  border: "none",
                  padding: 0,
                }}
              />
            )}

            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, fontSize: "0.7rem", color: "#64748b", marginTop: "1.25rem", borderTop: "1px solid rgba(255, 255, 255, 0.06)", paddingTop: "1rem" }}>
              <span>🔒 256-bit encrypted checkout. Instant account & credit activation.</span>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div style={{ textAlign: "center", fontSize: "0.72rem", color: "#475569", marginTop: "4rem" }}>
          © {new Date().getFullYear()} Cluvex. All rights reserved. Platform Reseller Program.
        </div>
      </div>
    </div>
  );
}
