// Reseller Offers — type definitions for admin-controlled, time-boxed offers (credits bundle + software access).
// Client-safe: no Node/server dependencies. The admin screen, the routes, the public offer page and the subscription checkout all use this shape.

/** A section/card background override: hex colour + 0..1 alpha (the same shape Lead Magnets use). */
export interface OfferTint { color: string; alpha: number }

export type OfferBand = "hero" | "pricing" | "founder" | "calculator" | "closing" | "final";
export type OfferCard = "priceCard" | "founderCard" | "calcCard" | "closingCard" | "finalCard";
export type StampColor = "accent" | "second" | "third";

/** The look of the page: colours, template and switches. Every colour on the page comes from here. */
export interface OfferDesign {
  /** A key of the page templates (the Offer ones and the Lead Magnet ones). */
  templateKey: string;
  /** Primary accent: a key of the accent list or a #hex. */
  accentColor: string;
  /** Second accent (the countdown label, the closing number and button). */
  secondAccent: string;
  /** Third accent (the second stamp and the end of the headline gradient). */
  thirdAccent: string;
  headlineGradient: boolean;
  aurora: boolean;
  grid: boolean;
  stamps: boolean;
  marquee: boolean;
  bandBg: Partial<Record<OfferBand, OfferTint | null>>;
  cardBg: Partial<Record<OfferCard, OfferTint | null>>;
  fontPreset: "bold-condensed" | "modern" | "classic";
}

/** The writing of the page: one block per section. Text may hold {placeholders} (filled from the real price and dates) and **bold**. */
export interface OfferContent {
  topBar: { enabled: boolean; icon: string; text: string };
  marquee: { items: string[] };
  /** Each stamp has a small top line, a big middle line and a small bottom line. */
  stamps: { enabled: boolean; items: { line1: string; line2: string; line3: string; color: StampColor }[] };
  hero: {
    pill: string;
    kicker: string;
    /** Two lines; the first gets the gradient. */
    headline: [string, string];
    sub: string;
    ticket: { enabled: boolean; label: string; big: string; validLabel: string; validValue: string; validNote: string; footer: string };
    helpPill: { enabled: boolean; text: string };
    countdown: { enabled: boolean; label: string };
    /** A line under the countdown with the two dates: "Offer valid from 20th Nov to 30th Nov (IST)". */
    validity: { enabled: boolean; text: string };
  };
  priceCard: { badge: string; chip: string; title: string; priceNote: string; bullets: { icon: string; text: string }[]; cta: string; footnote: string };
  chips: { enabled: boolean; items: { label: string; value: string }[] };
  divider: { enabled: boolean; text: string };
  founder: { enabled: boolean; icon: string; pill: string; title: string; titleHighlights: string[]; body: string; cards: { icon: string; title: string; text: string }[] };
  calculator: { enabled: boolean; eyebrow: string; heading: string; title: string; sub: string; perSaleInr: number; minSales: number; maxSales: number; defaultSales: number; recoverText: string };
  closing: { enabled: boolean; stamp: [string, string, string]; heading: string; body: string; tiles: { value: string; label: string; tone: "second" | "accent" }[]; cta: string };
  final: { enabled: boolean; eyebrow: string; heading: string; icon: string; title: string; body: string; cta: string; pill: string };
  footer: { text: string };
  terms: { text: string };
  /** Page 2 of the funnel (/offer/<slug>/pay): after paying online the buyer uploads a screenshot of the payment. */
  upload: { eyebrow: string; heading: string; sub: string; cardTitle: string; boxHint: string; note: string; sendLabel: string; skipLabel: string };
  /** Page 3 of the funnel (/offer/<slug>/thank-you): shown after the screenshot is sent (or skipped). */
  thanks: {
    enabled: boolean; icon: string; eyebrow: string; heading: string; sub: string;
    steps: { icon: string; title: string; text: string }[];
    /** The button under the steps: its words and a path on this site (for example /apps). */
    cta: string; ctaHref: string; note: string;
  };
}

export interface OfferAudience {
  /** all: every reseller account. all-expired: resellers whose access has ended. tags: resellers matching a tag. ids: only the listed reseller ids. */
  type: "all" | "all-expired" | "tags" | "ids";
  tags: string[];
  accountIds: string[];
}

export interface ResellerOffer {
  id: string;
  /** /offer/<slug>; unique. */
  slug: string;
  /** Internal label. */
  name: string;
  /** Bumped on every edit. */
  version: number;
  /** Master switch. */
  enabled: boolean;
  /** Paused by hand (Pause / Resume on the offers screen). */
  manuallyPaused: boolean;
  startsAt: number;
  endsAt: number;
  pricing: {
    basePriceInr: number;
    gstPercent: number;
    creditsGrant: number;
    accessDays: number;
  };
  audience: OfferAudience;
  limits: {
    /** Seats for the whole offer; none = unlimited. */
    totalSeats?: number;
    perAccountLimit: number;
  };
  /** The published writing and look: what /offer/<slug> shows. */
  content: OfferContent;
  design: OfferDesign;
  /** Edits in progress. The public page ignores them until "Update live" copies them to content and design. */
  draft?: { content: OfferContent; design: OfferDesign; savedAt: number };
  createdAt: number;
  updatedAt: number;
  updatedBy?: string;
}

export type EffectiveOfferStatus = "draft" | "scheduled" | "live" | "ended" | "paused";

export interface OfferEligibility {
  eligible: boolean;
  reason?: string;
}

/** What the public offer page receives for one offer. */
export interface PublicOfferPayload {
  id: string;
  slug: string;
  name: string;
  startsAt: number;
  endsAt: number;
  pricing: ResellerOffer["pricing"];
  limits: { totalSeats?: number; seatsTaken: number; seatsLeft?: number };
  content: OfferContent;
  design: OfferDesign;
  computedStatus: EffectiveOfferStatus;
}
