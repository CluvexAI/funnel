// Reselling Program domain model — plan §5.5. Backed by real records
// (clients + commission ledger), never hardcoded display figures.

export type ClientStatus = "lead" | "trial" | "active" | "churned";
export type ClientSource = "manual" | "free_trial" | "signup_link";

/**
 * Reseller lifecycle. Separate from `ClientStatus` (lead / trial / active / churned), which describes a
 * reseller's customers, not the reseller.
 *   pending        created or signed up, not approved yet
 *   trial          approved for a limited trial (ends at `trialEndsAt`)
 *   active         full member (optionally until `expiresAt`)
 *   trial_expired  trial ran out without being upgraded
 *   expired        membership term ended without renewal
 *   suspended      stopped by admin (remembers where it came from in `suspendedFrom`)
 * `trial` and `active` lapse on their own: use `effectiveResellerStatus` to read the status at a given time.
 */
export const RESELLER_STATUSES = ["pending", "trial", "active", "trial_expired", "expired", "suspended"] as const;
export type ResellerStatus = (typeof RESELLER_STATUSES)[number];

/** Admin-defined, per-reseller money terms (₹ per plan sale). */
export interface ResellerTerms {
  /** What this reseller keeps when they sell; `null` = the active commission plan's rate. */
  resellerKeep: number | null;
  /** Paid to the sponsor chain when this reseller sells: [direct sponsor, sponsor's sponsor]. */
  sponsorOverrides: [number, number];
}

/** A reseller in the sponsor tree. `sponsorId === null` marks a top-level reseller (sponsored by admin). */
export interface Reseller {
  id: string;
  name: string;
  contact: string;
  sponsorId: string | null;
  /** Name shown on this reseller's signup page ("Personal invite from ..."). Empty = their first name. */
  inviteName: string;
  /** Unique referral code used in this reseller's signup link. */
  code: string;
  status: ResellerStatus;
  /** End of the trial while `status` is "trial". */
  trialEndsAt: number | null;
  /** End of the membership term while `status` is "active"; null = no end date. */
  expiresAt: number | null;
  /** Status to restore on reactivation while `status` is "suspended". */
  suspendedFrom: ResellerStatus | null;
  terms: ResellerTerms;
  createdAt: number;
}

export interface ResellerClient {
  id: string;
  /** Owning reseller (the seller who gets the keep on this client's sales). */
  resellerId: string;
  name: string;
  contact: string;
  status: ClientStatus;
  source: ClientSource;
  createdAt: number;
}

export type LedgerStatus = "pending" | "paid";

/** One recorded ₹50K-plan sale and its commission split. */
/** Override earned by an upline sponsor on a downline sale. Frozen at sale time. */
export interface OverridePayout {
  resellerId: string;
  /** 1 = direct sponsor, 2 = sponsor's sponsor. */
  level: number;
  amount: number;
}

export interface CommissionEntry {
  id: string;
  /** Seller who made the sale (receives `resellerKeep`). */
  resellerId: string;
  /** Upline overrides, paid out of the sale; `adminShare` is what remains after keep + overrides. */
  overrides: OverridePayout[];
  clientId: string;
  clientName: string;
  /** Rates are frozen at sale time (see `commissionPlans`) so later rate
   *  changes never rewrite history. */
  planKey: string;
  saleAmount: number;
  resellerKeep: number;
  adminShare: number;
  status: LedgerStatus;
  createdAt: number;
  settledAt: number | null;
}

/** Stored, versionable commission config — not a hardcoded string. */
export interface CommissionPlan {
  planKey: string;
  label: string;
  saleAmount: number;
  resellerKeep: number;
  adminShare: number;
  effectiveFrom: number;
}

export interface ResellingDb {
  version: 1;
  clients: ResellerClient[];
  ledger: CommissionEntry[];
  commissionPlans: CommissionPlan[];
  /** Monthly free-trial quota (resets each calendar month, no carry-over). */
  monthlyTrialQuota: number;
  /** Monthly plan-sales goal shown on the Overview ring. */
  monthlySalesGoal: number;
  signupSlug: string;
  /** Every reseller in the program; sponsor links form the tree. */
  resellers: Reseller[];
  /** How many sponsor levels above the seller earn an override. */
  payoutLevels: number;
  /** Real deadline of the signup offer (ms since epoch). The signup page counts down to it and closes applications after it. null = no deadline. */
  signupOfferEndsAt: number | null;
}

export interface ResellingMetrics {
  /** All-time reseller_keep across every sale (settled + pending). */
  totalEarned: number;
  /** Lifetime client count. */
  totalClients: number;
  /** admin_share on sales not yet settled — owed to admin. */
  pendingDues: number;
  /** reseller_keep on settled sales — actually paid out. */
  paidCommission: number;
  /** Free trials granted this calendar month. */
  trialsUsed: number;
  trialLimit: number;
  /** Plan sales recorded this calendar month. */
  salesThisMonth: number;
  salesGoal: number;
  salesRevenueThisMonth: number;
  /** Commission rates active right now. */
  plan: CommissionPlan;
}
