// AI Ads Portal — Guardrails tab (plan §6.2 rules, §8.2 spend guardrails & audit, §7.2
// conversion mapping): caps and max-change enforcement, automation rules, kill switch,
// stage → conversion-event mapping and the hash-chained action log with undo.

"use client";

import { useState } from "react";
import { RISK_TIER_META } from "./catalog";
import { verifyChain } from "./audit";
import {
  GuardrailError,
  orgGuardrail,
  patchRule,
  setCampaignBudget,
  setKillSwitch,
  undoAction,
  upsertGuardrail,
  useAdsState,
} from "./store";
import type { ActionLogEntry, RuleMode } from "./types";
import { confirmDialog, toast } from "@/components/pipeline/ui";

function UndoButton({ entry }: { entry: ActionLogEntry }) {
  const reversible = !!entry.inverse && !entry.undone && entry.actionType !== "action.undo";
  return (
    <button
      className="btn-ghost"
      style={{ fontSize: "0.66rem", padding: "0.2rem 0.55rem", color: reversible ? "var(--accent-light)" : "var(--text-muted)" }}
      disabled={!reversible}
      id={`ads-undo-${entry.id}`}
      onClick={async () => {
        const ok = await confirmDialog(`Undo ${entry.actionType} on ${entry.entityRef}?`, { confirmLabel: "Undo" });
        if (!ok) return;
        const res = undoAction(entry.id);
        toast(res.ok ? "Change undone and logged" : res.error ?? "Undo failed", res.ok ? "success" : "error");
      }}
    >
      {entry.undone ? "Undone" : reversible ? "Undo" : "Not reversible"}
    </button>
  );
}

export function GuardrailsView() {
  const state = useAdsState();
  const guard = orgGuardrail(state);
  const [dailyCap, setDailyCap] = useState(guard.dailyCap);
  const [monthlyCap, setMonthlyCap] = useState(guard.monthlyCap);
  const [maxPct, setMaxPct] = useState(guard.maxBudgetChangePct);
  const [mapping, setMapping] = useState(state.conversionMapping);

  return (
    <div>
      {/* kill switch */}
      <div
        className="card"
        style={{
          padding: "1.15rem 1.25rem",
          borderColor: state.killSwitch ? "color-mix(in srgb, var(--red-500) 40%, transparent)" : undefined,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.85rem", flexWrap: "wrap" }}>
          <div>
            <div style={{ fontSize: "0.92rem", fontWeight: 800, color: "var(--text-primary)" }}>Kill switch</div>
            <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: "0.15rem" }}>
              One click pauses every AI-initiated change — and rules — for the whole org, effective within seconds.
            </div>
          </div>
          <div style={{ flex: 1 }} />
          <button
            className={state.killSwitch ? "btn-secondary" : "btn-danger"}
            id="ads-kill-switch"
            onClick={async () => {
              const ok = await confirmDialog(
                state.killSwitch ? "Switch the kill switch off? AI actions will resume." : "Switch the kill switch ON? All AI actions stop immediately.",
                { danger: !state.killSwitch, confirmLabel: state.killSwitch ? "Switch off" : "Switch ON" },
              );
              if (ok) {
                setKillSwitch(!state.killSwitch);
                toast(state.killSwitch ? "Kill switch off" : "Kill switch ON — all AI actions stopped", state.killSwitch ? "info" : "error");
              }
            }}
          >
            {state.killSwitch ? "Switch off" : "Switch ON"}
          </button>
        </div>
      </div>

      {/* spend guardrails */}
      <div className="card" style={{ padding: "1.15rem 1.25rem", marginTop: "1rem" }}>
        <div style={{ fontSize: "0.92rem", fontWeight: 800, color: "var(--text-primary)" }}>Spend guardrails</div>
        <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", margin: "0.15rem 0 0.95rem" }}>
          Enforced on every path — UI, API, rules and AI. No unbounded budget increases (plan §8.2).
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "0.85rem" }}>
          <label style={{ fontSize: "0.74rem", color: "var(--text-secondary)" }}>
            Daily cap (₹)
            <input className="input" type="number" value={dailyCap} onChange={(e) => setDailyCap(Number(e.target.value))} style={{ marginTop: "0.35rem" }} />
          </label>
          <label style={{ fontSize: "0.74rem", color: "var(--text-secondary)" }}>
            Monthly cap (₹)
            <input className="input" type="number" value={monthlyCap} onChange={(e) => setMonthlyCap(Number(e.target.value))} style={{ marginTop: "0.35rem" }} />
          </label>
          <label style={{ fontSize: "0.74rem", color: "var(--text-secondary)" }}>
            Max budget change (%)
            <input className="input" type="number" value={maxPct} onChange={(e) => setMaxPct(Number(e.target.value))} style={{ marginTop: "0.35rem" }} />
          </label>
        </div>
        <div style={{ display: "flex", gap: "0.65rem", marginTop: "1rem", alignItems: "center", flexWrap: "wrap" }}>
          <button
            className="btn-primary"
            id="ads-guardrail-save"
            onClick={() => {
              upsertGuardrail({ ...guard, dailyCap, monthlyCap, maxBudgetChangePct: maxPct });
              toast("Guardrails updated and logged", "success");
            }}
          >
            Save guardrails
          </button>
          <button
            className="btn-secondary"
            style={{ fontSize: "0.74rem", padding: "0.42rem 0.95rem" }}
            id="ads-guardrail-test"
            onClick={() => {
              const target = state.campaigns.find((c) => c.dailyBudget > 0);
              if (!target) return;
              try {
                setCampaignBudget(target.id, Math.round(target.dailyBudget * (1 + (maxPct + 5) / 100)));
              } catch (e) {
                toast(e instanceof GuardrailError ? e.message : "Unexpected error", "info");
              }
            }}
          >
            Test enforcement
          </button>
          <span style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>
            A change above {maxPct}% is blocked with an explanation — try “Test enforcement”.
          </span>
        </div>
      </div>

      {/* rules */}
      <div className="card" style={{ padding: "1.15rem 1.25rem", marginTop: "1rem" }}>
        <div style={{ fontSize: "0.92rem", fontWeight: 800, color: "var(--text-primary)", marginBottom: "0.85rem" }}>Automation rules</div>
        <div style={{ display: "grid", gap: "0.65rem" }}>
          {state.rules.map((r) => (
            <div
              key={r.id}
              style={{
                display: "flex", gap: "0.85rem", alignItems: "center", padding: "0.8rem 0.95rem",
                background: "var(--bg-elevated)", borderRadius: 12, border: "1px solid var(--border)", flexWrap: "wrap",
              }}
            >
              <div style={{ flex: "1 1 260px" }}>
                <div style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--text-primary)" }}>{r.name}</div>
                <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", marginTop: "0.2rem" }}>
                  If {r.condition.metric} {r.condition.op === "gt" ? ">" : "<"} {r.condition.metric === "spend" ? `${r.condition.value}%` : `₹${r.condition.value}`} over {r.condition.windowDays}d
                  {r.condition.minClicks ? ` with ≥ ${r.condition.minClicks} clicks` : ""} → {r.condition.metric === "spend" ? "" : ""}{r.action.kind.replace(/_/g, " ")} · {RISK_TIER_META[r.riskTier].label}
                </div>
              </div>
              <select
                className="input"
                style={{ width: 130, fontSize: "0.72rem", padding: "0.32rem 0.55rem" }}
                value={r.mode}
                onChange={(e) => patchRule(r.id, { mode: e.target.value as RuleMode })}
                id={`ads-rule-mode-${r.id}`}
              >
                <option value="notify">Notify only</option>
                <option value="ask">Ask to apply</option>
                <option value="auto">Auto-apply (low risk)</option>
              </select>
              <button
                className={`toggle-track ${r.enabled ? "on" : ""}`}
                style={{ border: "none", cursor: "pointer", padding: 0 }}
                aria-label={`Toggle rule ${r.name}`}
                id={`ads-rule-toggle-${r.id}`}
                onClick={() => patchRule(r.id, { enabled: !r.enabled })}
              >
                <span className="toggle-knob" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* conversion mapping */}
      <div className="card" style={{ padding: "1.15rem 1.25rem", marginTop: "1rem" }}>
        <div style={{ fontSize: "0.92rem", fontWeight: 800, color: "var(--text-primary)" }}>CRM → conversion events</div>
        <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", margin: "0.15rem 0 0.85rem" }}>
          Stage → event mapping for Meta Conversions API and Google offline conversion import (plan §7.2). Only sent with user consent; PII is hashed.
        </div>
        <div style={{ display: "grid", gap: "0.55rem", maxWidth: 460 }}>
          {Object.entries(mapping).map(([stage, event]) => (
            <div key={stage} style={{ display: "flex", gap: "0.65rem", alignItems: "center" }}>
              <span className="badge badge-neutral" style={{ width: 100, justifyContent: "center" }}>{stage}</span>
              <span style={{ color: "var(--text-muted)" }}>→</span>
              <select
                className="input"
                value={event}
                onChange={(e) => setMapping((m) => ({ ...m, [stage]: e.target.value }))}
                style={{ flex: 1, fontSize: "0.74rem" }}
              >
                {["Lead", "QualifiedLead", "Purchase", "Contact", "Schedule"].map((ev) => (
                  <option key={ev} value={ev}>{ev}</option>
                ))}
              </select>
            </div>
          ))}
        </div>
      </div>

      {/* action log */}
      <div className="card" style={{ padding: "1.15rem 1.25rem", marginTop: "1rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
          <div style={{ fontSize: "0.92rem", fontWeight: 800, color: "var(--text-primary)" }}>Action log</div>
          <span className="badge badge-neutral" style={{ fontSize: "0.62rem" }}>append-only · hash-chained</span>
          <div style={{ flex: 1 }} />
          <button
            className="btn-secondary"
            style={{ fontSize: "0.72rem", padding: "0.38rem 0.9rem" }}
            id="ads-verify-chain"
            onClick={() => {
              const verdict = verifyChain(state.actionLog);
              toast(
                verdict.ok
                  ? `Audit chain intact — ${verdict.checked} entries verified`
                  : `Audit chain BROKEN at ${verdict.brokenAt}`,
                verdict.ok ? "success" : "error",
              );
            }}
          >
            Verify audit chain
          </button>
        </div>
        <div style={{ overflowX: "auto", marginTop: "0.85rem" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.72rem" }}>
            <thead>
              <tr>
                {["When", "Actor", "Action", "Entity", "Before → after", "Risk", "Hash", ""].map((h) => (
                  <th
                    key={h}
                    style={{
                      textAlign: "left", padding: "0.5rem 0.6rem", fontSize: "0.62rem", fontWeight: 700,
                      color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.06em",
                      borderBottom: "1px solid var(--border)", whiteSpace: "nowrap",
                    }}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...state.actionLog].reverse().slice(0, 25).map((e) => (
                <tr key={e.id}>
                  <td style={{ padding: "0.5rem 0.6rem", color: "var(--text-secondary)", whiteSpace: "nowrap" }}>
                    {new Date(e.createdAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                  </td>
                  <td style={{ padding: "0.5rem 0.6rem", color: e.actorType === "ai_agent" ? "var(--accent-light)" : "var(--text-secondary)", whiteSpace: "nowrap" }}>
                    {e.actorType === "ai_agent" ? "🤖 AI" : e.actorType === "system" ? "⚙ system" : "👤 user"}
                  </td>
                  <td style={{ padding: "0.5rem 0.6rem", color: "var(--text-primary)", fontWeight: 600 }}>{e.actionType}</td>
                  <td style={{ padding: "0.5rem 0.6rem", color: "var(--text-secondary)" }}>{e.entityRef}</td>
                  <td style={{ padding: "0.5rem 0.6rem", color: "var(--text-muted)", maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis" }}>
                    {e.before ? JSON.stringify(e.before) : "—"} → {e.after ? JSON.stringify(e.after) : "—"}
                  </td>
                  <td style={{ padding: "0.5rem 0.6rem" }}>
                    <span className={`badge ${e.riskTier === "R3" ? "badge-danger" : e.riskTier === "R2" ? "badge-warning" : "badge-neutral"}`} style={{ fontSize: "0.56rem" }}>
                      {e.riskTier}
                    </span>
                  </td>
                  <td style={{ padding: "0.5rem 0.6rem", color: "var(--text-muted)", fontFamily: "monospace", fontSize: "0.62rem" }}>
                    {e.hash.slice(0, 10)}…
                  </td>
                  <td style={{ padding: "0.5rem 0.6rem" }}>
                    <UndoButton entry={e} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
