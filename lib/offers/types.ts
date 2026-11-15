// Reseller Offers — type definitions for admin-controlled dynamic time-boxed offers.
// Client-safe: no Node/server dependencies.

export type OfferAudience =
  | { mode: "all-expired" }
  | { mode: "tags"; tags: string[] }
  | { mode: "ids"; resellerIds: string[] };

export interface OfferContent {
  badge: string;              // "16 OCT BATCH EXCLUSIVE · 2 DAYS ONLY"
  kicker: string;             // "Reserved only for our 16 October batch"
  headline: string[];         // e.g. ["BUY ₹75,000 CREDITS.", "GET 1 YEAR FREE."]
  sub: string;
  batchLabel: string;         // e.g. "16 OCT"
  seatsLabel: string;         // e.g. "20 ONLY"
  priceCard: {
    title: string;
    ctaLabel: string;
    bullets: string[];
    footnote: string;
  };
  founder: {
    enabled: boolean;
    name: string;
    title: string;
    body: string;
    cards: { title: string; text: string; icon?: string }[];
  };
  calculator: {
    enabled: boolean;
    perSaleInr: number | null;
    minSales: number;
    maxSales: number;
    defaultSales: number;
  };
  closing: {
    heading: string;
    text: string;
    ctaLabel: string;
  };
  terms: string;
}

export interface ResellerOffer {
  id: string;                 // "off_" + random
  slug: string;               // /offer/<slug>; unique
  version: number;            // bumped on every edit
  name: string;               // internal label, e.g. "16 Oct batch"
  enabled: boolean;           // master switch
  startsAt: number | null;    // ms since epoch (UTC). null = starts when enabled
  endsAt: number | null;      // ms since epoch (UTC). null = no end
  price: {
    baseInr: number;
    gstPercent: number;       // e.g. 18 for 18% GST
  };
  grant: {
    credits: number;
    accessDays: number;
    accessValueInr: number | null; // display only ("worth ₹50,000")
  };
  audience: OfferAudience;
  limits: {
    perReseller: number;
    totalSeats: number | null;
  };
  content: OfferContent;
  afterEnd: "standard-price" | "message" | "hide";
  createdAt: number;
  updatedAt: number;
  updatedBy: string;
}

export type EffectiveOfferStatus = "draft" | "scheduled" | "live" | "ended" | "paused";

export interface OfferEligibility {
  eligible: boolean;
  reason?: string;
  code?: "ineligible_audience" | "offer_ended" | "offer_scheduled" | "offer_paused" | "seats_exhausted" | "already_claimed" | "account_suspended";
  claimsCount: number;
  seatsRemaining: number | null;
}

export interface PublicOfferPayload {
  offer: {
    id: string;
    slug: string;
    version: number;
    name: string;
    startsAt: number | null;
    endsAt: number | null;
    price: {
      baseInr: number;
      gstPercent: number;
      gstInr: number;
      totalInr: number;
      totalMinor: number;
    };
    grant: {
      credits: number;
      accessDays: number;
      accessValueInr: number | null;
    };
    content: OfferContent;
    status: EffectiveOfferStatus;
    afterEnd: "standard-price" | "message" | "hide";
  };
  serverNow: number;
  eligibility: OfferEligibility;
  account?: {
    id: string;
    email: string;
    name: string;
    accountState: string;
  } | null;
}

/** Interpolates variables into text templates safely */
export function renderOfferPlaceholders(
  template: string,
  vars: {
    price?: number;
    credits?: number;
    accessDays?: number;
    gst?: number;
    endsAt?: string;
    total?: number;
  },
): string {
  return template
    .replace(/{price}/g, vars.price != null ? `₹${vars.price.toLocaleString("en-IN")}` : "")
    .replace(/{credits}/g, vars.credits != null ? vars.credits.toLocaleString("en-IN") : "")
    .replace(/{accessDays}/g, vars.accessDays != null ? String(vars.accessDays) : "")
    .replace(/{gst}/g, vars.gst != null ? `${vars.gst}%` : "18%")
    .replace(/{total}/g, vars.total != null ? `₹${vars.total.toLocaleString("en-IN")}` : "")
    .replace(/{endsAt}/g, vars.endsAt ?? "");
}
