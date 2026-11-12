"use client";

// Rules & limits (§4.4 step 6 · R10/R12/R14), Stage mapping (R11),
// Autonomy & approvals (§4.4 · L0/L1/L2).

import { useState } from "react";
import type { AgentConfig, AgentGoal, AutonomyLevel, StageMapKey } from "./types";
import { ensureTerminalLanes, defaultStageMap, UNIT_COSTS } from "./agent";
import { toast, Field, confirmDialog, fmtMoney } from "./ui";
import { DEFAULT_BANNED_CLAIMS, addLane, can, pushAlert, useCrm } from "./store";
import { deniedReason, roleOf } from "./permissions";

export const GOALS: { key: AgentGoal; label: string; hint: string }[] = [
  { key: "book_meeting", label: "Book meetings", hint: "Qualify + move hot leads to a meeting stage" },
  { key: "sell", label: "Sell directly", hint: "Drive toward Won with payment links / offers" },
  { key: "verify_only", label: "Verify only", hint: "Just verify numbers; humans take over conversation" },
];

export const AUTONOMY: { key: AutonomyLevel; label: string; hint: string }[] = [
  { key: 0, label: "L0 — Suggest only", hint: "Every outbound message waits for your approval. Nothing is sent without you." },
  { key: 1, label: "L1 — Draft & approve", hint: "First 25 approvals build trust, then the agent graduates to sending on its own for safe actions." },
  { key: 2, label: "L2 — Supervised freedom", hint: "Agent sends within hard rules (consent, quiet hours, caps, budget). Safety rules still apply." },
];

export const STAGE_MAP_LABELS: Record<StageMapKey, string> = {
  verified_interested: "Verified + interested",
  verified_not_now: "Verified, not now",
  no_answer: "No answer",
  callback_requested: "Callback requested",
  invalid: "Invalid number",
  declined: "Declined",
  do_not_contact: "Do not contact",
  needs_human: "Needs a human",
  reply_interested: "Inbound reply: interested",
  call_later: "Wants a callback",
  not_interested: "Inbound reply: not interested",
  hot: "Hot / high intent",
  won: "Deal won",
  lost: "Lost",
};

type Patch = (p: Partial<AgentConfig>) => void;

// ─── Rules & limits ──────────────────────────────────────────────────────────

export function RulesTab({ config, patch }: { config: AgentConfig; patch: Patch }) {
  const db = useCrm();
  const role = roleOf(db);
  const canOverride = can("agent.override_guardrail");
  const [nowMs] = useState(() => Date.now());
  const offers = config.allowedOffers.map((o) => ({
    ...o,
    expired: !!o.validUntil && new Date(`${o.validUntil}T23:59:59`).getTime() < nowMs,
  }));
  return (
    <div>
      <div style={{ fontWeight: 800, color: "var(--text-primary)", marginBottom: "0.3rem" }}>Rules & limits</div>
      <div style={{ fontSize: "0.76rem", color: "var(--text-muted)", marginBottom: "0.9rem" }}>
        Hard guardrails the Policy Gate enforces on every outbound action — regardless of autonomy level.
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem" }}>
        <Field label="Quiet hours start" htmlFor="rules-quiet-start">
          <input id="rules-quiet-start" className="input" type="time" value={config.quietHours.start} onChange={(e) => patch({ quietHours: { ...config.quietHours, start: e.target.value } })} />
        </Field>
        <Field label="Quiet hours end" htmlFor="rules-quiet-end">
          <input id="rules-quiet-end" className="input" type="time" value={config.quietHours.end} onChange={(e) => patch({ quietHours: { ...config.quietHours, end: e.target.value } })} />
        </Field>
        <label style={{ gridColumn: "span 2", display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.76rem", color: "var(--text-secondary)", cursor: "pointer" }}>
          <input type="checkbox" checked={config.quietHours.enabled} onChange={(e) => patch({ quietHours: { ...config.quietHours, enabled: e.target.checked } })} />
          Enforce quiet hours (agent honestly reschedules outside the window)
        </label>
        <Field label="Max touches / lead" htmlFor="rules-max-touches">
          <input id="rules-max-touches" className="input" type="number" min={1} max={20} value={config.maxTouches} onChange={(e) => patch({ maxTouches: Math.max(1, Number(e.target.value) || 1) })} />
        </Field>
        <Field label="Daily lead cap (CFG-12)" htmlFor="rules-lead-cap" hint="New leads the pilot picks up per day.">
          <input id="rules-lead-cap" className="input" type="number" min={0} value={config.dailyLeadCap} onChange={(e) => patch({ dailyLeadCap: Math.max(0, Number(e.target.value) || 0) })} />
        </Field>
        <Field label="Daily SMS cap" htmlFor="rules-cap-sms">
          <input id="rules-cap-sms" className="input" type="number" min={0} value={config.dailyCaps.sms} onChange={(e) => patch({ dailyCaps: { ...config.dailyCaps, sms: Math.max(0, Number(e.target.value) || 0) } })} />
        </Field>
        <Field label="Daily call cap" htmlFor="rules-cap-call">
          <input id="rules-cap-call" className="input" type="number" min={0} value={config.dailyCaps.call} onChange={(e) => patch({ dailyCaps: { ...config.dailyCaps, call: Math.max(0, Number(e.target.value) || 0) } })} />
        </Field>
        <Field label="Daily email cap" htmlFor="rules-cap-email">
          <input id="rules-cap-email" className="input" type="number" min={0} value={config.dailyCaps.email} onChange={(e) => patch({ dailyCaps: { ...config.dailyCaps, email: Math.max(0, Number(e.target.value) || 0) } })} />
        </Field>
        <Field label="Monthly budget (₹)" htmlFor="rules-budget" hint="Agent pauses itself when spend reaches this.">
          <input id="rules-budget" className="input" type="number" min={0} value={config.monthlyBudget} onChange={(e) => patch({ monthlyBudget: Math.max(0, Number(e.target.value) || 0) })} />
        </Field>
        <Field label="Max discount %" htmlFor="rules-max-discount" hint="Gate blocks deeper discounts than this.">
          <input id="rules-max-discount" className="input" type="number" min={0} max={90} value={config.maxDiscountPct} onChange={(e) => patch({ maxDiscountPct: Math.max(0, Number(e.target.value) || 0) })} />
        </Field>
        <Field label="Price floor (₹)" htmlFor="rules-floor">
          <input id="rules-floor" className="input" type="number" min={0} value={config.priceFloor} onChange={(e) => patch({ priceFloor: Math.max(0, Number(e.target.value) || 0) })} />
        </Field>
        <Field label="Handoff above (₹)" htmlFor="rules-handoff" hint="Deals over this go to a human.">
          <input id="rules-handoff" className="input" type="number" min={0} value={config.handoffAboveAmount} onChange={(e) => patch({ handoffAboveAmount: Math.max(0, Number(e.target.value) || 0) })} />
        </Field>
        <Field label="Handoff recipient (R14)" htmlFor="rules-handoff-to" hint="Who receives high-value deals & human requests.">
          <input id="rules-handoff-to" className="input" value={config.handoffTo} placeholder="e.g. Tanmoy (Inbox)" onChange={(e) => patch({ handoffTo: e.target.value })} />
        </Field>
      </div>

      {/* offers allow-list (CFG-7 — structured: name · price · currency · validity) */}
      <div style={{ marginTop: "1.1rem" }}>
        <div style={{ fontSize: "0.66rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase", marginBottom: "0.4rem" }}>
          Allowed offers (R12 — required for “Sell directly”)
        </div>
        {config.allowedOffers.length === 0 ? (
          <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", border: "1px dashed var(--border)", borderRadius: "var(--radius-md)", padding: "0.55rem", marginBottom: "0.5rem" }}>
            No offers yet — the agent may not quote a price until at least one is defined.
          </div>
        ) : null}
        {offers.map((o, i) => {
          const expired = o.expired;
          return (
            <div key={i} id={`offer-${i}`} style={{ border: `1px solid ${expired ? "color-mix(in srgb, var(--rose-500) 40%, transparent)" : "var(--border)"}`, background: expired ? "color-mix(in srgb, var(--rose-500) 6%, transparent)" : "var(--bg-elevated)", borderRadius: "var(--radius-md)", padding: "0.5rem 0.55rem", marginBottom: "0.45rem" }}>
              <div style={{ display: "flex", gap: "0.4rem", marginBottom: "0.4rem", flexWrap: "wrap" }}>
                <input
                  className="input"
                  value={o.name}
                  placeholder="Offer name"
                  aria-label={`Offer ${i + 1} name`}
                  onChange={(e) => patch({ allowedOffers: config.allowedOffers.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })}
                  style={{ flex: 1, minWidth: 120, fontSize: "0.74rem" }}
                />
                <input
                  className="input"
                  type="number"
                  min={0}
                  value={o.price}
                  aria-label={`Offer ${i + 1} price`}
                  onChange={(e) => patch({ allowedOffers: config.allowedOffers.map((x, j) => (j === i ? { ...x, price: Math.max(0, Number(e.target.value) || 0) } : x)) })}
                  style={{ width: 96, fontSize: "0.74rem" }}
                />
                <select
                  className="input"
                  value={o.currency}
                  aria-label={`Offer ${i + 1} currency`}
                  onChange={(e) => patch({ allowedOffers: config.allowedOffers.map((x, j) => (j === i ? { ...x, currency: e.target.value } : x)) })}
                  style={{ width: 78, fontSize: "0.74rem" }}
                >
                  {["INR", "USD", "GBP", "AED", "EUR"].map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn-ghost"
                  aria-label="Remove offer"
                  style={{ color: "var(--rose-500)", padding: "0.2rem 0.5rem" }}
                  onClick={() => patch({ allowedOffers: config.allowedOffers.filter((_, j) => j !== i) })}
                >
                  ✕
                </button>
              </div>
              <div style={{ display: "flex", gap: "0.4rem", alignItems: "center", flexWrap: "wrap" }}>
                <span style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>Valid until</span>
                <input
                  className="input"
                  type="date"
                  value={o.validUntil}
                  aria-label={`Offer ${i + 1} validity`}
                  onChange={(e) => patch({ allowedOffers: config.allowedOffers.map((x, j) => (j === i ? { ...x, validUntil: e.target.value } : x)) })}
                  style={{ width: 150, fontSize: "0.72rem", padding: "0.25rem 0.4rem" }}
                />
                <span style={{ fontSize: "0.64rem", color: expired ? "var(--rose-500)" : "var(--text-muted)" }}>
                  {expired ? "Expired — the gate blocks this quote" : "Leave empty for no expiry"}
                </span>
              </div>
            </div>
          );
        })}
        <button
          type="button"
          className="btn-secondary"
          id="rules-offer-add"
          style={{ fontSize: "0.72rem" }}
          onClick={() => patch({ allowedOffers: [...config.allowedOffers, { name: "", price: 0, currency: "INR", validUntil: "" }] })}
        >
          + Add offer
        </button>
      </div>

      {/* CFG-10 — budget & caps cost estimator */}
      <div style={{ marginTop: "1.1rem", border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.7rem 0.75rem", background: "var(--bg-elevated)" }}>
        <div style={{ fontSize: "0.66rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase", marginBottom: "0.45rem" }}>
          Cost estimate (CFG-10)
        </div>
        {(() => {
          const perMonth =
            config.dailyCaps.sms * UNIT_COSTS.sms_segment * 30 +
            config.dailyCaps.call * UNIT_COSTS.call_minute * 30 +
            config.dailyCaps.email * UNIT_COSTS.email * 30;
          const budget = config.monthlyBudget;
          const over = budget > 0 && perMonth > budget;
          const pct = budget > 0 ? Math.min(100, Math.round((perMonth / budget) * 100)) : 0;
          const days = perMonth > 0 && budget > 0 ? Math.max(1, Math.round((budget / perMonth) * 30)) : null;
          return (
            <>
              <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", fontSize: "0.72rem", color: "var(--text-secondary)", marginBottom: "0.5rem" }}>
                <span>SMS {config.dailyCaps.sms}/d → {fmtMoney(config.dailyCaps.sms * UNIT_COSTS.sms_segment * 30)}</span>
                <span>Calls {config.dailyCaps.call}/d → {fmtMoney(config.dailyCaps.call * UNIT_COSTS.call_minute * 30)}</span>
                <span>Email {config.dailyCaps.email}/d → {fmtMoney(config.dailyCaps.email * UNIT_COSTS.email * 30)}</span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap", fontSize: "0.74rem" }}>
                <strong style={{ color: over ? "var(--rose-500)" : "var(--text-primary)" }}>
                  {fmtMoney(perMonth)} / month at full caps
                </strong>
                <span style={{ color: "var(--text-muted)" }}>vs budget {fmtMoney(budget)}</span>
                <span className={`badge ${over ? "badge-danger" : "badge-success"}`} style={{ fontSize: "0.56rem" }}>
                  {pct}% of budget
                </span>
                {days ? <span style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>· caps last ~{days} days</span> : null}
              </div>
              <div style={{ height: 6, borderRadius: 3, background: "var(--border)", marginTop: "0.45rem", overflow: "hidden" }}>
                <div style={{ height: "100%", width: `${pct}%`, background: over ? "var(--rose-500)" : "var(--emerald-500)" }} />
              </div>
              {over ? (
                <div style={{ fontSize: "0.66rem", color: "var(--rose-500)", marginTop: "0.35rem" }}>
                  Full caps cost more than the monthly budget — the agent pauses itself when spend reaches {fmtMoney(budget)}.
                </div>
              ) : null}
            </>
          );
        })()}
      </div>

      {/* banned claims (CFG-8 — seeded defaults are locked behind an override) */}
      <div style={{ marginTop: "1.1rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", marginBottom: "0.4rem" }}>
          <span style={{ fontSize: "0.66rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase" }}>
            Banned claims (CFG-5/CFG-8)
          </span>
          <div style={{ flex: 1 }} />
          <span style={{ fontSize: "0.62rem", color: "var(--text-muted)" }}>🔒 seeded claims need an admin override to remove</span>
        </div>
        <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap", marginBottom: "0.55rem" }}>
          {config.bannedClaims
            .filter((p) => DEFAULT_BANNED_CLAIMS.includes(p))
            .map((p) => (
              <span
                key={p}
                id={`banned-seeded-${p.replace(/\s+/g, "-")}`}
                className="badge badge-neutral"
                style={{ fontSize: "0.62rem", gap: "0.3rem", opacity: canOverride ? 1 : 0.75 }}
                title={canOverride ? "Remove requires an override (audited)" : deniedReason("agent.override_guardrail", role)}
              >
                {p}
                <button
                  type="button"
                  aria-label={`Remove seeded claim ${p}`}
                  disabled={!canOverride}
                  style={{ background: "none", border: "none", color: canOverride ? "var(--rose-500)" : "var(--text-muted)", cursor: canOverride ? "pointer" : "not-allowed", padding: 0, fontSize: "0.7rem", lineHeight: 1, opacity: canOverride ? 1 : 0.5 }}
                  onClick={async () => {
                    const ok = await confirmDialog(
                      `“${p}” is a seeded default the Policy Gate blocks everywhere. Removing it weakens the guardrail for every lead — record the override?`,
                      { title: "Override guardrail", confirmLabel: "Override & remove", danger: true },
                    );
                    if (!ok) return;
                    patch({ bannedClaims: config.bannedClaims.filter((x) => x !== p) });
                    pushAlert({
                      kind: "guardrail_override",
                      severity: "warning",
                      title: "Guardrail override",
                      detail: `${role} removed the seeded banned claim “${p}”.`,
                      pipelineId: config.pipelineId,
                    });
                    toast(`Removed “${p}” — logged as a guardrail override`, "warn");
                  }}
                >
                  ✕
                </button>
              </span>
            ))}
        </div>
        <textarea
          id="rules-banned-claims"
          className="input"
          rows={4}
          value={config.bannedClaims.filter((p) => !DEFAULT_BANNED_CLAIMS.includes(p)).join("\n")}
          onChange={(e) =>
            patch({ bannedClaims: [...DEFAULT_BANNED_CLAIMS.filter((p) => config.bannedClaims.includes(p)), ...e.target.value.split("\n")] })
          }
          placeholder={"your extra claim\none per line"}
          style={{ fontSize: "0.74rem", width: "100%", fontFamily: "var(--font-mono)" }}
        />
        <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", marginTop: "0.25rem" }}>
          Any outbound body containing these phrases is blocked outright.
        </div>
      </div>

      <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.76rem", color: "var(--text-secondary)", marginTop: "0.9rem", cursor: "pointer" }}>
        <input type="checkbox" checked={!config.newLeadsOnly} onChange={(e) => patch({ newLeadsOnly: !e.target.checked })} />
        Run on existing (pre-launch) leads too — leave off for the CFG-12 new-leads-only pilot
      </label>
    </div>
  );
}

// ─── Stage mapping (R11) ─────────────────────────────────────────────────────

export function StagesTab({ config, patch, pipelineId }: { config: AgentConfig; patch: Patch; pipelineId: string }) {
  const db = useCrm();
  const lanes = db.lanes.filter((l) => l.pipelineId === pipelineId).sort((a, b) => a.sortOrder - b.sortOrder);
  const laneIds = new Set(lanes.map((l) => l.id));
  const dangling = Object.entries(config.stageMap).filter(([, v]) => v && !laneIds.has(v));
  const hasWon = lanes.some((l) => l.stageKind === "won");
  const hasLost = lanes.some((l) => l.stageKind === "lost");

  return (
    <div>
      <div style={{ fontWeight: 800, color: "var(--text-primary)", marginBottom: "0.3rem" }}>Stage mapping</div>
      <div style={{ fontSize: "0.76rem", color: "var(--text-muted)", marginBottom: "0.7rem" }}>
        Where each outcome lands on the board (R11). Validated at publish time.
      </div>

      {!hasWon || !hasLost ? (
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", border: "1px solid color-mix(in srgb, var(--rose-500) 35%, transparent)", background: "color-mix(in srgb, var(--rose-500) 6%, transparent)", borderRadius: "var(--radius-md)", padding: "0.55rem 0.7rem", marginBottom: "0.7rem", flexWrap: "wrap" }}>
          <span style={{ fontSize: "0.74rem", color: "var(--text-primary)", fontWeight: 700 }}>R1: Won / Lost terminal stages missing</span>
          <div style={{ flex: 1 }} />
          <button
            type="button"
            className="btn-primary"
            id="stages-create-terminal"
            style={{ fontSize: "0.72rem", padding: "0.35rem 0.7rem" }}
            onClick={() => {
              const res = ensureTerminalLanes(pipelineId);
              toast(res.addedWon || res.addedLost ? "Terminal stages created" : "Terminal stages already exist", "success");
            }}
          >
            Create Won & Lost
          </button>
        </div>
      ) : null}
      {dangling.length > 0 ? (
        <div style={{ fontSize: "0.72rem", color: "var(--rose-500)", marginBottom: "0.6rem" }}>
          R11 broken: {dangling.map(([k]) => STAGE_MAP_LABELS[k as StageMapKey] ?? k).join(", ")} points at a deleted stage.
        </div>
      ) : null}

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.4rem" }}>
        {(Object.keys(STAGE_MAP_LABELS) as StageMapKey[]).map((k) => (
          <div key={k} style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
            <span style={{ fontSize: "0.7rem", color: "var(--text-secondary)", flex: 1 }}>{STAGE_MAP_LABELS[k]}</span>
            <select
              className="input"
              aria-label={`Stage for ${STAGE_MAP_LABELS[k]}`}
              value={config.stageMap[k] ?? ""}
              onChange={(e) => patch({ stageMap: { ...config.stageMap, [k]: e.target.value || undefined } })}
              style={{ fontSize: "0.7rem", width: 130, padding: "0.3rem 0.4rem" }}
            >
              <option value="">— none —</option>
              {lanes.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
            {!config.stageMap[k] ? (
              <button
                type="button"
                className="btn-ghost"
                id={`stages-create-${k}`}
                aria-label={`Create stage for ${STAGE_MAP_LABELS[k]}`}
                title="One-click: create a stage on the board and map this outcome to it (CFG-9)"
                style={{ fontSize: "0.64rem", padding: "0.2rem 0.4rem", color: "var(--accent-light)", whiteSpace: "nowrap" }}
                onClick={() => {
                  const lane = addLane(pipelineId, STAGE_MAP_LABELS[k]);
                  patch({ stageMap: { ...config.stageMap, [k]: lane.id } });
                  toast(`Stage “${lane.name}” created and mapped`, "success");
                }}
              >
                + Create
              </button>
            ) : null}
          </div>
        ))}
      </div>
      <button
        type="button"
        className="btn-secondary"
        id="stages-automap"
        style={{ fontSize: "0.72rem", marginTop: "0.8rem" }}
        onClick={() => {
          patch({ stageMap: defaultStageMap(pipelineId) });
          toast("Stage map rebuilt from board stages", "success");
        }}
      >
        ↻ Auto-map from board stages
      </button>
    </div>
  );
}

// ─── Autonomy & approvals ────────────────────────────────────────────────────

export function AutonomyTab({ config, patch }: { config: AgentConfig; patch: Patch }) {
  const db = useCrm();
  const canPublish = can("agent.publish");
  const publishDenied = canPublish ? null : deniedReason("agent.publish", roleOf(db));
  return (
    <div>
      <div style={{ fontWeight: 800, color: "var(--text-primary)", marginBottom: "0.3rem" }}>Autonomy</div>
      <div style={{ fontSize: "0.76rem", color: "var(--text-muted)", marginBottom: "0.8rem" }}>
        How much the agent may do without you. Consent, quiet hours, caps and budget apply at every level.
      </div>
      {AUTONOMY.map((a) => (
        <label
          key={a.key}
          style={{
            display: "flex",
            gap: "0.6rem",
            alignItems: "flex-start",
            border: `1px solid ${config.autonomyLevel === a.key ? "var(--accent)" : "var(--border)"}`,
            background: config.autonomyLevel === a.key ? "var(--accent-glow)" : "var(--bg-elevated)",
            borderRadius: "var(--radius-md)",
            padding: "0.6rem 0.7rem",
            marginBottom: "0.45rem",
            cursor: "pointer",
          }}
        >
          <input type="radio" name="autonomy" checked={config.autonomyLevel === a.key} onChange={() => patch({ autonomyLevel: a.key })} style={{ marginTop: 3 }} />
          <span>
            <span style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--text-primary)" }}>{a.label}</span>
            <br />
            <span style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>{a.hint}</span>
          </span>
        </label>
      ))}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem", marginTop: "0.7rem" }}>
        <Field label="Approvals required until" htmlFor="autonomy-approvals" hint="Under L1, this many approved sends build trust.">
          <input
            id="autonomy-approvals"
            className="input"
            type="number"
            min={0}
            max={500}
            value={config.approvalsRequiredUntil}
            onChange={(e) => patch({ approvalsRequiredUntil: Math.max(0, Number(e.target.value) || 0) })}
          />
        </Field>
        <Field label="Approvals used" htmlFor="autonomy-approvals-used" hint="Lifetime count (read-only).">
          <input id="autonomy-approvals-used" className="input" value={config.approvalsUsed} readOnly style={{ opacity: 0.7 }} />
        </Field>
      </div>
      <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginTop: "0.6rem" }}>
        Pending actions appear in the Approvals inbox below — approve, edit or reject each one.
      </div>

      {/* §13 — optional two-person approval for publishes */}
      <div style={{ marginTop: "0.7rem", border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.55rem 0.65rem", background: "var(--bg-elevated)" }}>
        <label style={{ display: "flex", gap: "0.5rem", alignItems: "flex-start", cursor: canPublish ? "pointer" : "not-allowed" }}>
          <input
            id="autonomy-two-person"
            type="checkbox"
            checked={config.twoPersonApproval}
            disabled={!canPublish}
            title={publishDenied ?? "Every publish then needs a second person with the Publish & launch permission"}
            onChange={(e) => patch({ twoPersonApproval: e.target.checked })}
            style={{ marginTop: 2 }}
          />
          <span>
            <span style={{ fontSize: "0.76rem", fontWeight: 700, color: "var(--text-primary)" }}>Two-person approval (§13)</span>
            <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", marginTop: "0.1rem" }}>
              Publishing guardrail, autonomy or channel changes then requires a second qualified approver to confirm, and both names land in the audit log.
              {publishDenied ? ` — ${publishDenied}` : ""}
            </div>
          </span>
        </label>
      </div>
    </div>
  );
}
