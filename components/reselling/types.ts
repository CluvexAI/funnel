// Reselling Program domain model — plan §5.5. Backed by real records
// (clients + commission ledger), never hardcoded display figures.

export type ClientStatus = "lead" | "trial" | "active" | "churned";
export type ClientSource = "manual" | "free_trial" | "signup_link";

export interface ResellerClient {
  id: string;
  name: string;
  contact: string;
  status: ClientStatus;
  source: ClientSource;
  createdAt: number;
}

export type LedgerStatus = "pending" | "paid";

/** One recorded ₹50K-plan sale and its commission split. */
export interface CommissionEntry {
  id: string;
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
