// What the public offer page may see of an offer: the PUBLISHED writing and design with every placeholder filled, the status and the seats.
// It never includes the draft, the audience list or who updated the offer. Server only (it counts seats from the orders).

import { countSeatsTaken } from "./eligibility";
import { renderOfferContent } from "./content";
import { computeOfferStatus } from "./status";
import type { PublicOfferPayload, ResellerOffer } from "./types";

export function publicOfferPayload(offer: ResellerOffer, opts: { now?: number; buyerName?: string } = {}): PublicOfferPayload {
  const now = opts.now ?? Date.now();
  const seatsTaken = countSeatsTaken(offer.id, now);
  const seatsLeft = offer.limits.totalSeats ? Math.max(0, offer.limits.totalSeats - seatsTaken) : undefined;
  return {
    id: offer.id,
    slug: offer.slug,
    name: offer.name,
    startsAt: offer.startsAt,
    endsAt: offer.endsAt,
    pricing: offer.pricing,
    limits: { totalSeats: offer.limits.totalSeats, seatsTaken, seatsLeft },
    content: renderOfferContent(offer.content, { pricing: offer.pricing, startsAt: offer.startsAt, endsAt: offer.endsAt, audience: offer.audience, seatsLeft, buyerName: opts.buyerName }),
    design: offer.design,
    computedStatus: computeOfferStatus(offer, now, seatsTaken),
  };
}
