// Reseller Offers — seats taken, claims, and whether one reseller may take an offer.

import type { OfferEligibility, ResellerOffer } from "./types";
import { computeOfferStatus } from "./status";
import { listOrders } from "@/lib/payments/subscriptions";
import { getAccount } from "@/lib/admin/workspaces";

const HOLD_MS = 30 * 60 * 1000; // an unpaid order keeps its seat for 30 minutes

const ordersOf = (offerId: string) => listOrders(5000).filter((o) => o.offer?.offerId === offerId);

/** Seats in use: paid orders, and orders started in the last 30 minutes that are not paid yet. */
export function countSeatsTaken(offerId: string, now = Date.now()): number {
  return ordersOf(offerId).filter((o) => o.status === "paid" || (o.status === "created" && now - o.createdAt < HOLD_MS)).length;
}

/** Paid claims of the offer. With a reseller, only theirs. */
export function countResellerClaims(offerId: string, resellerId?: string): number {
  return ordersOf(offerId).filter((o) => o.status === "paid" && (!resellerId || o.workspace === resellerId || o.subjectId === resellerId)).length;
}

const norm = (s: string): string => s.trim().toLowerCase();

/** May this reseller take this offer now? Says why not in plain words. */
export function checkOfferEligibility(offer: ResellerOffer, ws: string, now = Date.now()): OfferEligibility {
  const seatsTaken = countSeatsTaken(offer.id, now);
  const status = computeOfferStatus(offer, now, seatsTaken);
  if (status === "paused") return { eligible: false, reason: "This offer is paused right now." };
  if (status === "scheduled") return { eligible: false, reason: "This offer has not started yet." };
  if (status === "ended") return { eligible: false, reason: offer.limits.totalSeats && seatsTaken >= offer.limits.totalSeats ? "All seats for this offer are taken." : "This offer has ended." };

  const acc = getAccount(ws);
  if (acc?.hold || acc?.accountState === "suspended") return { eligible: false, reason: "This account is paused or suspended." };

  if (countResellerClaims(offer.id, ws) >= Math.max(1, offer.limits.perAccountLimit || 1)) return { eligible: false, reason: "You have already claimed this offer." };

  const a = offer.audience;
  if (a.type === "ids") {
    if (!a.accountIds.map(norm).includes(norm(ws))) return { eligible: false, reason: "This offer is not available for your account." };
  } else if (a.type === "tags") {
    const mine = [ws, acc?.name ?? "", acc?.sponsor ?? "", (acc?.email ?? "").split("@")[1] ?? ""].map(norm).filter(Boolean);
    if (!a.tags.map(norm).some((t) => mine.includes(t))) return { eligible: false, reason: "This offer is not available for your account." };
  } else if (a.type === "all") {
    if (!acc) return { eligible: false, reason: "This offer is for reseller accounts." };
  } else {
    const lapsed = !!acc && (acc.accountState === "expired" || (acc.accountState === "paid" && (acc.paidUntil ?? 0) <= now) || (acc.accountState === "trial" && (acc.trialEndsAt ?? Infinity) <= now));
    if (!lapsed) return { eligible: false, reason: "This offer is for accounts whose access has ended." };
  }
  return { eligible: true };
}
