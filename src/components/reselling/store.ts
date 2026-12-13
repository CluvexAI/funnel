// Reselling Program persistence — localStorage-backed store with
// useSyncExternalStore (same pattern as components/pipeline/store.ts and
// components/funnel/storage.ts). All dashboard figures are computed from
// these records; the store seeds empty (no sales, no free trials given).

import { remoteKey } from "@/lib/sync/remote-key";
import { useEffect, useState, useSyncExternalStore } from "react";
import { RESELLER_STATUSES } from "./types";
import type {
  ClientSource,
  ClientStatus,
  CommissionEntry,
  CommissionPlan,
  ResellerClient,
  ResellingDb,
  ResellingMetrics,
  Reseller,
  ResellerTerms,
  OverridePayout,
  ResellerStatus,
} from "./types";

const STORAGE_KEY = "cluvex:reselling-v1";
const UPDATE_EVENT = "cluvex:reselling-updated";

export { RESELLER_STATUSES } from "./types";
export type {
  ClientSource,
  ClientStatus,
  CommissionEntry,
  CommissionPlan,
  ResellerClient,
  ResellingDb,
  ResellingMetrics,
  Reseller,
  ResellerStatus,
  ResellerTerms,
  OverridePayout,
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

/** The built-in top-level reseller. Pre-multi-reseller data (one reseller's own view) belongs to it. */
export const ROOT_RESELLER_ID = "rs-root";

function rootReseller(code: string, createdAt = 0): Reseller {
  return {
    id: ROOT_RESELLER_ID,
    name: "Main reseller",
    contact: "",
    sponsorId: null,
    inviteName: "",
    code,
    status: "active",
    trialEndsAt: null,
    expiresAt: null,
    suspendedFrom: null,
    terms: { resellerKeep: null, sponsorOverrides: [0, 0] },
    createdAt,
  };
}

// ─── Reseller status ─────────────────────────────────────────────────────────

export const RESELLER_STATUS_LABEL: Record<ResellerStatus, string> = {
  pending: "Pending",
  trial: "Trial",
  active: "Active",
  trial_expired: "Trial expired",
  expired: "Expired",
  suspended: "Suspended",
};

/** What each status lets a reseller do. One table, so changing a rule is a one-line edit. */
export const RESELLER_CAPS: Record<ResellerStatus, { grantTrials: boolean; recordSales: boolean }> = {
  pending: { grantTrials: false, recordSales: false },
  trial: { grantTrials: true, recordSales: true },
  active: { grantTrials: true, recordSales: true },
  trial_expired: { grantTrials: false, recordSales: false },
  expired: { grantTrials: false, recordSales: false },
  suspended: { grantTrials: false, recordSales: false },
};

const DAY = 24 * 60 * 60 * 1000;
export const DEFAULT_TRIAL_DAYS = 14;

/** The status at `now`: a trial past `trialEndsAt` reads as trial_expired, an active term past `expiresAt` as expired. */
export function effectiveResellerStatus(r: Reseller, now: number | null): ResellerStatus {
  if (now == null) return r.status;
  if (r.status === "trial" && r.trialEndsAt != null && now >= r.trialEndsAt) return "trial_expired";
  if (r.status === "active" && r.expiresAt != null && now >= r.expiresAt) return "expired";
  return r.status;
}

export function resellerCan(db: ResellingDb, id: string, what: "grantTrials" | "recordSales", now: number | null): boolean {
  const r = findReseller(db, id);
  return !!r && RESELLER_CAPS[effectiveResellerStatus(r, now)][what];
}

export interface StatusOptions {
  /** trial: length in days (default 14), or an explicit end. */
  trialDays?: number;
  trialEndsAt?: number | null;
  /** active: end of the membership term, null/undefined = no end date. */
  expiresAt?: number | null;
}

/** Pure transition: the reseller as it should look after moving to `status`. */
function withStatus(r: Reseller, status: ResellerStatus, opts: StatusOptions, now: number): Reseller {
  const was = effectiveResellerStatus(r, now);
  switch (status) {
    case "trial":
      return {
        ...r, status, suspendedFrom: null, expiresAt: null,
        trialEndsAt: opts.trialEndsAt ?? now + (opts.trialDays ?? DEFAULT_TRIAL_DAYS) * DAY,
      };
    case "active":
      return { ...r, status, suspendedFrom: null, trialEndsAt: null, expiresAt: opts.expiresAt === undefined ? r.expiresAt : opts.expiresAt };
    case "pending":
      return { ...r, status, suspendedFrom: null, trialEndsAt: null, expiresAt: null };
    case "suspended":
      return { ...r, status, suspendedFrom: r.status === "suspended" ? r.suspendedFrom : was };
    default: // trial_expired | expired
      return { ...r, status, suspendedFrom: null };
  }
}

export function emptyResellingDb(): ResellingDb {
  const signupSlug = Math.random().toString(36).slice(2, 10);
  return {
    version: 1,
    clients: [],
    ledger: [],
    commissionPlans: [{ ...DEFAULT_COMMISSION_PLAN }],
    monthlyTrialQuota: 50,
    monthlySalesGoal: 4,
    signupSlug,
    resellers: [rootReseller(signupSlug)],
    payoutLevels: 2,
    signupOfferEndsAt: null,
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
    const signupSlug =
      typeof db.signupSlug === "string" && db.signupSlug ? db.signupSlug : base.signupSlug;
    // Data saved before multi-reseller support: the single reseller becomes the root of the tree.
    const resellers: Reseller[] = (
      Array.isArray(db.resellers) && db.resellers.length > 0 ? db.resellers : [rootReseller(signupSlug)]
    ).map((r) => ({
      ...r,
      // Records from before the full lifecycle only had active/suspended; anything unknown reads as active.
      status: (RESELLER_STATUSES as readonly string[]).includes(r.status) ? r.status : "active",
      inviteName: typeof r.inviteName === "string" ? r.inviteName.trim().slice(0, INVITE_NAME_MAX) : "",
      trialEndsAt: typeof r.trialEndsAt === "number" ? r.trialEndsAt : null,
      expiresAt: typeof r.expiresAt === "number" ? r.expiresAt : null,
      suspendedFrom: (RESELLER_STATUSES as readonly string[]).includes(r.suspendedFrom as string) ? r.suspendedFrom : null,
    }));
    const fallbackId = resellers.some((r) => r.id === ROOT_RESELLER_ID) ? ROOT_RESELLER_ID : resellers[0].id;
    return {
      version: 1,
      resellers,
      payoutLevels:
        typeof db.payoutLevels === "number" && db.payoutLevels >= 0 ? Math.floor(db.payoutLevels) : base.payoutLevels,
      signupOfferEndsAt: typeof db.signupOfferEndsAt === "number" && Number.isFinite(db.signupOfferEndsAt) && db.signupOfferEndsAt > 0 ? db.signupOfferEndsAt : null,
      clients: (Array.isArray(db.clients) ? db.clients : base.clients).map((c) => ({
        ...c,
        resellerId: c.resellerId || fallbackId,
      })),
      ledger: (Array.isArray(db.ledger) ? db.ledger : base.ledger).map((e) => ({
        ...e,
        resellerId: e.resellerId || fallbackId,
        overrides: Array.isArray(e.overrides) ? e.overrides : [],
      })),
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
      signupSlug,
    };
  } catch {
    return emptyResellingDb();
  }
}

// ─── Persistence: InsForge via /api/reselling ────────────────────────────────
// The whole Reselling Program database (resellers, clients, ledger, commission plans, settings) is stored in InsForge.
// This module keeps an in-memory copy and saves every change (debounced, revision-checked) through lib/sync/remote-key.ts.
// The old browser copy (`cluvex:reselling-v1`) is read once to migrate it up and then deleted. If the server has no
// database yet, the default one (including the signup code) is created and saved right away, so it exists server-side
// from the first visit and invite links resolve even before anything is edited.

const resellingKey = remoteKey("reselling", STORAGE_KEY, { endpoint: "/api/reselling" });

function getDb(): ResellingDb {
  if (typeof window === "undefined") return cacheDb;
  const raw = resellingKey.get();
  if (!cacheReady || raw !== cacheRaw) {
    cacheReady = true;
    cacheRaw = raw;
    cacheDb = sanitize(raw);
  }
  return cacheDb;
}

function persist(next: ResellingDb): void {
  // In-memory state always updates (SSR and tests have no browser storage).
  cacheDb = next;
  if (typeof window === "undefined") return;
  const raw = JSON.stringify(next);
  resellingKey.set(raw);
  cacheRaw = raw;
  window.dispatchEvent(new Event(UPDATE_EVENT));
}

/** Adopt a reselling snapshot returned by a dedicated server mutation (never triggers a full-doc PUT). */
export function adoptResellingSnapshot(raw: string, rev?: number): void {
  cacheReady = true;
  cacheRaw = raw;
  cacheDb = sanitize(raw);
  if (typeof window === "undefined") return;
  resellingKey.adopt?.(raw, rev);
  window.dispatchEvent(new Event(UPDATE_EVENT));
}

/** Server reachable but empty (and nothing to migrate): save the default database now. */
function seedIfEmpty(): void {
  if (resellingKey.status() !== "ready" || resellingKey.get() !== null) return;
  const raw = JSON.stringify(getDb());
  resellingKey.set(raw);
  cacheRaw = raw;
}

function commit(mutator: (db: ResellingDb) => void): void {
  const draft: ResellingDb = { ...getDb() };
  mutator(draft);
  persist(draft);
}

function subscribe(onStoreChange: () => void): () => void {
  const handleLocal = () => onStoreChange();
  window.addEventListener(UPDATE_EVENT, handleLocal);
  const offRemote = resellingKey.subscribe(() => { seedIfEmpty(); onStoreChange(); });
  return () => {
    window.removeEventListener(UPDATE_EVENT, handleLocal);
    offRemote();
  };
}

/** Subscribe outside React (tests, scripts): starts the server sync like useReselling does. */
export const subscribeReselling = subscribe;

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

// ─── Sponsor tree ────────────────────────────────────────────────────────────

export function findReseller(db: ResellingDb, id: string | null | undefined): Reseller | undefined {
  return id ? db.resellers.find((r) => r.id === id) : undefined;
}

/** Sponsors above `id`, nearest first, capped at `levels` (cycle-safe). */
export function uplineOf(db: ResellingDb, id: string, levels: number = db.payoutLevels): Reseller[] {
  const out: Reseller[] = [];
  const seen = new Set<string>([id]);
  let cur = findReseller(db, findReseller(db, id)?.sponsorId);
  while (cur && out.length < levels && !seen.has(cur.id)) {
    out.push(cur);
    seen.add(cur.id);
    cur = findReseller(db, cur.sponsorId);
  }
  return out;
}

/** Everyone below `id` in the tree (direct and indirect). */
export function downlineOf(db: ResellingDb, id: string): Reseller[] {
  const out: Reseller[] = [];
  const queue = [id];
  const seen = new Set<string>([id]);
  while (queue.length) {
    const parent = queue.shift()!;
    for (const r of db.resellers) {
      if (r.sponsorId === parent && !seen.has(r.id)) {
        seen.add(r.id);
        out.push(r);
        queue.push(r.id);
      }
    }
  }
  return out;
}

/** Depth-first rows for rendering the tree (roots first, children indented by `depth`).
 *  When `underId` is given (partner view), returns only the resellers appointed under `underId`, never `underId` itself. */
export function resellerTree(db: ResellingDb, underId?: string | null): { reseller: Reseller; depth: number }[] {
  const ids = new Set(db.resellers.map((r) => r.id));
  const rows: { reseller: Reseller; depth: number }[] = [];
  const seen = new Set<string>(underId ? [underId] : []);
  const visit = (r: Reseller, depth: number) => {
    if (seen.has(r.id)) return;
    seen.add(r.id);
    rows.push({ reseller: r, depth });
    for (const c of db.resellers.filter((x) => x.sponsorId === r.id)) visit(c, depth + 1);
  };
  if (underId) {
    for (const r of db.resellers.filter((x) => x.sponsorId === underId)) visit(r, 0);
    return rows;
  }
  for (const r of db.resellers.filter((x) => x.sponsorId === null || !ids.has(x.sponsorId))) visit(r, 0);
  for (const r of db.resellers) visit(r, 0); // anything left (cycle) still shows
  return rows;
}

function uniqueCode(db: ResellingDb, wanted?: string): string {
  const clean = (wanted ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  let code = clean || Math.random().toString(36).slice(2, 10);
  while (db.resellers.some((r) => r.code === code)) code = `${clean || "r"}-${Math.random().toString(36).slice(2, 6)}`;
  return code;
}

/** Money terms must fit inside the sale: keep + overrides <= saleAmount (the rest is admin's share). */
export function termsFit(db: ResellingDb, terms: ResellerTerms, now: number | null = null): boolean {
  const plan = activePlan(db, now);
  const keep = terms.resellerKeep ?? plan.resellerKeep;
  const overrides = terms.sponsorOverrides.slice(0, db.payoutLevels).reduce((a, b) => a + b, 0);
  return terms.sponsorOverrides.every((n) => n >= 0) && keep >= 0 && keep + overrides <= plan.saleAmount;
}

/** Set (or, with null, remove) the deadline of the signup offer. It must be in the future; the signup page counts down to it. */
export function setSignupOfferEndsAt(endsAt: number | null, now: number = Date.now()): { ok: true } | { ok: false; reason: "past" | "invalid" } {
  if (endsAt !== null) {
    if (!Number.isFinite(endsAt)) return { ok: false, reason: "invalid" };
    if (endsAt <= now) return { ok: false, reason: "past" };
  }
  commit((d) => {
    d.signupOfferEndsAt = endsAt;
  });
  return { ok: true };
}

export const INVITE_NAME_MAX = 40;

/** Tidy a display name: collapse spaces, cap the length. */
export const cleanInviteName = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, INVITE_NAME_MAX) : "");

/** The name a reseller's signup page greets people with: their invite name, else their first name. */
export function inviteDisplayName(r: Pick<Reseller, "name" | "inviteName">): string {
  return r.inviteName?.trim() || r.name.trim().split(/\s+/)[0] || "";
}

export interface ResellerInput {
  name: string;
  contact?: string;
  sponsorId?: string | null;
  terms?: Partial<ResellerTerms>;
  code?: string;
  inviteName?: string;
  /** Starting status; defaults to "active" (an admin creating the account is the approval). */
  status?: ResellerStatus;
  statusOptions?: StatusOptions;
}

export function addReseller(
  input: ResellerInput,
  now: number = Date.now(),
): { ok: true; reseller: Reseller } | { ok: false; reason: "invalid" | "sponsor" | "terms" } {
  const name = (input.name ?? "").trim();
  if (!name) return { ok: false, reason: "invalid" };
  const db = getDb();
  const sponsorId = input.sponsorId ?? null;
  if (sponsorId !== null && !findReseller(db, sponsorId)) return { ok: false, reason: "sponsor" };
  const terms: ResellerTerms = {
    resellerKeep: input.terms?.resellerKeep ?? null,
    sponsorOverrides: input.terms?.sponsorOverrides ?? [0, 0],
  };
  if (!termsFit(db, terms, now)) return { ok: false, reason: "terms" };
  const reseller: Reseller = {
    id: uid("rs"),
    name,
    contact: (input.contact ?? "").trim(),
    sponsorId,
    inviteName: cleanInviteName(input.inviteName),
    code: uniqueCode(db, input.code ?? name),
    status: "active",
    trialEndsAt: null,
    expiresAt: null,
    suspendedFrom: null,
    terms,
    createdAt: now,
  };
  const created = withStatus(reseller, input.status ?? "active", input.statusOptions ?? {}, now);
  commit((d) => {
    d.resellers = [...d.resellers, created];
  });
  return { ok: true, reseller: created };
}

/** Admin edits a reseller's profile and/or money terms. Future sales only; past ledger rows are frozen. */
export function updateReseller(
  id: string,
  patch: { name?: string; contact?: string; inviteName?: string; status?: ResellerStatus; statusOptions?: StatusOptions; terms?: Partial<ResellerTerms> },
  now: number = Date.now(),
): { ok: true } | { ok: false; reason: "missing" | "terms" } {
  const db = getDb();
  const cur = findReseller(db, id);
  if (!cur) return { ok: false, reason: "missing" };
  const terms: ResellerTerms = {
    resellerKeep: patch.terms && "resellerKeep" in patch.terms ? patch.terms.resellerKeep ?? null : cur.terms.resellerKeep,
    sponsorOverrides: patch.terms?.sponsorOverrides ?? cur.terms.sponsorOverrides,
  };
  if (!termsFit(db, terms, now)) return { ok: false, reason: "terms" };
  commit((d) => {
    d.resellers = d.resellers.map((r) => {
      if (r.id !== id) return r;
      const next = {
        ...r,
        name: patch.name?.trim() || r.name,
        contact: patch.contact !== undefined ? patch.contact.trim() : r.contact,
        inviteName: patch.inviteName !== undefined ? cleanInviteName(patch.inviteName) : r.inviteName,
        terms,
      };
      return patch.status ? withStatus(next, patch.status, patch.statusOptions ?? {}, now) : next;
    });
  });
  return { ok: true };
}

/** Admin moves a reseller to another status (approve, start a trial, activate until a date, suspend...). */
export function setResellerStatus(
  id: string,
  status: ResellerStatus,
  opts: StatusOptions = {},
  now: number = Date.now(),
): { ok: true } | { ok: false; reason: "missing" | "root" } {
  const db = getDb();
  if (!findReseller(db, id)) return { ok: false, reason: "missing" };
  // The built-in top-level reseller is the program owner's own account: it can't be locked out of its own data.
  if (id === ROOT_RESELLER_ID && status !== "active") return { ok: false, reason: "root" };
  commit((d) => {
    d.resellers = d.resellers.map((r) => (r.id === id ? withStatus(r, status, opts, now) : r));
  });
  return { ok: true };
}

/** Undo a suspension: back to where the reseller was (pending / trial / active), otherwise active. */
export function reactivateReseller(id: string, now: number = Date.now()): { ok: true } | { ok: false; reason: "missing" | "not_suspended" } {
  const r = findReseller(getDb(), id);
  if (!r) return { ok: false, reason: "missing" };
  if (r.status !== "suspended") return { ok: false, reason: "not_suspended" };
  const back = r.suspendedFrom && ["pending", "trial", "active"].includes(r.suspendedFrom) ? r.suspendedFrom : "active";
  // Restore dates unchanged: a trial that ran out while suspended reads as trial_expired again.
  commit((d) => {
    d.resellers = d.resellers.map((x) => (x.id === id ? { ...x, status: back, suspendedFrom: null } : x));
  });
  void now;
  return { ok: true };
}

/** Re-parent a reseller (null = top level). Rejects cycles. Past commissions keep the upline they were paid to. */
export function setSponsor(id: string, sponsorId: string | null): { ok: true } | { ok: false; reason: "missing" | "cycle" } {
  const db = getDb();
  if (!findReseller(db, id) || (sponsorId !== null && !findReseller(db, sponsorId))) return { ok: false, reason: "missing" };
  if (sponsorId !== null && (sponsorId === id || downlineOf(db, id).some((r) => r.id === sponsorId))) {
    return { ok: false, reason: "cycle" };
  }
  commit((d) => {
    d.resellers = d.resellers.map((r) => (r.id === id ? { ...r, sponsorId } : r));
  });
  return { ok: true };
}

/** Delete a reseller with no clients, sales or downline. Otherwise suspend instead. */
export function removeReseller(id: string): { ok: true } | { ok: false; reason: "in_use" | "root" } {
  const db = getDb();
  if (id === ROOT_RESELLER_ID) return { ok: false, reason: "root" };
  const used =
    db.clients.some((c) => c.resellerId === id) ||
    db.ledger.some((e) => e.resellerId === id || e.overrides.some((o) => o.resellerId === id)) ||
    db.resellers.some((r) => r.sponsorId === id);
  if (used) return { ok: false, reason: "in_use" };
  commit((d) => {
    d.resellers = d.resellers.filter((r) => r.id !== id);
  });
  return { ok: true };
}

// ─── Metrics (the dashboard's four top cards + quota widgets) ────────────────

/**
 * All dashboard figures, computed from the records. Pass `resellerId` for one reseller's view
 * (their own clients/sales, plus overrides earned from their downline); omit it for the whole program.
 *
 * `now` is deliberately NOT defaulted to `Date.now()`: with Cache Components,
 * a current-time read during render blocks the route prerender
 * ("blocking-prerender-current-time"). Pass a clock from an event handler or
 * test; in render, use the deferred `useNow()` hook. Without a clock the
 * month-window figures read as 0 and the base commission plan is used; the
 * clock-free totals (earned, clients, dues) are still real.
 */
export function resellingMetrics(
  db: ResellingDb,
  now: number | null = null,
  resellerId: string | null = null,
): ResellingMetrics {
  // No clock -> Infinity keeps every record outside the month window.
  const monthStart = now == null ? Number.POSITIVE_INFINITY : startOfMonth(now);
  const plan = activePlan(db, now);
  const clients = resellerId ? db.clients.filter((c) => c.resellerId === resellerId) : db.clients;
  const sales = resellerId ? db.ledger.filter((e) => e.resellerId === resellerId) : db.ledger;
  const overridesTo = (e: CommissionEntry) =>
    e.overrides.filter((o) => !resellerId || o.resellerId === resellerId).reduce((s, o) => s + o.amount, 0);
  // Earnings = own keep on own sales + overrides earned on anyone's sale.
  const earningEntries = resellerId
    ? db.ledger.filter((e) => e.resellerId === resellerId || e.overrides.some((o) => o.resellerId === resellerId))
    : db.ledger;
  const earned = (e: CommissionEntry) =>
    (!resellerId || e.resellerId === resellerId ? e.resellerKeep : 0) + overridesTo(e);
  const monthSales = sales.filter((e) => e.createdAt >= monthStart);
  return {
    totalEarned: earningEntries.reduce((sum, e) => sum + earned(e), 0),
    totalClients: clients.length,
    pendingDues: sales.filter((e) => e.status === "pending").reduce((sum, e) => sum + e.adminShare, 0),
    paidCommission: earningEntries.filter((e) => e.status === "paid").reduce((sum, e) => sum + earned(e), 0),
    trialsUsed: clients.filter((c) => c.source === "free_trial" && c.createdAt >= monthStart).length,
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
  /** Owning reseller; defaults to the root reseller. */
  resellerId?: string;
}

export function addClient(input: ClientInput, now: number = Date.now()): ResellerClient | null {
  const name = (input.name ?? "").trim();
  if (!name) return null;
  const db = getDb();
  const resellerId =
    input.resellerId && findReseller(db, input.resellerId) ? input.resellerId : db.resellers[0]?.id ?? ROOT_RESELLER_ID;
  const client: ResellerClient = {
    id: uid("cl"),
    resellerId,
    name,
    contact: (input.contact ?? "").trim(),
    status: input.status ?? "lead",
    source: input.source ?? "manual",
    createdAt: now,
  };
  commit((d) => {
    d.clients = [client, ...d.clients];
  });
  return client;
}

/**
 * Plan 5.5 header action: creates a `clients` row with status 'trial' and
 * consumes one slot of the reseller's free-trial quota this month (no carry-over).
 */
export function grantFreeTrial(
  input: { name: string; contact?: string; resellerId?: string },
  now: number = Date.now(),
): { ok: true; client: ResellerClient } | { ok: false; reason: "quota" | "invalid" | "status" } {
  const db = getDb();
  const owner = input.resellerId && findReseller(db, input.resellerId) ? input.resellerId : db.resellers[0]?.id ?? ROOT_RESELLER_ID;
  if (!resellerCan(db, owner, "grantTrials", now)) return { ok: false, reason: "status" };
  const m = resellingMetrics(db, now, input.resellerId ?? null);
  if (m.trialsUsed >= m.trialLimit) return { ok: false, reason: "quota" };
  const client = addClient(
    { name: input.name, contact: input.contact, status: "trial", source: "free_trial", resellerId: input.resellerId },
    now,
  );
  if (!client) return { ok: false, reason: "invalid" };
  return { ok: true, client };
}

/** What a sale by `resellerId` splits into, using the seller's admin-defined terms and live upline. */
export function previewSplit(db: ResellingDb, resellerId: string, now: number | null = null) {
  const plan = activePlan(db, now);
  const seller = findReseller(db, resellerId);
  const keep = seller?.terms.resellerKeep ?? plan.resellerKeep;
  const overrides: OverridePayout[] = uplineOf(db, resellerId).flatMap((sponsor, i) => {
    const amount = seller?.terms.sponsorOverrides[i] ?? 0;
    return amount > 0 ? [{ resellerId: sponsor.id, level: i + 1, amount }] : [];
  });
  const adminShare = plan.saleAmount - keep - overrides.reduce((s, o) => s + o.amount, 0);
  return { plan, keep, overrides, adminShare };
}

/**
 * Client -> sale -> commission flow: inserts a ledger row with the seller's keep, the upline overrides and
 * the admin remainder frozen at sale time, and transitions the client to `active`.
 */
export function recordSale(clientId: string, now: number = Date.now()): CommissionEntry | null {
  const db = getDb();
  const client = db.clients.find((c) => c.id === clientId);
  if (!client) return null;
  if (!resellerCan(db, client.resellerId, "recordSales", now)) return null;
  const { plan, keep, overrides, adminShare } = previewSplit(db, client.resellerId, now);
  if (adminShare < 0) return null;
  const entry: CommissionEntry = {
    id: uid("cm"),
    resellerId: client.resellerId,
    overrides,
    clientId: client.id,
    clientName: client.name,
    planKey: plan.planKey,
    saleAmount: plan.saleAmount,
    resellerKeep: keep,
    adminShare,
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

/** Admin settled the split: the keep and every override move from pending to paid. */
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

/** Shareable referral URL for a reseller (attribution route pending, plan 5.5 task 3). */
export function signupLink(db: ResellingDb = getDb(), resellerId?: string | null): string {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const code = findReseller(db, resellerId)?.code ?? db.signupSlug;
  return `${origin}/signup?ref=${code}`;
}
