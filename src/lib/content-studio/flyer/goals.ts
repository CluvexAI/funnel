// The Offer Generator goals. A separate file with no imports, so the browser can use it without pulling in the server-side model code that offers.ts needs.

export const OFFER_GOALS = ["bookings", "new-customers", "slow-days", "seasonal", "launch"] as const;
export type OfferGoal = (typeof OFFER_GOALS)[number];
export const GOAL_LABEL: Record<OfferGoal, string> = { bookings: "More bookings", "new-customers": "New customers", "slow-days": "Fill quiet days", seasonal: "Seasonal push", launch: "Launch something new" };
