// Reseller Offers — eligibility verification and seat tracking.

import type { ResellerOffer, OfferEligibility } from "./types";
import { computeOfferStatus } from "./status";
import type { SubscriptionOrder } from "@/lib/payments/subscriptions";

export function countSeatsTaken(offerId: string, orders: SubscriptionOrder[], now = Date.now()): number {
  return orders.filter((o) => {
    if (o.offer?.offerId !== offerId) return false;
    if (o.status === "paid") return true;
    // An open/unpaid order reserves a seat for 30 minutes
    if (o.status === "created" && now - o.createdAt < 30 * 60 * 1000) return true;
    return false;
  }).length;
}

export function countResellerClaims(offerId: string, resellerId: string, orders: SubscriptionOrder[]): number {
  return orders.filter(
    (o) => o.offer?.offerId === offerId && o.workspace === resellerId && o.status === "paid",
  ).length;
}

export function checkOfferEligibility(
  offer: ResellerOffer,
  orders: SubscriptionOrder[],
  caller?: {
    resellerId?: string;
    accountState?: string;
    tags?: string[];
  } | null,
  now = Date.now(),
): OfferEligibility {
  const seatsTaken = countSeatsTaken(offer.id, orders, now);
  const seatsRemaining = offer.limits.totalSeats != null ? Math.max(0, offer.limits.totalSeats - seatsTaken) : null;
  const claimsCount = caller?.resellerId ? countResellerClaims(offer.id, caller.resellerId, orders) : 0;

  const status = computeOfferStatus(offer, now, seatsTaken);
  if (status === "paused") {
    return { eligible: false, reason: "This offer is currently paused.", code: "offer_paused", claimsCount, seatsRemaining };
  }
  if (status === "scheduled") {
    return { eligible: false, reason: "This offer has not started yet.", code: "offer_scheduled", claimsCount, seatsRemaining };
  }
  if (status === "ended") {
    return {
      eligible: false,
      reason: seatsRemaining === 0 ? "All seats for this batch have been claimed." : "This offer has ended.",
      code: seatsRemaining === 0 ? "seats_exhausted" : "offer_ended",
      claimsCount,
      seatsRemaining,
    };
  }

  // If caller is signed in, enforce audience and personal limits
  if (caller?.resellerId) {
    if (caller.accountState === "suspended") {
      return { eligible: false, reason: "Your account is suspended. Contact support.", code: "account_suspended", claimsCount, seatsRemaining };
    }
    if (claimsCount >= offer.limits.perReseller) {
      return { eligible: false, reason: "You have already claimed this offer.", code: "already_claimed", claimsCount, seatsRemaining };
    }

    const { audience } = offer;
    if (audience.mode === "ids") {
      if (!audience.resellerIds.includes(caller.resellerId)) {
        return { eligible: false, reason: "This exclusive offer is not available for your account.", code: "ineligible_audience", claimsCount, seatsRemaining };
      }
    } else if (audience.mode === "tags") {
      const userTags = caller.tags ?? [];
      const match = audience.tags.some((t) => userTags.includes(t));
      if (!match) {
        return { eligible: false, reason: "This offer is reserved for a specific reseller batch.", code: "ineligible_audience", claimsCount, seatsRemaining };
      }
    }
    // "all-expired" mode is open to expired, trial, and renewing resellers
  }

  return { eligible: true, claimsCount, seatsRemaining };
}
