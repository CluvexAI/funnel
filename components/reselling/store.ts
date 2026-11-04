// Reselling Program persistence — localStorage-backed store with
// useSyncExternalStore (same pattern as components/pipeline/store.ts and
// components/funnel/storage.ts). All dashboard figures are computed from
// these records; the store seeds empty (no sales, no free trials given).

import { useEffect, useState, useSyncExternalStore } from "react";
import type {
  ClientSource,
  ClientStatus,
  CommissionEntry,
  CommissionPlan,
  ResellerClient,
  ResellingDb,
  ResellingMetrics,
} from "./types";

const STORAGE_KEY = "cluvex:reselling-v1";
const UPDATE_EVENT = "cluvex:reselling-updated";

export type {
  ClientSource,
  ClientStatus,
  CommissionEntry,
  CommissionPlan,
  ResellerClient,
  ResellingDb,
  ResellingMetrics,
} from "./types";

/** Fallback plan (plan §5.5 economics: collect ₹50K, keep ₹30K, pay ₹20K to admin). */
export const DEFAULT_COMMISSION_PLAN: CommissionPlan = {
  planKey: "plan-50k",
  label: "₹50K Plan",
  saleAmount: 50_000,
  resellerKeep: 30_000,
  adminShare: 20_000,
  effectiveFrom: 0,
};

export function emptyResellingDb(): ResellingDb {
  return {
    version: 1,
    clients: [],
    ledger: [],
    commissionPlans: [{ ...DEFAULT_COMMISSION_PLAN }],
    monthlyTrialQuota: 50,
    monthlySalesGoal: 4,
    signupSlug: Math.random().toString(36).slice(2, 10),
  };
}

function uid(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now().toString(36)}${rand}`;
}

// ─── Persistence ─────────────────────────────────────────────────────────────

let cacheRaw: string | null = null;
let cacheDb: ResellingDb = emptyResellingDb();
let cacheReady = false;

function sanitize(raw: string | null): ResellingDb {
  if (!raw) return emptyResellingDb();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return emptyResellingDb();
    const db = parsed as Partial<ResellingDb>;
    const base = emptyResellingDb();
    return {
      version: 1,
      clients: Array.isArray(db.clients) ? db.clients : base.clients,
      ledger: Array.isArray(db.ledger) ? db.ledger : base.ledger,
      commissionPlans:
        Array.isArray(db.commissionPlans) && db.commissionPlans.length > 0
          ? db.commissionPlans
          : base.commissionPlans,
      monthlyTrialQuota:
        typeof db.monthlyTrialQuota === "number" && db.monthlyTrialQuota > 0
          ? db.monthlyTrialQuota
          : base.monthlyTrialQuota,
      monthlySalesGoal:
        typeof db.monthlySalesGoal === "number" && db.monthlySalesGoal > 0
          ? db.monthlySalesGoal
          : base.monthlySalesGoal,
      signupSlug:
        typeof db.signupSlug === "string" && db.signupSlug ? db.signupSlug : base.signupSlug,
    };
  } catch {
    return emptyResellingDb();
  }
}

function getDb(): ResellingDb {
  if (typeof window === "undefined") return cacheDb;
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!cacheReady || raw !== cacheRaw) {
    cacheReady = true;
    cacheRaw = raw;
    cacheDb = sanitize(raw);
  }
  return cacheDb;
}

function persist(next: ResellingDb): void {
  // In-memory state always updates (SSR and tests have no localStorage).
  cacheDb = next;
  if (typeof window === "undefined") return;
  try {
    const raw = JSON.stringify(next);
    window.localStorage.setItem(STORAGE_KEY, raw);
    cacheRaw = raw;
  } catch {
    /* quota or serialization failure — the in-memory copy stays authoritative */
  }
  window.dispatchEvent(new Event(UPDATE_EVENT));
}

function commit(mutator: (db: ResellingDb) => void): void {
  const draft: ResellingDb = { ...getDb() };
  mutator(draft);
  persist(draft);
}

function subscribe(onStoreChange: () => void): () => void {
  const handleLocal = () => onStoreChange();
  const handleStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) onStoreChange();
  };
  window.addEventListener(UPDATE_EVENT, handleLocal);
  window.addEventListener("storage", handleStorage);
  return () => {
    window.removeEventListener(UPDATE_EVENT, handleLocal);
    window.removeEventListener("storage", handleStorage);
  };
}

const EMPTY_SNAPSHOT = emptyResellingDb();

export function useReselling(): ResellingDb {
  return useSyncExternalStore(subscribe, () => getDb(), () => EMPTY_SNAPSHOT);
}

export function getReselling(): ResellingDb {
  return getDb();
}

/**
 * Render-safe clock. Cache Components forbids current-time reads during render
 * (the value would be frozen into the prerendered shell), so the clock is
 * deferred to an effect. Returns `null` on the prerender/hydration pass — feed
 * it straight into `resellingMetrics`'s optional `now` — then the real time,
 * refreshed each minute so month windows stay honest on long-lived tabs.
 */
export function useNow(): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    // Sampled from timer callbacks only — never synchronously in the effect
    // body — so month windows stay honest on long-lived tabs too.
    const sample = () => setNow(Date.now());
    const first = window.setTimeout(sample, 0);
    const timer = window.setInterval(sample, 60_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, []);
  return now;
}

/** Test seam — drop every record and start from the empty seed again. */
export function resetResellingStore(): void {
  cacheReady = false;
  cacheRaw = null;
  persist(emptyResellingDb());
}

// ─── Calendar helpers ────────────────────────────────────────────────────────

export function startOfMonth(now: number): number {
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
}

// ─── Commission plan config ──────────────────────────────────────────────────

/**
 * Plan in force at `now` — the newest plan whose effectiveFrom has passed.
 * Without a clock (`null`), the earliest (base) plan is returned; see
 * `resellingMetrics` for why the clock must be passed explicitly.
 */
export function activePlan(db: ResellingDb, now: number | null = null): CommissionPlan {
  const plans = [...db.commissionPlans].sort((a, b) => a.effectiveFrom - b.effectiveFrom);
  const at = now ?? Number.NEGATIVE_INFINITY;
  const eligible = plans.filter((p) => p.effectiveFrom <= at);
  return eligible[eligible.length - 1] ?? plans[0] ?? DEFAULT_COMMISSION_PLAN;
}

/** Versionable config: new rates apply to future sales only. */
export function addCommissionPlan(plan: CommissionPlan): void {
  commit((db) => {
    db.commissionPlans = [...db.commissionPlans.filter((p) => p.planKey !== plan.planKey), plan];
  });
}

// ─── Metrics (the dashboard's four top cards + quota widgets) ────────────────

/**
 * All dashboard figures, computed from the records.
 *
 * `now` is deliberately NOT defaulted to `Date.now()`: with Cache Components,
 * a current-time read during render blocks the route prerender
 * ("blocking-prerender-current-time"). Pass a clock from an event handler or
 * test — in render, use the deferred `useNow()` hook. Without a clock the
 * month-window figures read as 0 and the base commission plan is used; the
 * clock-free totals (earned, clients, dues) are still real.
 */
export function resellingMetrics(db: ResellingDb, now: number | null = null): ResellingMetrics {
  // No clock → Infinity keeps every record outside the month window.
  const monthStart = now == null ? Number.POSITIVE_INFINITY : startOfMonth(now);
  const plan = activePlan(db, now);
  const monthSales = db.ledger.filter((e) => e.createdAt >= monthStart);
  return {
    totalEarned: db.ledger.reduce((sum, e) => sum + e.resellerKeep, 0),
    totalClients: db.clients.length,
    pendingDues: db.ledger
      .filter((e) => e.status === "pending")
      .reduce((sum, e) => sum + e.adminShare, 0),
    paidCommission: db.ledger
      .filter((e) => e.status === "paid")
      .reduce((sum, e) => sum + e.resellerKeep, 0),
    trialsUsed: db.clients.filter((c) => c.source === "free_trial" && c.createdAt >= monthStart)
      .length,
    trialLimit: db.monthlyTrialQuota,
    salesThisMonth: monthSales.length,
    salesGoal: db.monthlySalesGoal,
    salesRevenueThisMonth: monthSales.reduce((sum, e) => sum + e.saleAmount, 0),
    plan,
  };
}

// ─── Mutations ───────────────────────────────────────────────────────────────

export interface ClientInput {
  name: string;
  contact?: string;
  status?: ClientStatus;
  source?: ClientSource;
}

export function addClient(input: ClientInput, now: number = Date.now()): ResellerClient | null {
  const name = (input.name ?? "").trim();
  if (!name) return null;
  const client: ResellerClient = {
    id: uid("cl"),
    name,
    contact: (input.contact ?? "").trim(),
    status: input.status ?? "lead",
    source: input.source ?? "manual",
    createdAt: now,
  };
  commit((db) => {
    db.clients = [client, ...db.clients];
  });
  return client;
}

/**
 * Plan §5.5 header action — creates a `clients` row with status 'trial' and
 * consumes one slot of this month's free-trial quota (no carry-over).
 */
export function grantFreeTrial(
  input: { name: string; contact?: string },
  now: number = Date.now(),
): { ok: true; client: ResellerClient } | { ok: false; reason: "quota" | "invalid" } {
  const db = getDb();
  const m = resellingMetrics(db, now);
  if (m.trialsUsed >= m.trialLimit) return { ok: false, reason: "quota" };
  const client = addClient(
    { name: input.name, contact: input.contact, status: "trial", source: "free_trial" },
    now,
  );
  if (!client) return { ok: false, reason: "invalid" };
  return { ok: true, client };
}

/**
 * Client → sale → commission flow: inserts a ledger row with the rates that
 * were active at sale time and transitions the client to `active`.
 */
export function recordSale(clientId: string, now: number = Date.now()): CommissionEntry | null {
  const db = getDb();
  const client = db.clients.find((c) => c.id === clientId);
  if (!client) return null;
  const plan = activePlan(db, now);
  const entry: CommissionEntry = {
    id: uid("cm"),
    clientId: client.id,
    clientName: client.name,
    planKey: plan.planKey,
    saleAmount: plan.saleAmount,
    resellerKeep: plan.resellerKeep,
    adminShare: plan.adminShare,
    status: "pending",
    createdAt: now,
    settledAt: null,
  };
  commit((draft) => {
    draft.ledger = [entry, ...draft.ledger];
    draft.clients = draft.clients.map((c) =>
      c.id === clientId && c.status !== "active" ? { ...c, status: "active" } : c,
    );
  });
  return entry;
}

/** Admin settled the split: the reseller's keep moves from pending to paid. */
export function settleEntry(id: string, now: number = Date.now()): CommissionEntry | null {
  const db = getDb();
  const entry = db.ledger.find((e) => e.id === id && e.status === "pending");
  if (!entry) return null;
  const settled: CommissionEntry = { ...entry, status: "paid", settledAt: now };
  commit((draft) => {
    draft.ledger = draft.ledger.map((e) => (e.id === id ? settled : e));
  });
  return settled;
}

/** Removes a client; its recorded sales stay in the ledger as history. */
export function removeClient(id: string): void {
  commit((db) => {
    db.clients = db.clients.filter((c) => c.id !== id);
  });
}

// ─── Signup link ─────────────────────────────────────────────────────────────

/** Shareable referral URL (attribution route pending — plan §5.5 task 3). */
export function signupLink(db: ResellingDb = getDb()): string {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return `${origin}/signup?ref=${db.signupSlug}`;
}
