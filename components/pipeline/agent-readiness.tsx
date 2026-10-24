"use client";

// Overview tab (§4.4): lifecycle badge, today's numbers, publish (CFG-2/16),
// launch dialog (CFG-12/13), pause/resume/kill, and the R1–R16 readiness panel.

import { useMemo, useState, type CSSProperties } from "react";
import {
  actionsForPipeline,
  agentConfigOf,
  monthSpend,
  pendingApprovals,
  publishConfig,
  setAgentEnabled,
  upsertAgentConfig,
  useAgentConfig,
  useCrm,
} from "./store";
import {
  killSwitch,
  leadReachable,
  resumeAgentPipeline,
  startAgentOnOpenLeads,
} from "./agent";
import { lifecycleOf, readinessBlockers, readinessWarnings, runReadiness } from "./readiness";
import type { AgentConfig, AgentLifecycle, Pipeline, ReadinessCheck } from "./types";
import { LIFECYCLE_META } from "./types";
import { Modal, confirmDialog, fmtMoney, toast } from "./ui";

// ─── lifecycle badge ─────────────────────────────────────────────────────────

export function LifecycleBadge({ lifecycle, style }: { lifecycle: AgentLifecycle; style?: CSSProperties }) {
  const m = LIFECYCLE_META[lifecycle];
  return (
    <span className={`badge ${m.badge}`} title={m.hint} data-testid={`lifecycle-${lifecycle}`} style={{ fontSize: "0.6rem", ...style }}>
      {m.label}
    </span>
  );
}

// ─── readiness panel ─────────────────────────────────────────────────────────

export function ReadinessPanel({ pipelineId, onFix }: { pipelineId: string; onFix: (tab: NonNullable<ReadinessCheck["fix"]>) => void }) {
  const checks = useMemo(() => runReadiness(pipelineId), [pipelineId]);
  const blockers = readinessBlockers(checks);
  const warnings = readinessWarnings(checks);
  const passed = checks.filter((c) => c.status === "pass");

  const icon = (c: ReadinessCheck) =>
    c.status === "pass" ? "✅" : c.status === "pending" ? "⏳" : c.severity === "blocker" ? "⛔" : "⚠️";

  const row = (c: ReadinessCheck) => (
    <div
      key={c.id}
      id={`readiness-${c.id}`}
      style={{
        display: "flex",
        gap: "0.5rem",
        alignItems: "flex-start",
        border: `1px solid ${c.status === "pass" ? "rgba(34,197,94,0.25)" : c.severity === "blocker" ? "rgba(244,63,94,0.3)" : "rgba(245,158,11,0.3)"}`,
        background: c.status === "pass" ? "rgba(34,197,94,0.05)" : c.severity === "blocker" ? "rgba(244,63,94,0.05)" : "rgba(245,158,11,0.05)",
        borderRadius: "var(--radius-md)",
        padding: "0.45rem 0.6rem",
      }}
    >
      <span style={{ fontSize: "0.8rem", lineHeight: 1.4 }}>{icon(c)}</span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ fontSize: "0.74rem", fontWeight: 700, color: "var(--text-primary)" }}>
          <span style={{ color: "var(--text-muted)", fontWeight: 800, marginRight: "0.35rem" }}>{c.id}</span>
          {c.message}
        </span>
        {c.detail ? <div style={{ fontSize: "0.66rem", color: "var(--text-muted)", marginTop: "0.1rem" }}>{c.detail}</div> : null}
      </span>
      {c.status !== "pass" && c.fix ? (
        <button
          type="button"
          className="btn-secondary"
          id={`readiness-${c.id}-fix`}
          style={{ fontSize: "0.66rem", padding: "0.25rem 0.55rem", flexShrink: 0 }}
          onClick={() => onFix(c.fix!)}
        >
          Fix
        </button>
      ) : null}
    </div>
  );

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.45rem", flexWrap: "wrap" }}>
        <span style={{ fontSize: "0.66rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase" }}>Readiness (R1–R16)</span>
        <div style={{ flex: 1 }} />
        <span className={`badge ${blockers.length ? "badge-danger" : "badge-success"}`} style={{ fontSize: "0.58rem" }}>
          {blockers.length} blocker{blockers.length === 1 ? "" : "s"}
        </span>
        <span className={`badge ${warnings.length ? "badge-warning" : "badge-neutral"}`} style={{ fontSize: "0.58rem" }}>
          {warnings.length} warning{warnings.length === 1 ? "" : "s"}
        </span>
        <span className="badge badge-neutral" style={{ fontSize: "0.58rem" }}>
          {passed.length}/{checks.length} pass
        </span>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
        {checks.filter((c) => c.status !== "pass").map(row)}
        {checks.filter((c) => c.status === "pass").map(row)}
      </div>
    </div>
  );
}

// ─── overview ────────────────────────────────────────────────────────────────

export function OverviewTab({
  pipeline,
  onFix,
  onOpenWizard,
}: {
  pipeline: Pipeline;
  onFix: (tab: NonNullable<ReadinessCheck["fix"]>) => void;
  onOpenWizard: () => void;
}) {
  const db = useCrm();
  const config = useAgentConfig(pipeline.id);
  const [showLaunch, setShowLaunch] = useState(false);
  const lifecycle = lifecycleOf(config);

  const checks = useMemo(() => runReadiness(pipeline.id), [pipeline.id, db]);
  const blockers = readinessBlockers(checks);
  const approvals = useMemo(() => pendingApprovals(pipeline.id), [db, pipeline.id]);
  const actions = useMemo(() => actionsForPipeline(pipeline.id), [db, pipeline.id]);
  const spend = monthSpend(pipeline.id);
  const scheduled = db.leads.filter((l) => l.pipelineId === pipeline.id && l.agentRunStatus === "scheduled").length;
  const dayStart = new Date();
  dayStart.setHours(0, 0, 0, 0);
  const actionsToday = actions.filter((a) => a.at >= dayStart.getTime()).length;

  const publish = async () => {
    if (blockers.length > 0) {
      toast(`${blockers.length} blocker(s) must be fixed before publishing`, "warn");
      onFix(blockers[0].fix ?? "overview");
      return;
    }
    let res = publishConfig(pipeline.id, blockers);
    if (res.needsRiskConfirm && res.risks) {
      const ok = await confirmDialog(
        `CFG-16 risk confirmation — publishing applies: ${res.risks.map((r, i) => `(${i + 1}) ${r}`).join(" ")} Apply these risks?`,
        { title: "Risk confirmation", confirmLabel: "Publish with risks", danger: true },
      );
      if (!ok) return;
      res = publishConfig(pipeline.id, blockers, { riskConfirmed: true });
    }
    if (res.ok) {
      toast(`Published v${res.version} — draft promoted to the live version`, "success");
    } else {
      toast(res.blockers ? "Blockers appeared — fix them first" : "Publish cancelled", "warn");
    }
  };

  const turnOn = async () => {
    if (blockers.length > 0) {
      toast(`${blockers.length} blocker(s) must be fixed before launch`, "warn");
      onFix(blockers[0].fix ?? "overview");
      return;
    }
    if (!config || config.publishedVersion === 0) {
      toast("Publish the configuration first (Overview → Publish)", "warn");
      return;
    }
    if (config.launchedAt === null) {
      setShowLaunch(true);
      return;
    }
    setAgentEnabled(pipeline.id, true);
    const n = startAgentOnOpenLeads(pipeline.id);
    toast(`Agent ON — working ${n} lead${n === 1 ? "" : "s"}`, "success");
  };

  if (!config) {
    return (
      <div style={{ textAlign: "center", padding: "2.5rem 1rem" }}>
        <div style={{ fontSize: "2rem", marginBottom: "0.5rem" }}>🧠</div>
        <div style={{ fontWeight: 800, color: "var(--text-primary)", marginBottom: "0.4rem" }}>No agent on this pipeline yet</div>
        <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", maxWidth: 380, margin: "0 auto 1rem" }}>
          The agent starts in a safe state: disabled, no approvals used, nothing touches your leads until you turn it on.
        </div>
        <LifecycleBadge lifecycle="not_configured" />
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      {/* status */}
      <div style={{ border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.75rem 0.8rem", background: "var(--bg-elevated)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
          <LifecycleBadge lifecycle={lifecycle} />
          <span style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>{LIFECYCLE_META[lifecycle].hint}</span>
          <div style={{ flex: 1 }} />
          <span style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>
            {config.publishedVersion > 0 ? `v${config.publishedVersion}` : "never published"}
            {config.draftDirty ? " · draft changes" : ""}
            {config.launchedAt ? ` · launched ${new Date(config.launchedAt).toLocaleDateString()}` : ""}
          </span>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(120px, 1fr))", gap: "0.5rem", marginTop: "0.7rem" }}>
          {[
            { label: "Scheduled", value: String(scheduled), hint: "leads in flight" },
            { label: "Actions today", value: String(actionsToday), hint: "sent / held / blocked" },
            { label: "Pending approvals", value: String(approvals.length), hint: "waiting on you" },
            { label: "Spend this month", value: fmtMoney(spend), hint: `of ${fmtMoney(config.monthlyBudget)}` },
          ].map((k) => (
            <div key={k.label} style={{ border: "1px solid var(--border)", borderRadius: "var(--radius-sm, 6px)", padding: "0.45rem 0.55rem" }}>
              <div style={{ fontSize: "0.6rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.06em" }}>{k.label}</div>
              <div style={{ fontSize: "0.95rem", fontWeight: 800, color: "var(--text-primary)" }}>{k.value}</div>
              <div style={{ fontSize: "0.6rem", color: "var(--text-muted)" }}>{k.hint}</div>
            </div>
          ))}
        </div>

        {/* controls */}
        <div style={{ display: "flex", gap: "0.45rem", marginTop: "0.75rem", flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn-primary"
            id="agent-publish"
            style={{ fontSize: "0.76rem", padding: "0.45rem 0.9rem", opacity: config.publishedVersion > 0 && !config.draftDirty ? 0.5 : 1 }}
            disabled={config.publishedVersion > 0 && !config.draftDirty}
            onClick={publish}
          >
            {config.publishedVersion === 0 ? "Publish v1" : config.draftDirty ? "Publish changes" : "Published ✓"}
          </button>
          {!config.enabled ? (
            <button
              type="button"
              className="btn-primary"
              id="agent-turn-on"
              style={{ fontSize: "0.76rem", padding: "0.45rem 0.9rem", opacity: blockers.length ? 0.5 : 1, cursor: blockers.length ? "not-allowed" : "pointer" }}
              disabled={blockers.length > 0}
              title={blockers.length ? `Blocked — ${blockers.length} readiness check(s): ${blockers.map((b) => b.message).join(" · ")}` : "Open the launch dialog (pilot defaults)"}
              onClick={turnOn}
            >
              Turn on agent
            </button>
          ) : config.paused ? (
            <button
              type="button"
              className="btn-secondary"
              id="agent-resume"
              style={{ fontSize: "0.76rem", padding: "0.45rem 0.9rem" }}
              onClick={() => {
                resumeAgentPipeline(pipeline.id);
                toast("Agent resumed", "success");
              }}
            >
              ▶ Resume
            </button>
          ) : (
            <button
              type="button"
              className="btn-danger"
              id="agent-kill-switch"
              style={{ fontSize: "0.76rem", padding: "0.45rem 0.9rem" }}
              onClick={() => {
                killSwitch(pipeline.id);
                toast("Kill switch pressed — agent paused, queued actions held", "warn");
              }}
            >
              ⏸ Kill switch
            </button>
          )}
          <button type="button" className="btn-secondary" id="agent-open-wizard" style={{ fontSize: "0.76rem", padding: "0.45rem 0.9rem" }} onClick={onOpenWizard}>
            Setup wizard
          </button>
        </div>
        {config.publishedVersion === 0 ? (
          <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", marginTop: "0.45rem" }}>
            Step 1 of launch: publish an immutable version, then Turn on (the launch dialog sets the CFG-12 pilot defaults).
          </div>
        ) : null}
      </div>

      <ReadinessPanel pipelineId={pipeline.id} onFix={onFix} />

      {showLaunch ? <LaunchDialog pipelineId={pipeline.id} config={config} blockers={blockers} onClose={() => setShowLaunch(false)} /> : null}
    </div>
  );
}

// ─── launch dialog (CFG-12 / CFG-13) ─────────────────────────────────────────

function LaunchDialog({ pipelineId, config, blockers, onClose }: { pipelineId: string; config: AgentConfig; blockers: ReadinessCheck[]; onClose: () => void }) {
  const db = useCrm();
  const [dailyCap, setDailyCap] = useState(config.dailyLeadCap || 20);
  const [includeExisting, setIncludeExisting] = useState(false);

  const lanes = db.lanes.filter((l) => l.pipelineId === pipelineId);
  const terminal = new Set(lanes.filter((l) => l.stageKind === "won" || l.stageKind === "lost" || l.stageKind === "parked").map((l) => l.id));
  // AC7 preview — same predicate the backfill run uses (consent + suppression aware).
  const existing = db.leads.filter(
    (l) => l.pipelineId === pipelineId && !terminal.has(l.laneId) && !l.doNotContact && !l.agentPaused && leadReachable(config, l, db),
  );
  const enabledChannels = (["sms", "voice", "email"] as const).filter((k) => config.channels[k].enabled).map((k) => k.toUpperCase());
  const autonomyLabel = config.autonomyLevel === 0 ? "L0 — suggest only" : config.autonomyLevel === 1 ? "L1 — draft & approve" : "L2 — supervised freedom";

  const confirm = () => {
    if (blockers.length > 0) {
      toast("Launch blocked — fix readiness blockers first", "error");
      onClose();
      return;
    }
    set({
      dailyLeadCap: Math.max(1, dailyCap),
      newLeadsOnly: !includeExisting,
      backfillEnabled: includeExisting,
    });
    setAgentEnabled(pipelineId, true);
    const n = startAgentOnOpenLeads(pipelineId);
    toast(`Agent LIVE · ${Math.max(1, dailyCap)} new leads/day · ${includeExisting ? `backfilling ${n} existing` : "new leads only"}`, "success");
    onClose();
  };

  const set = (p: Partial<AgentConfig>) => {
    const c = agentConfigOf(pipelineId);
    if (c) upsertAgentConfig({ ...c, ...p });
  };

  return (
    <Modal id="agent-launch-dialog" title="Launch — pilot defaults (CFG-12)" onClose={onClose} width={480}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn-primary" id="agent-launch-confirm" onClick={confirm}>
            Go live
          </button>
        </>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem", fontSize: "0.78rem", color: "var(--text-secondary)" }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.4rem" }}>
          <KV k="Channels" v={enabledChannels.length ? enabledChannels.join(" · ") : "none enabled"} />
          <KV k="Autonomy" v={autonomyLabel} />
          <KV k="Quiet hours" v={config.quietHours.enabled ? `${config.quietHours.start}–${config.quietHours.end}` : "off"} />
          <KV k="Budget" v={`${fmtMoney(config.monthlyBudget)}/mo`} />
        </div>

        <label style={{ display: "block" }}>
          <span style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--text-label)" }}>Pilot cap — new leads per day</span>
          <input
            id="launch-daily-cap"
            className="input"
            type="number"
            min={1}
            max={500}
            value={dailyCap}
            onChange={(e) => setDailyCap(Math.max(1, Number(e.target.value) || 1))}
            style={{ fontSize: "0.78rem" }}
          />
        </label>

        <label style={{ display: "flex", gap: "0.5rem", alignItems: "flex-start", cursor: "pointer", border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.5rem 0.6rem" }}>
          <input type="checkbox" checked={!includeExisting} onChange={(e) => setIncludeExisting(!e.target.checked)} style={{ marginTop: 2 }} />
          <span>
            <strong style={{ color: "var(--text-primary)" }}>New leads only (recommended)</strong>
            <br />
            <span style={{ fontSize: "0.7rem" }}>Leads captured after launch start the cadence automatically.</span>
          </span>
        </label>
        <label style={{ display: "flex", gap: "0.5rem", alignItems: "flex-start", cursor: "pointer", border: `1px solid ${includeExisting ? "var(--accent)" : "var(--border)"}`, background: includeExisting ? "var(--accent-glow)" : "transparent", borderRadius: "var(--radius-md)", padding: "0.5rem 0.6rem" }}>
          <input type="checkbox" checked={includeExisting} onChange={(e) => setIncludeExisting(e.target.checked)} style={{ marginTop: 2 }} />
          <span>
            <strong style={{ color: "var(--text-primary)" }}>Backfill {existing.length} existing lead{existing.length === 1 ? "" : "s"} (CFG-13)</strong>
            <br />
            <span style={{ fontSize: "0.7rem" }}>
              {existing.length} lead{existing.length === 1 ? "" : "s"} with granted, unsuppressed consent on an enabled channel are eligible — no-consent, do-not-contact, suppressed and terminal leads are excluded.
            </span>
          </span>
        </label>
      </div>
    </Modal>
  );
}

function KV({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <div style={{ fontSize: "0.62rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em" }}>{k}</div>
      <div style={{ fontSize: "0.76rem", color: "var(--text-primary)", fontWeight: 700 }}>{v}</div>
    </div>
  );
}
