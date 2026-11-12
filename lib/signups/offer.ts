// The signup offer's deadline, set by an admin in the Reselling Program. The public signup page counts down to it and
// the server stops accepting applications after it, so "offer expires in ..." is always true.

import { readReselling } from "@/lib/reselling/store";

/** Deadline in ms since epoch, or null when no offer deadline is set. */
export function offerEndsAt(): number | null {
  const v = (readReselling().doc as { signupOfferEndsAt?: unknown } | null)?.signupOfferEndsAt;
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;
}

/** True once a deadline exists and has passed. */
export function offerClosed(now: number = Date.now()): boolean {
  const end = offerEndsAt();
  return end !== null && now >= end;
}
