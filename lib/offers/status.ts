import type { EffectiveOfferStatus, ResellerOffer } from "./types";

/**
 * Computes the effective status of an offer based on the current timestamp
 * and seats capacity. Computed dynamically on every read, never hardcoded.
 */
export function computeOfferStatus(
  offer: ResellerOffer,
  now = Date.now(),
  seatsTaken = 0,
): EffectiveOfferStatus {
  if (!offer.enabled) {
    return "paused";
  }
  if (offer.startsAt != null && now < offer.startsAt) {
    return "scheduled";
  }
  if (offer.endsAt != null && now >= offer.endsAt) {
    return "ended";
  }
  if (offer.limits.totalSeats != null && seatsTaken >= offer.limits.totalSeats) {
    return "ended";
  }
  return "live";
}
