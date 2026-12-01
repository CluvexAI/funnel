// What a portal's billing REALLY is right now. The stored state is moved on by the billing job (when a reseller lists portals, and by the schedule), so
// it can lag behind the dates: a portal whose grace days or paid year ran out is blocked the moment the date passes, not whenever the job next runs.
// Pure (no store imports), so the shop, the owner sign-in, the admin screen and the job all agree.

import type { BillingState, PortalBilling } from "./types";

export function liveBillingState(b: Pick<PortalBilling, "state" | "termEnd" | "graceEndsAt" | "autoRenew"> | null | undefined, now = Date.now()): BillingState {
  if (!b) return "paid"; // a portal with no billing record (a store-only portal, an older one) is never blocked for payment
  if (b.state === "due") return b.graceEndsAt != null && b.graceEndsAt <= now ? "frozen" : "due";
  // A paid term that ended is blocked unless it renews itself (the job charges the credits; if it cannot, it freezes it).
  if (b.state === "paid") return b.termEnd <= now && !b.autoRenew ? "frozen" : "paid";
  return b.state;
}
