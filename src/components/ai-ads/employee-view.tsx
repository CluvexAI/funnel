// AI Ads Portal — AI Employee tab: set a Sales / ROAS goal, then follow Create → Launch → Analyze → Act.
// Analysis is computed from the portal's own campaigns and insights (components/ai-ads/employee.ts); proposed actions
// are normal recommendations, applied through the existing approval, guardrail, kill-switch and undo path.

"use client";

import { useEffect, useMemo, useState } from "react";
import { addRecommendations, applyRecommendation, dismissRecommendation, setEmployeeGoal, useAdsState } from "./store";
import { loadAdAgentRules } from "./agent-rules";
import { DEFAULT_RULES, analyze, goalOf, proposeActions, type EmployeeRules, type Verdict } from "./employee";
import { confirmDialog, fmtMoney, toast } from "@/components/pipeline/ui";

const VERDICT_META: Record<Verdict, { label: string; tone: string }> = {
  scale: { label: "Scale up", tone: "badge-success" },
  hold: { label: "On target", tone: "badge-neutral" },
  improve: { label: "Improve", tone: "badge-warning" },
  pause: { label: "Pause", tone: "badge-danger" },
  learning: { label: "Learning", tone: "badge-neutral" },
};

function Step({ n, title, done, children }: { n: number; title: string; done?: boolean; children: React.ReactNode }) {
  return (
    <section className="card" style={{ padding: "1.1rem 1.25rem", marginBottom: "1rem" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "0.65rem", marginBottom: "0.75rem" }}>
        <span
          aria-hidden="true"
          style={{ width: 26, height: 26, borderRadius: "50%", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: "0.72rem", fontWeight: 800, color: done ? "#fff" : "var(--accent-light)", background: done ? "var(--accent)" : "color-mix(in srgb, var(--accent) 14%, transparent)", border: "1px solid color-mix(in srgb, var(--accent) 40%, transparent)" }}
        >
          {done ? "✓" : n}
        </span>
        <h3 style={{ fontSize: "0.95rem", fontWeight: 700, margin: 0 }}>{title}</h3>
      </div>
      {children}
    </section>
  );
}

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "good" | "bad" }) {
  return (
    <div style={{ flex: "1 1 140px", padding: "0.75rem 0.9rem", borderRadius: 12, background: "var(--bg-elevated)", border: "1px solid var(--border)" }}>
      <div style={{ fontSize: "0.66rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.06em", fontWeight: 700 }}>{label}</div>
      <div style={{ fontSize: "1.25rem", fontWeight: 800, marginTop: 2, color: tone === "good" ? "var(--green-400)" : tone === "bad" ? "var(--red-400)" : "var(--text-primary)" }}>{value}</div>
      {sub ? <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", marginTop: 2 }}>{sub}</div> : null}
    </div>
  );
}

export function EmployeeView({ onCreate, onOpenCampaigns }: { onCreate: () => void; onOpenCampaigns: () => void }) {
  const state = useAdsState();
  const goal = goalOf(state);
  const [roasDraft, setRoasDraft] = useState<string | null>(null);
  const [budgetDraft, setBudgetDraft] = useState<string | null>(null);

  // The judging rules the admin published for this employee (defaults until then). Loaded after mount so the first render is identical.
  const [rules, setRules] = useState<EmployeeRules>(DEFAULT_RULES);
  useEffect(() => {
    let alive = true;
    void loadAdAgentRules().then((r) => { if (alive && r) setRules(r.employee); });
    return () => { alive = false; };
  }, []);

  const analysis = useMemo(() => analyze(state, goal, 14, rules), [state, goal, rules]);
  const active = state.campaigns.filter((c) => c.status === "active").length;
  const drafts = state.drafts.filter((d) => d.status !== "launched" && d.status !== "rejected").length;
  const pending = state.recommendations.filter((r) => r.status === "pending" && r.id.startsWith("emp-"));
  const onTarget = analysis.totals.spend > 0 && analysis.progress >= 1;
  const pct = Math.max(0, Math.min(100, Math.round(analysis.progress * 100)));

  const saveGoal = () => {
    setEmployeeGoal({
      targetRoas: roasDraft !== null ? Number(roasDraft) : goal.targetRoas,
      monthlyBudget: budgetDraft !== null ? Number(budgetDraft.replace(/[^0-9.]/g, "")) : goal.monthlyBudget,
    });
    setRoasDraft(null);
    setBudgetDraft(null);
    toast("Goal saved", "success");
  };

  const runAnalysis = () => {
    const added = addRecommendations(proposeActions(state, analysis, goal, Date.now(), rules));
    toast(added ? `${added} new action${added === 1 ? "" : "s"} proposed` : "Nothing new to propose — campaigns are on track or already queued", added ? "success" : "info");
  };

  return (
    <div>
      {/* Header + goal */}
      <section className="card" style={{ padding: "1.25rem", marginBottom: "1rem", background: "linear-gradient(135deg, color-mix(in srgb, var(--accent) 14%, var(--bg-panel)), var(--bg-panel) 65%)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.8rem", flexWrap: "wrap" }}>
          <div aria-hidden="true" style={{ width: 46, height: 46, borderRadius: 14, display: "flex", alignItems: "center", justifyContent: "center", fontSize: "1.4rem", background: "color-mix(in srgb, var(--accent) 20%, transparent)", border: "1px solid color-mix(in srgb, var(--accent) 40%, transparent)" }}>🤖</div>
          <div style={{ flex: "1 1 260px" }}>
            <h2 style={{ fontSize: "1.1rem", fontWeight: 800, margin: 0 }}>Your AI Employee</h2>
            <p style={{ fontSize: "0.78rem", color: "var(--text-muted)", margin: "0.2rem 0 0", lineHeight: 1.5 }}>
              Creates ads in a few clicks, launches them, analyzes results and proposes the next action to reach your goal. You approve every change.
            </p>
          </div>
        </div>
        <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", alignItems: "flex-end", marginTop: "1rem" }}>
          <label style={{ fontSize: "0.7rem", color: "var(--text-muted)", fontWeight: 700 }}>
            GOAL
            <div className="input" style={{ marginTop: 4, padding: "0.5rem 0.8rem", fontSize: "0.85rem", color: "var(--text-primary)" }}>Sales / ROAS</div>
          </label>
          <label style={{ fontSize: "0.7rem", color: "var(--text-muted)", fontWeight: 700 }}>
            TARGET ROAS (x)
            <input id="emp-target-roas" className="input" type="number" min={0.5} max={50} step={0.1} style={{ display: "block", marginTop: 4, width: 130 }} value={roasDraft ?? String(goal.targetRoas)} onChange={(e) => setRoasDraft(e.target.value)} />
          </label>
          <label style={{ fontSize: "0.7rem", color: "var(--text-muted)", fontWeight: 700 }}>
            MONTHLY AD BUDGET (₹)
            <input id="emp-monthly-budget" className="input" inputMode="numeric" style={{ display: "block", marginTop: 4, width: 170 }} value={budgetDraft ?? String(goal.monthlyBudget)} onChange={(e) => setBudgetDraft(e.target.value)} />
          </label>
          <button className="btn-secondary" id="emp-save-goal" disabled={roasDraft === null && budgetDraft === null} onClick={saveGoal}>Save goal</button>
        </div>
      </section>

      <Step n={1} title="Create a campaign" done={active + drafts > 0}>
        <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", margin: "0 0 0.7rem" }}>
          Pick your niche and the AI drafts the offer, headline and ad for you — three steps, no ad-manager knowledge needed.
        </p>
        <button className="btn-primary" id="emp-create" onClick={onCreate}>+ Create campaign</button>
      </Step>

      <Step n={2} title="Launch" done={active > 0}>
        <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", margin: "0 0 0.7rem" }}>
          {active > 0 ? `${active} campaign${active === 1 ? " is" : "s are"} live` : "No campaign is live yet"}
          {drafts > 0 ? ` · ${drafts} draft${drafts === 1 ? "" : "s"} waiting to be launched` : ""}.
        </p>
        <button className="btn-secondary" id="emp-open-campaigns" onClick={onOpenCampaigns}>Open campaigns</button>
      </Step>

      <Step n={3} title="Analyze" done={analysis.totals.spend > 0}>
        {analysis.totals.spend === 0 ? (
          <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", margin: 0 }}>No spend in the last 14 days yet. Results appear here once a campaign has run and synced.</p>
        ) : (
          <>
            <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", marginBottom: "0.9rem" }}>
              <Kpi label="Spend (14d)" value={fmtMoney(analysis.totals.spend)} />
              <Kpi label="Revenue (14d)" value={fmtMoney(analysis.totals.revenue)} />
              <Kpi label="ROAS" value={`${analysis.roas.toFixed(2)}x`} sub={`Goal ${goal.targetRoas.toFixed(1)}x`} tone={onTarget ? "good" : "bad"} />
              <Kpi label="CTR" value={`${(analysis.ctr * 100).toFixed(2)}%`} />
            </div>
            <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginBottom: 4 }}>
              {onTarget ? "You're meeting your goal." : "Progress to goal"} — {pct}% of target ROAS
            </div>
            <div style={{ height: 8, borderRadius: 999, background: "var(--bg-elevated)", overflow: "hidden", marginBottom: "0.9rem" }}>
              <div style={{ width: `${pct}%`, height: "100%", background: onTarget ? "var(--green-400)" : "var(--accent)", borderRadius: 999 }} />
            </div>
            {analysis.projectedMonthlySpend > goal.monthlyBudget ? (
              <div role="alert" style={{ fontSize: "0.74rem", color: "var(--yellow-400)", marginBottom: "0.8rem" }}>
                Active daily budgets add up to about {fmtMoney(analysis.projectedMonthlySpend)}/month, above your {fmtMoney(goal.monthlyBudget)} budget.
              </div>
            ) : null}
            <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
              {analysis.verdicts.map((v) => (
                <div key={v.campaign.id} style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap", padding: "0.55rem 0.75rem", borderRadius: 10, background: "var(--bg-elevated)", border: "1px solid var(--border)" }}>
                  <span className={`badge ${VERDICT_META[v.verdict].tone}`} style={{ fontSize: "0.6rem" }}>{VERDICT_META[v.verdict].label}</span>
                  <strong style={{ fontSize: "0.8rem" }}>{v.campaign.name}</strong>
                  <span style={{ fontSize: "0.72rem", color: "var(--text-muted)", flex: "1 1 220px" }}>{v.reason}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </Step>

      <Step n={4} title="Take action" done={analysis.totals.spend > 0 && pending.length === 0}>
        <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", margin: "0 0 0.7rem" }}>
          The AI employee proposes scaling winners, pausing losers and refreshing weak creative. Nothing changes until you approve it.
        </p>
        <button className="btn-primary" id="emp-run-analysis" onClick={runAnalysis} disabled={analysis.verdicts.length === 0}>Find next actions</button>
        {state.killSwitch ? <span className="badge badge-danger" style={{ marginLeft: "0.6rem", fontSize: "0.62rem" }}>Kill switch ON — actions are paused</span> : null}

        <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem", marginTop: "0.9rem" }}>
          {pending.length === 0 ? (
            <div style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>No actions waiting. Press “Find next actions” after your campaigns have some spend.</div>
          ) : null}
          {pending.map((rec) => (
            <div key={rec.id} className="card" style={{ padding: "0.85rem 1rem" }}>
              <div style={{ fontSize: "0.84rem", fontWeight: 700, lineHeight: 1.5 }}>{rec.summary}</div>
              <ul style={{ margin: "0.5rem 0 0", paddingLeft: "1.1rem", fontSize: "0.72rem", color: "var(--text-secondary)", lineHeight: 1.7 }}>
                {rec.evidence.map((e) => <li key={e}>{e}</li>)}
              </ul>
              <div style={{ display: "flex", gap: "0.55rem", alignItems: "center", marginTop: "0.7rem", flexWrap: "wrap" }}>
                <span className="badge badge-accent" style={{ fontSize: "0.62rem" }}>Expected: {rec.expectedImpact}</span>
                <div style={{ flex: 1 }} />
                <button className="btn-ghost" style={{ fontSize: "0.72rem", padding: "0.35rem 0.85rem" }} onClick={() => { dismissRecommendation(rec.id); toast("Skipped", "info"); }}>Skip</button>
                <button
                  className="btn-primary"
                  style={{ fontSize: "0.72rem", padding: "0.38rem 0.95rem" }}
                  id={`emp-approve-${rec.id}`}
                  onClick={async () => {
                    const ok = await confirmDialog("Approve and apply this change? It is logged with before/after, and you can undo it from the action log.", { confirmLabel: "Approve & apply" });
                    if (!ok) return;
                    const res = applyRecommendation(rec.id);
                    toast(res.ok ? "Applied — undo is available in the action log" : res.error ?? "Could not apply", res.ok ? "success" : "error");
                  }}
                >
                  Approve & apply
                </button>
              </div>
            </div>
          ))}
        </div>
      </Step>
    </div>
  );
}
