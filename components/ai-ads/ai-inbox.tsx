// AI Ads Portal — AI recommendation inbox (plan §7.3, §8.2): cards grouped by risk tier
// with evidence, expected impact and Approve / Dismiss. R2/R3 only execute after approval;
// the kill switch halts every AI-initiated action.

"use client";

import { useState } from "react";
import { RISK_TIER_META } from "./catalog";
import { crmMetrics, rowsInRange, totalsFor } from "./insights";
import { applyRecommendation, dismissRecommendation, setKillSwitch, useAdsState } from "./store";
import type { Recommendation, RiskTier } from "./types";
import { confirmDialog, fmtMoney, toast } from "@/components/pipeline/ui";

function RecCard({ rec }: { rec: Recommendation }) {
  const state = useAdsState();
  const [showWhy, setShowWhy] = useState(false);
  const campaign = state.campaigns.find((c) => c.id === rec.campaignId);
  const tier = RISK_TIER_META[rec.riskTier];

  return (
    <div
      className="card"
      style={{
        padding: "1.05rem 1.25rem",
        borderLeft: `3px solid ${tier.tone === "danger" ? "var(--red-400)" : tier.tone === "warning" ? "var(--yellow-400)" : "var(--green-400)"}`,
      }}
    >
      <div style={{ display: "flex", gap: "0.55rem", alignItems: "center", flexWrap: "wrap" }}>
        <span className={`badge ${tier.tone === "danger" ? "badge-danger" : tier.tone === "warning" ? "badge-warning" : "badge-success"}`} style={{ fontSize: "0.6rem" }}>
          {tier.label}
        </span>
        {campaign ? <span style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>→ {campaign.name}</span> : null}
        <div style={{ flex: 1 }} />
        <span style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>{new Date(rec.createdAt).toLocaleString()}</span>
      </div>

      <div style={{ fontSize: "0.86rem", fontWeight: 700, color: "var(--text-primary)", marginTop: "0.55rem", lineHeight: 1.5 }}>
        {rec.summary}
      </div>

      <button
        className="btn-ghost"
        style={{ fontSize: "0.68rem", padding: "0.2rem 0.55rem", marginTop: "0.45rem" }}
        id={`ads-rec-why-${rec.id}`}
        onClick={() => setShowWhy((v) => !v)}
      >
        {showWhy ? "Hide evidence ▲" : "Why? ▼"}
      </button>
      {showWhy ? (
        <div style={{ marginTop: "0.55rem", padding: "0.65rem 0.85rem", background: "var(--bg-elevated)", borderRadius: 10, fontSize: "0.72rem", color: "var(--text-secondary)", lineHeight: 1.7 }}>
          {rec.evidence.map((e) => (
            <div key={e}>· {e}</div>
          ))}
          <div style={{ marginTop: "0.45rem", color: "var(--text-muted)" }}>
            Data window: last 14 days · confidence: {rec.riskTier === "R1" ? "high" : "medium"} · proposer: Campaign Analyst / Optimizer agents
          </div>
        </div>
      ) : null}

      <div style={{ display: "flex", gap: "0.55rem", alignItems: "center", marginTop: "0.75rem", flexWrap: "wrap" }}>
        <span className="badge badge-accent" style={{ fontSize: "0.62rem" }}>Expected: {rec.expectedImpact}</span>
        <div style={{ flex: 1 }} />
        {rec.status === "pending" ? (
          <>
            <button
              className="btn-ghost"
              style={{ fontSize: "0.72rem", padding: "0.35rem 0.85rem" }}
              onClick={async () => {
                const ok = await confirmDialog("Dismiss this recommendation? It stays in the audit log.", { confirmLabel: "Dismiss" });
                if (ok) {
                  dismissRecommendation(rec.id);
                  toast("Recommendation dismissed", "info");
                }
              }}
            >
              Dismiss
            </button>
            <button
              className="btn-primary"
              style={{ fontSize: "0.72rem", padding: "0.38rem 0.95rem" }}
              id={`ads-rec-approve-${rec.id}`}
              onClick={async () => {
                const ok = await confirmDialog(
                  `Approve and apply? This executes a ${rec.riskTier} action on the platform. It is logged with before/after and undo is available where reversible.`,
                  { confirmLabel: "Approve & apply" },
                );
                if (!ok) return;
                const res = applyRecommendation(rec.id);
                if (res.ok) toast("Action applied and logged — undo available in the action log", "success");
                else toast(res.error ?? "Could not apply", "error");
              }}
            >
              Approve & apply
            </button>
          </>
        ) : (
          <span className={`badge ${rec.status === "applied" ? "badge-success" : rec.status === "blocked" ? "badge-danger" : "badge-neutral"}`}>
            {rec.status === "applied" ? `Applied${rec.decidedAt ? ` · ${new Date(rec.decidedAt).toLocaleDateString()}` : ""}` : rec.status}
          </span>
        )}
      </div>
    </div>
  );
}

export function AiInbox() {
  const state = useAdsState();
  const pending = state.recommendations.filter((r) => r.status === "pending");
  const decided = state.recommendations.filter((r) => r.status !== "pending");
  const totals = totalsFor(rowsInRange(state, { days: 30 }));
  const crm = crmMetrics(totals);

  const summary = pending.length
    ? `Last 30 days: ${totals.leads} leads at ${fmtMoney(crm.cpl)} each; ${totals.qualified} qualified, ${totals.won} won (${fmtMoney(totals.revenue)}). ` +
      `${pending.length} recommendation${pending.length === 1 ? "" : "s"} need attention. Biggest lever: budget pacing between retargeting and prospecting.`
    : `Last 30 days: ${totals.leads} leads at ${fmtMoney(crm.cpl)} each; ROAS ${crm.roas.toFixed(1)}x. Inbox is clear — the analysts will surface new opportunities after the next sync.`;

  const groups: RiskTier[] = ["R1", "R2", "R3"];

  return (
    <div>
      {state.killSwitch ? (
        <div
          style={{
            padding: "0.95rem 1.15rem", borderRadius: 14, marginBottom: "1rem",
            background: "color-mix(in srgb, var(--red-500) 10%, transparent)", border: "1px solid color-mix(in srgb, var(--red-500) 35%, transparent)",
            display: "flex", alignItems: "center", gap: "0.85rem", flexWrap: "wrap",
          }}
        >
          <span className="badge badge-danger">KILL SWITCH ON</span>
          <span style={{ fontSize: "0.8rem", color: "var(--red-300)", flex: 1 }}>
            All AI-initiated changes are paused for the whole org. Approved actions, rules and undo are blocked until it is switched off.
          </span>
          <button
            className="btn-secondary"
            style={{ fontSize: "0.74rem", padding: "0.4rem 0.95rem" }}
            onClick={async () => {
              const ok = await confirmDialog("Switch the kill switch off? AI actions will resume.", { confirmLabel: "Switch off" });
              if (ok) {
                setKillSwitch(false);
                toast("Kill switch off — AI actions resumed", "info");
              }
            }}
          >
            Switch off
          </button>
        </div>
      ) : null}

      {/* daily AI summary */}
      <div className="card" style={{ padding: "1.15rem 1.25rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
          <span style={{ fontSize: "1.05rem" }}>✨</span>
          <div style={{ fontSize: "0.88rem", fontWeight: 800, color: "var(--text-primary)" }}>Daily AI summary</div>
          <div style={{ flex: 1 }} />
          <span style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>{new Date().toLocaleDateString()}</span>
        </div>
        <p style={{ fontSize: "0.82rem", color: "var(--text-secondary)", lineHeight: 1.7, margin: "0.65rem 0 0" }}>{summary}</p>
      </div>

      {groups.map((g) => {
        const items = pending.filter((r) => r.riskTier === g);
        if (!items.length) return null;
        return (
          <div key={g} style={{ marginTop: "1.15rem" }}>
            <div style={{ fontSize: "0.74rem", fontWeight: 700, color: "var(--text-label)", marginBottom: "0.65rem" }}>
              {RISK_TIER_META[g].label} — {RISK_TIER_META[g].policy}
            </div>
            <div style={{ display: "grid", gap: "0.85rem" }}>
              {items.map((rec) => (
                <RecCard key={rec.id} rec={rec} />
              ))}
            </div>
          </div>
        );
      })}

      {!pending.length ? (
        <div className="card" style={{ padding: "2.5rem 1.5rem", textAlign: "center", marginTop: "1rem" }}>
          <div style={{ fontSize: "2rem", marginBottom: "0.5rem" }}>✅</div>
          <div style={{ fontWeight: 800, color: "var(--text-primary)", marginBottom: "0.35rem" }}>Inbox zero</div>
          <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", maxWidth: 380, margin: "0 auto" }}>
            No recommendations waiting for approval. The Campaign Analyst re-reads your insights and CRM outcomes after every sync.
          </div>
        </div>
      ) : null}

      {decided.length ? (
        <div style={{ marginTop: "1.35rem" }}>
          <div style={{ fontSize: "0.74rem", fontWeight: 700, color: "var(--text-label)", marginBottom: "0.65rem" }}>DECIDED</div>
          <div style={{ display: "grid", gap: "0.65rem", opacity: 0.75 }}>
            {decided.map((rec) => (
              <RecCard key={rec.id} rec={rec} />
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
