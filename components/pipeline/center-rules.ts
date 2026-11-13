// What the admin set for the AI Sales Agent in the Agent Configuration Center (Admin > AI agents), as the Policy Gate and the pipeline
// wizard use it. The server serves it (GET /api/crm/agent-rules); this module holds the current values in the browser.
//
// The center can only TIGHTEN the gate: it adds banned terms, a platform send window every pipeline must also respect, a "needs approval"
// or "never autonomous" rule for sending, and a kill switch (agent paused). Consent, suppression, DLT/SPF checks, voice and budget
// limits stay in code and cannot be loosened from here. It also sets the DEFAULTS a new pipeline's agent starts with.
// Until the admin publishes a version every value is today's constant, so nothing changes.

import { PARAM_SCHEMAS, numParam, resolveParams, strParam, type ParamValue } from "@/lib/agents/params";

export type SendTier = "automate" | "human_approval" | "never_autonomous";

export interface SalesDefaults {
  quietStart: string; quietEnd: string; maxTouches: number; dailyCaps: { sms: number; call: number; email: number };
  maxDiscountPct: number; monthlyBudget: number; handoffAboveAmount: number; approvalsRequiredUntil: number;
}
export interface SalesRules {
  /** The agent is paused in the center (its own kill switch, or the master switch). Nothing is sent. */
  paused: boolean;
  bannedTerms: string[];
  sendTier: SendTier;
  /** The platform send window every pipeline must also respect. 00:00 to 23:59 = no extra limit. */
  window: { start: string; end: string };
  defaults: SalesDefaults;
}

export function salesRulesFrom(p: Record<string, ParamValue>, extra: { paused?: boolean; bannedTerms?: string[]; sendTier?: SendTier } = {}): SalesRules {
  return {
    paused: extra.paused === true,
    bannedTerms: (extra.bannedTerms ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 200),
    sendTier: extra.sendTier ?? "automate",
    window: { start: strParam(p, "platform_window_start"), end: strParam(p, "platform_window_end") },
    defaults: {
      quietStart: strParam(p, "quiet_start"), quietEnd: strParam(p, "quiet_end"), maxTouches: numParam(p, "max_touches"),
      dailyCaps: { sms: numParam(p, "daily_cap_sms"), call: numParam(p, "daily_cap_call"), email: numParam(p, "daily_cap_email") },
      maxDiscountPct: numParam(p, "max_discount_pct"), monthlyBudget: numParam(p, "monthly_budget"), handoffAboveAmount: numParam(p, "handoff_above_amount"),
      approvalsRequiredUntil: numParam(p, "approvals_required_until"),
    },
  };
}

export const DEFAULT_SALES_RULES: SalesRules = salesRulesFrom(resolveParams("ai-sales-agent", null));

/** Anything the server sent is re-checked; a missing or invalid value falls back to the default. */
export function cleanSalesRules(raw: unknown): SalesRules {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const d = (o.defaults && typeof o.defaults === "object" ? o.defaults : {}) as Record<string, unknown>;
  const caps = (d.dailyCaps && typeof d.dailyCaps === "object" ? d.dailyCaps : {}) as Record<string, unknown>;
  const w = (o.window && typeof o.window === "object" ? o.window : {}) as Record<string, unknown>;
  const s = (v: unknown) => (v === undefined || v === null ? "" : String(v));
  const p = resolveParams("ai-sales-agent", {
    quiet_start: s(d.quietStart), quiet_end: s(d.quietEnd), max_touches: s(d.maxTouches), daily_cap_sms: s(caps.sms), daily_cap_call: s(caps.call), daily_cap_email: s(caps.email),
    max_discount_pct: s(d.maxDiscountPct), monthly_budget: s(d.monthlyBudget), handoff_above_amount: s(d.handoffAboveAmount), approvals_required_until: s(d.approvalsRequiredUntil),
    platform_window_start: s(w.start), platform_window_end: s(w.end),
  });
  const tier = o.sendTier === "human_approval" || o.sendTier === "never_autonomous" ? o.sendTier : "automate";
  return salesRulesFrom(p, { paused: o.paused === true, bannedTerms: Array.isArray(o.bannedTerms) ? o.bannedTerms.filter((x): x is string => typeof x === "string") : [], sendTier: tier });
}

let current: SalesRules = DEFAULT_SALES_RULES;
export const getSalesRules = (): SalesRules => current;
export function applySalesRules(raw: unknown): SalesRules {
  current = cleanSalesRules(raw);
  return current;
}

let last = 0;
/** Browser: fetches the published rules at most once every few minutes. A failure keeps whatever is already set. */
export async function loadSalesRules(force = false): Promise<SalesRules | null> {
  if (typeof window === "undefined") return null;
  if (!force && Date.now() - last < 5 * 60_000) return current;
  last = Date.now();
  try {
    const r = await fetch("/api/crm/agent-rules", { cache: "no-store" });
    if (!r.ok) return null;
    const j = (await r.json()) as { rules?: unknown };
    return j.rules ? applySalesRules(j.rules) : null;
  } catch {
    return null;
  }
}

export { PARAM_SCHEMAS };
