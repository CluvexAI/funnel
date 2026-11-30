// AI Ads Portal — "AI Employee": goal-driven analysis (Create → Launch → Analyze → Act).
// Pure functions over the stored campaigns + daily insights. It compares each campaign with the owner's goal (today:
// Sales / ROAS) and proposes actions as ordinary recommendations, so approval, guardrails, the kill switch, the action
// log and undo all stay in the existing store.

import { crmMetrics, rowsInRange, totalsFor, byCampaign, type Totals } from "./insights";
import { orgGuardrail } from "./store";
import type { AdsState, Campaign, EmployeeGoal, Recommendation } from "./types";

export const DEFAULT_EMPLOYEE: EmployeeGoal = { goal: "sales", targetRoas: 3, monthlyBudget: 50_000 };

import { DEFAULT_RULES, MIN_CLICKS, MIN_SPEND, cleanRules, type EmployeeRules } from "./employee-rules";

export { DEFAULT_RULES, MIN_CLICKS, MIN_SPEND, cleanRules };
export type { EmployeeRules };

export type Verdict = "scale" | "hold" | "improve" | "pause" | "learning";

export interface CampaignVerdict {
  campaign: Campaign;
  totals: Totals;
  roas: number;
  ctr: number;
  verdict: Verdict;
  reason: string;
}

export interface EmployeeAnalysis {
  days: number;
  totals: Totals;
  roas: number;
  ctr: number;
  /** Blended ROAS as a share of the target (1 = on target). */
  progress: number;
  activeCampaigns: number;
  /** Sum of active daily budgets × 30. */
  projectedMonthlySpend: number;
  verdicts: CampaignVerdict[];
}

export function goalOf(state: AdsState): EmployeeGoal {
  return { ...DEFAULT_EMPLOYEE, ...(state.employee ?? {}) };
}

export function analyze(state: AdsState, goal: EmployeeGoal, days = 14, rules: EmployeeRules = DEFAULT_RULES): EmployeeAnalysis {
  const rows = rowsInRange(state, { accountId: state.selectedAccountId, days });
  const totals = totalsFor(rows);
  const per = byCampaign(rows);
  const campaigns = state.campaigns.filter((c) => c.status === "active" && (!state.selectedAccountId || c.accountId === state.selectedAccountId));

  const verdicts: CampaignVerdict[] = campaigns.map((campaign) => {
    const t = per.get(campaign.id) ?? { impressions: 0, clicks: 0, spend: 0, leads: 0, qualified: 0, won: 0, revenue: 0 };
    const m = crmMetrics(t);
    m.roas = Math.round(m.roas * 100) / 100; // compare at the precision shown, so 2.9999… counts as 3.0
    const target = goal.targetRoas;
    let verdict: Verdict;
    let reason: string;
    if (t.spend < rules.minSpend || t.clicks < rules.minClicks) {
      verdict = "learning";
      reason = `Only ₹${Math.round(t.spend).toLocaleString("en-IN")} spent and ${t.clicks} clicks in ${days} days — too early to judge.`;
    } else if (m.roas >= target * rules.scaleAt) {
      verdict = "scale";
      reason = `ROAS ${m.roas.toFixed(1)}x is above your ${target.toFixed(1)}x goal — room to spend more.`;
    } else if (m.roas < target * rules.pauseAt) {
      verdict = "pause";
      reason = `ROAS ${m.roas.toFixed(1)}x is less than half of your ${target.toFixed(1)}x goal after ₹${Math.round(t.spend).toLocaleString("en-IN")} spent.`;
    } else if (m.roas < target) {
      verdict = "improve";
      reason = `ROAS ${m.roas.toFixed(1)}x is below your ${target.toFixed(1)}x goal — refresh the creative or tighten targeting.`;
    } else {
      verdict = "hold";
      reason = `ROAS ${m.roas.toFixed(1)}x is on target — keep it running.`;
    }
    return { campaign, totals: t, roas: m.roas, ctr: m.ctr, verdict, reason };
  });

  const m = crmMetrics(totals);
  return {
    days,
    totals,
    roas: m.roas,
    ctr: m.ctr,
    progress: goal.targetRoas > 0 ? m.roas / goal.targetRoas : 0,
    activeCampaigns: campaigns.length,
    projectedMonthlySpend: campaigns.reduce((n, c) => n + c.dailyBudget * 30, 0),
    verdicts,
  };
}

const money = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

/** Turn the verdicts into pending recommendations (the Act step). Ids are stable per campaign + kind. */
export function proposeActions(state: AdsState, a: EmployeeAnalysis, goal: EmployeeGoal, now = Date.now(), rules: EmployeeRules = DEFAULT_RULES): Recommendation[] {
  const guard = orgGuardrail(state);
  const out: Recommendation[] = [];
  let projected = a.projectedMonthlySpend;

  for (const v of a.verdicts) {
    const c = v.campaign;
    const base = { accountId: c.accountId, campaignId: c.id, status: "pending" as const, createdAt: now };
    const evidence = [
      `Last ${a.days} days: ${money(v.totals.spend)} spent, ${money(v.totals.revenue)} revenue, ROAS ${v.roas.toFixed(2)}x (goal ${goal.targetRoas.toFixed(1)}x)`,
      `${v.totals.clicks.toLocaleString("en-IN")} clicks, CTR ${(v.ctr * 100).toFixed(2)}%, ${v.totals.won} sales`,
    ];

    if (v.verdict === "pause") {
      out.push({
        ...base, id: `emp-pause-${c.id}`, type: "pause_campaign", riskTier: "R2",
        summary: `Pause "${c.name}" — it returns ${v.roas.toFixed(1)}x against a ${goal.targetRoas.toFixed(1)}x goal`,
        evidence: [...evidence, v.reason],
        expectedImpact: `Stops ~${money(c.dailyBudget)}/day of under-performing spend`,
        action: { kind: "pause_campaign", targetId: c.id, before: { status: c.status }, after: { status: "paused" }, inverse: { status: c.status } },
      });
    } else if (v.verdict === "scale") {
      // Stay inside the org guardrails: at most +20%, never above the daily cap or the allowed change per step.
      const maxStep = Math.min(rules.maxStepPct, guard.maxBudgetChangePct);
      let next = Math.round(c.dailyBudget * (1 + maxStep / 100));
      next = Math.min(next, guard.dailyCap);
      const extraMonthly = (next - c.dailyBudget) * 30;
      if (next <= c.dailyBudget) continue;
      if (projected + extraMonthly > goal.monthlyBudget) continue; // would break the monthly budget
      projected += extraMonthly;
      out.push({
        ...base, id: `emp-scale-${c.id}`, type: "set_budget", riskTier: "R2",
        summary: `Raise "${c.name}" daily budget ${money(c.dailyBudget)} → ${money(next)} (+${maxStep}%)`,
        evidence: [...evidence, v.reason, `Monthly spend stays within your ${money(goal.monthlyBudget)} budget`],
        expectedImpact: `About +${money(v.totals.revenue / a.days * (next / c.dailyBudget - 1))}/day extra revenue if ROAS holds`,
        action: { kind: "set_budget", targetId: c.id, before: { dailyBudget: c.dailyBudget }, after: { dailyBudget: next }, inverse: { dailyBudget: c.dailyBudget } },
      });
    } else if (v.verdict === "improve") {
      out.push({
        ...base, id: `emp-refresh-${c.id}`, type: "creative_refresh", riskTier: "R1",
        summary: `Refresh the ad creative on "${c.name}" (ROAS ${v.roas.toFixed(1)}x, goal ${goal.targetRoas.toFixed(1)}x)`,
        evidence: [...evidence, v.reason],
        expectedImpact: "Fresh creative usually lifts CTR and conversion rate",
        action: null,
      });
    }
  }
  return out;
}
