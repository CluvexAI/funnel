// Reseller Offers — document storage & management.
// Global document store at docIO("reseller-offers", "RESELLER_OFFERS_STORE_PATH", "reseller-offers-store.json").

import { docIO } from "@/lib/insforge/doc-store";
import type { ResellerOffer } from "./types";

interface Db {
  version: 1;
  offers: Record<string, ResellerOffer>;
}

const io = docIO("reseller-offers", "RESELLER_OFFERS_STORE_PATH", "reseller-offers-store.json");

function newId(): string {
  return "off_" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

const SEED_OFFER: ResellerOffer = {
  id: "off_seed_16oct",
  slug: "16-oct-batch",
  version: 1,
  name: "16 Oct Batch Exclusive",
  enabled: true,
  startsAt: null,
  endsAt: Date.now() + 7 * 24 * 60 * 60 * 1000, // 7 days from now
  price: {
    baseInr: 75000,
    gstPercent: 18,
  },
  grant: {
    credits: 75000,
    accessDays: 365,
    accessValueInr: 50000,
  },
  audience: { mode: "all-expired" },
  limits: {
    perReseller: 1,
    totalSeats: 20,
  },
  content: {
    badge: "16 OCT BATCH EXCLUSIVE · 2 DAYS ONLY",
    kicker: "Reserved only for our 16 October batch",
    headline: ["BUY ₹75,000 CREDITS.", "GET 1 YEAR FREE."],
    sub: "Pay once for ₹75,000 worth of credits start reselling right now and we'll give all 1 year of software access (worth ₹50,000) free. Special gift exclusively for the 16 October batch. Ends soon.",
    batchLabel: "16 OCT",
    seatsLabel: "20 ONLY",
    priceCard: {
      title: "₹75,000 Credits + 1 Year Software Access FREE",
      ctaLabel: "⚡ Take This Offer",
      bullets: [
        "75,000 credits - worth ₹75,000 on the portal",
        "1 year full reseller access FREE - worth ₹50,000",
        "All current and future tools unlock FREE",
        "Priority support directly with Platform Founders",
        "Replace your monthly payments of ₹4,999/month",
      ],
      footnote: "100% money-back guarantee if you don't recover in 60 days",
    },
    founder: {
      enabled: true,
      name: "Mr. Kalki",
      title: "Founder & Head of Growth",
      body: "You'll also be added to our VIP Private Telegram group where Platform Founders give personal 1-on-1 feedback on your campaigns and proposals until you close your first 3 sales.",
      cards: [
        { title: "1-on-1 Review", text: "Personal campaign feedback and audit directly from founders." },
        { title: "VIP Telegram", text: "Direct 24/7 access to the private founders inner circle." },
        { title: "Fast-Track", text: "Get tailored proposals and scripts to close first 3 deals." },
      ],
    },
    calculator: {
      enabled: true,
      perSaleInr: 50000,
      minSales: 1,
      maxSales: 10,
      defaultSales: 3,
    },
    closing: {
      heading: "16 OCT BATCH ONLY · 2 DAYS",
      text: "Grab this offer now and get ₹75,000 worth of credits plus 1 full year software free (worth ₹50,000). Only 20 seats available for this batch. When it's gone, it's gone.",
      ctaLabel: "⚡ Claim Your Seat Now",
    },
    terms: "All payments processed securely via Razorpay / Cards / UPI. Taxes applicable at 18% GST. Earnings examples are illustrative and based on active client acquisition.",
  },
  afterEnd: "standard-price",
  createdAt: Date.now(),
  updatedAt: Date.now(),
  updatedBy: "system",
};

function load(): Db {
  const raw = io.read() as Partial<Db> | null;
  if (!raw?.offers || typeof raw.offers !== "object" || Object.keys(raw.offers).length === 0) {
    const db: Db = { version: 1, offers: { [SEED_OFFER.id]: SEED_OFFER } };
    io.write(db);
    return db;
  }
  return { version: 1, offers: raw.offers as Record<string, ResellerOffer> };
}

function save(db: Db): void {
  io.write(db);
}

export function listOffers(): ResellerOffer[] {
  const db = load();
  return Object.values(db.offers).sort((a, b) => b.createdAt - a.createdAt);
}

export function getOffer(id: string): ResellerOffer | null {
  const db = load();
  return db.offers[id] ?? null;
}

export function getOfferBySlug(slug: string): ResellerOffer | null {
  const s = slug.trim().toLowerCase();
  const db = load();
  return Object.values(db.offers).find((o) => o.slug.toLowerCase() === s) ?? null;
}

export function saveOffer(
  input: Omit<ResellerOffer, "id" | "version" | "createdAt" | "updatedAt"> & { id?: string },
  actorId = "system",
): ResellerOffer {
  const db = load();
  const now = Date.now();
  const id = input.id || newId();
  const existing = db.offers[id];
  const version = (existing?.version ?? 0) + 1;
  const createdAt = existing?.createdAt ?? now;

  const offer: ResellerOffer = {
    ...input,
    id,
    version,
    slug: input.slug.trim().toLowerCase(),
    createdAt,
    updatedAt: now,
    updatedBy: actorId,
  };

  db.offers[id] = offer;
  save(db);
  return offer;
}

export function deleteOffer(id: string): boolean {
  const db = load();
  if (!db.offers[id]) return false;
  delete db.offers[id];
  save(db);
  return true;
}
