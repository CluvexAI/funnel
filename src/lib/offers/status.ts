import type { EffectiveOfferStatus, ResellerOffer } from "./types";

/** The status of an offer right now: from the switch, the pause, the dates and the seats. Worked out on every read, never stored. */
export function computeOfferStatus(offer: ResellerOffer, now = Date.now(), seatsTaken = 0): EffectiveOfferStatus {
  if (!offer.enabled || offer.manuallyPaused) return "paused";
  if (now < offer.startsAt) return "scheduled";
  if (now >= offer.endsAt) return "ended";
  if (offer.limits.totalSeats && seatsTaken >= offer.limits.totalSeats) return "ended";
  return "live";
}
