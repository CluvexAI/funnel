"use client";

// Overview tab (§4.4): lifecycle badge, today's numbers, publish (CFG-2/16),
// launch dialog (CFG-12/13), pause/resume/kill, and the R1–R16 readiness panel.

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import {
  actionsForPipeline,
  agentConfigOf,
  can,
  discardDraft,
  draftChanges,
  getCrm,
  monthSpend,
  pendingApprovals,
  publishConfig,
  pushAlert,
  setAgentEnabled,
  setOrgAgentPause,
  upsertAgentConfig,
  useAgentConfig,
  useCrm,
} from "./store";
import {
  killSwitch,
  leadReachable,
  replayGoldenConversations,
  resumeAgentPipeline,
  startAgentOnOpenLeads,
} from "./agent";
import { lifecycleOf, linkedFunnelPageKey, readinessBlockers, readinessWarnings, runReadiness } from "./readiness";
import { deniedReason, roleHas, roleOf } from "./permissions";
import type { AgentConfig, AgentLifecycle, AppUser, Pipeline, ReadinessCheck } from "./types";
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
  // The 60 s cache inside runReadiness makes this cheap; calling it directly
  // means config edits show up as soon as the crm store notifies (readiness.ts).
  const checks = runReadiness(pipelineId);
  const funnelKey = linkedFunnelPageKey(pipelineId);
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
        border: `1px solid ${c.status === "pass" ? "color-mix(in srgb, var(--green-500) 25%, transparent)" : c.severity === "blocker" ? "color-mix(in srgb, var(--rose-500) 30%, transparent)" : "color-mix(in srgb, var(--amber-500) 30%, transparent)"}`,
        background: c.status === "pass" ? "color-mix(in srgb, var(--green-500) 5%, transparent)" : c.severity === "blocker" ? "color-mix(in srgb, var(--rose-500) 5%, transparent)" : "color-mix(in srgb, var(--amber-500) 5%, transparent)",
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
        {c.id === "R2" && c.status !== "pass" && funnelKey ? (
          <Link
            id="readiness-R2-deeplink"
            href={`/lead-magnets/${funnelKey}/editor?tab=form-fields`}
            style={{ fontSize: "0.66rem", color: "var(--accent-light)", display: "inline-block", marginTop: "0.2rem" }}
          >
            Open Lead Magnet → Form fields consent →
          </Link>
        ) : null}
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

/**
 * Shared publish flow (§11.1 `POST /pipelines/{id}/agent/publish`):
 * permission → readiness blockers → CFG-16 risk confirmation → promote draft.
 */
export async function publishPipeline(
  pipelineId: string,
  blockers: ReadinessCheck[],
  role: AppUser["role"],
): Promise<{ ok: boolean; version?: number; message: string; warn?: boolean }> {
  if (!can("agent.publish")) return { ok: false, message: deniedReason("agent.publish", role) };
  if (blockers.length > 0) {
    return { ok: false, message: `${blockers.length} blocker(s) must be fixed before publishing` };
  }
  // §13 — optional two-person approval: a second qualified approver confirms first.
  let secondApprover: string | undefined;
  const draft = agentConfigOf(pipelineId);
  if (draft?.twoPersonApproval) {
    const db = getCrm();
    const others = db.users.filter((u) => u.id !== db.currentUserId && roleHas(u.role, "agent.publish"));
    if (others.length === 0) {
      return {
        ok: false,
        message: "Two-person approval is on, but no other user holds the “Publish & launch” permission — grant it to a second person or turn the option off.",
      };
    }
    const names = others.map((o) => `${o.name} (${o.role})`).join(", ");
    const ok = await confirmDialog(
      `Two-person approval (§13) — ${db.users.find((u) => u.id === db.currentUserId)?.name ?? "you"} is publishing. A second qualified approver must confirm first: ${names}. Have they reviewed these changes?`,
      { title: "Second approver", confirmLabel: "Both approved — publish" },
    );
    if (!ok) return { ok: false, message: "Publish cancelled — second approver did not confirm" };
    secondApprover = others[0].name;
  }

  const publishOpts = secondApprover ? { secondApprover } : undefined;
  let res = publishConfig(pipelineId, blockers, publishOpts);
  if (res.forbidden) return { ok: false, message: deniedReason(res.forbidden, role) };
  if (res.needsRiskConfirm && res.risks) {
    const ok = await confirmDialog(
      `CFG-16 risk confirmation — publishing applies: ${res.risks.map((r, i) => `(${i + 1}) ${r}`).join(" ")} Apply these risks?`,
      { title: "Risk confirmation", confirmLabel: "Publish with risks", danger: true },
    );
    if (!ok) return { ok: false, message: "Publish cancelled" };
    res = publishConfig(pipelineId, blockers, { ...publishOpts, riskConfirmed: true });
  }
  if (!res.ok) {
    return { ok: false, message: res.blockers ? "Blockers appeared — fix them first" : "Publish cancelled" };
  }

  // §8.1 — replay golden conversations against the freshly published version.
  const cfg = agentConfigOf(pipelineId);
  let message = `Published v${res.version} — draft promoted to the live version`;
  let warn = false;
  if (cfg) {
    const replay = replayGoldenConversations(cfg);
    if (replay.goldens > 0 && replay.failures.length > 0) {
      warn = true;
      message += ` · ⚠ ${replay.failures.length}/${replay.turns} golden turn(s) changed decision — review Test tab`;
      pushAlert({
        kind: "test_failed",
        severity: "warning",
        title: "Golden conversation regression",
        detail: `${replay.failures.length} of ${replay.turns} replayed turn(s) now decide differently than when they were saved (${[...new Set(replay.failures.map((f) => f.golden))].join(", ")}).`,
        pipelineId,
      });
    } else if (replay.goldens > 0) {
      message += ` · ${replay.goldens} golden conversation${replay.goldens === 1 ? "" : "s"} replayed ✓`;
    }
  }
  return { ok: true, version: res.version, message, warn };
}

// ─── agent health card (§14) ─────────────────────────────────────────────────

export function HealthCard({ pipelineId, config }: { pipelineId: string; config: AgentConfig }) {
  const db = useCrm();
  const dayMs = 24 * 60 * 60 * 1000;
  const [now] = useState(() => Date.now());

  const health = useMemo(() => {
    const since = now - dayMs;
    const acts = actionsForPipeline(pipelineId).filter((a) => a.at >= since && a.direction === "outbound" && !a.payload.sandbox);
    const attempted = acts.length;
    const failed = acts.filter((a) => a.status === "failed").length;
    const lastOk = acts.filter((a) => a.status === "sent" || a.status === "delivered");
    const lastBy: Record<string, number | undefined> = {};
    for (const a of lastOk) lastBy[a.channel ?? a.actionType] = Math.max(lastBy[a.channel ?? a.actionType] ?? 0, a.at);
    const leadPipe = new Map(db.leads.map((l) => [l.id, l.pipelineId]));
    const optOuts = db.consentRecords.filter((c) => c.status === "withdrawn" && c.at >= since && leadPipe.get(c.leadId) === pipelineId).length;
    const queue = db.leads.filter((l) => l.pipelineId === pipelineId && l.agentRunStatus === "scheduled").length;
    return {
      attempted,
      failed,
      errorPct: attempted ? Math.round((failed / attempted) * 100) : 0,
      optOuts,
      queue,
      lastBy,
    };
  }, [db, pipelineId, dayMs, now]);

  const spend = monthSpend(pipelineId);
  const budgetPct = config.monthlyBudget > 0 ? Math.min(100, Math.round((spend / config.monthlyBudget) * 100)) : 0;
  const time = (at?: number) => (at ? new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—");

  return (
    <div id="agent-health-card" style={{ border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.7rem 0.75rem", background: "var(--bg-elevated)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.5rem", flexWrap: "wrap" }}>
        <span style={{ fontSize: "0.66rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase" }}>Agent health (§14)</span>
        <div style={{ flex: 1 }} />
        <span className={`badge ${health.errorPct > 25 ? "badge-danger" : "badge-neutral"}`} style={{ fontSize: "0.56rem" }}>
          24 h · {health.attempted} attempted · {health.errorPct}% errors
        </span>
        <span className={`badge ${health.optOuts > 0 ? "badge-warning" : "badge-neutral"}`} style={{ fontSize: "0.56rem" }}>
          opt-outs 24 h · {health.optOuts}
        </span>
        <span className={`badge ${health.queue > 0 ? "badge-warning" : "badge-neutral"}`} style={{ fontSize: "0.56rem" }}>
          queue · {health.queue}
        </span>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: "0.4rem", marginBottom: "0.5rem" }}>
        {(["sms", "voice", "email"] as const).map((k) => (
          <div key={k} id={`health-${k}`} style={{ border: "1px solid var(--border)", borderRadius: "var(--radius-sm, 6px)", padding: "0.35rem 0.45rem", background: "color-mix(in srgb, var(--black) 12%, transparent)" }}>
            <div style={{ display: "flex", gap: "0.3rem", alignItems: "center" }}>
              <span style={{ fontSize: "0.6rem", color: "var(--text-muted)", textTransform: "uppercase" }}>{k}</span>
              <span className={`badge ${config.channelStatus[k] === "active" || config.channelStatus[k] === "verified" ? "badge-success" : config.channelStatus[k] === "degraded" || config.channelStatus[k] === "failed" ? "badge-danger" : "badge-warning"}`} style={{ fontSize: "0.52rem" }}>
                {config.channelStatus[k]}
              </span>
            </div>
            <div style={{ fontSize: "0.62rem", color: "var(--text-muted)", marginTop: "0.15rem" }}>
              last ok {time(health.lastBy[k === "voice" ? "call" : k])}
            </div>
          </div>
        ))}
      </div>

      <div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.64rem", color: "var(--text-muted)", marginBottom: "0.2rem" }}>
          <span>Spend vs budget (24 h window rolled up monthly)</span>
          <span style={{ color: budgetPct >= 80 ? "var(--amber-500)" : "var(--text-secondary)" }}>
            {Math.round(spend).toLocaleString("en-IN")} / {config.monthlyBudget.toLocaleString("en-IN")} ({budgetPct}%)
          </span>
        </div>
        <div style={{ height: 6, borderRadius: 3, background: "var(--border)", overflow: "hidden" }}>
          <div id="health-budget-bar" style={{ height: "100%", width: `${budgetPct}%`, background: budgetPct >= 100 ? "var(--rose-500)" : budgetPct >= 80 ? "var(--amber-500)" : "var(--accent)" }} />
        </div>
      </div>
    </div>
  );
}

// ─── first-hour watch (§8.4) ─────────────────────────────────────────────────

const WATCH_WINDOW_MS = 60 * 60 * 1000;
/** Automatic pause thresholds (§8.4) — measured over the trailing hour. */
const WATCH_THRESHOLDS = { optOutPct: 10, errorPct: 25, bouncePct: 25 };

export function FirstHourWatch({ pipelineId, config }: { pipelineId: string; config: AgentConfig }) {
  const db = useCrm();
  const [mountedAt] = useState(() => Date.now());
  const autoPaused = useRef(false);

  const stats = useMemo(() => {
    const since = mountedAt - WATCH_WINDOW_MS;
    const acts = actionsForPipeline(pipelineId).filter(
      (a) => a.at >= since && a.direction === "outbound" && !a.payload.sandbox,
    );
    const attempted = acts.length;
    const sent = acts.filter((a) => a.status === "sent" || a.status === "delivered").length;
    const failed = acts.filter((a) => a.status === "failed").length;
    const emailSent = acts.filter((a) => a.channel === "email" && (a.status === "sent" || a.status === "delivered")).length;
    const emailFailed = acts.filter((a) => a.channel === "email" && a.status === "failed").length;
    const leadPipe = new Map(db.leads.map((l) => [l.id, l.pipelineId]));
    const optOuts = db.consentRecords.filter(
      (c) => c.status === "withdrawn" && c.at >= since && leadPipe.get(c.leadId) === pipelineId,
    ).length;
    const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 100) : 0);
    return {
      attempted,
      sent,
      failed,
      optOuts,
      recent: acts.slice(0, 6),
      optOutPct: pct(optOuts, Math.max(sent, 1)),
      errorPct: pct(failed, Math.max(attempted, 1)),
      bouncePct: pct(emailFailed, Math.max(emailSent, 1)),
    };
  }, [db, pipelineId, mountedAt]);

  const breachReasons: string[] = [];
  if (stats.attempted >= 3) {
    if (stats.optOutPct > WATCH_THRESHOLDS.optOutPct) breachReasons.push(`opt-out ${stats.optOutPct}% > ${WATCH_THRESHOLDS.optOutPct}%`);
    if (stats.errorPct > WATCH_THRESHOLDS.errorPct) breachReasons.push(`error ${stats.errorPct}% > ${WATCH_THRESHOLDS.errorPct}%`);
    if (stats.bouncePct > WATCH_THRESHOLDS.bouncePct) breachReasons.push(`bounce ${stats.bouncePct}% > ${WATCH_THRESHOLDS.bouncePct}%`);
  }
  const breached = breachReasons.length > 0;
  const firstHour = config.launchedAt ? mountedAt - config.launchedAt < WATCH_WINDOW_MS : false;
  const canPause = can("agent.publish");

  // Automatic pause — once per mount, so a breached window can't loop.
  useEffect(() => {
    if (!breached) {
      autoPaused.current = false;
      return;
    }
    if (autoPaused.current) return;
    autoPaused.current = true;
    const reason = breachReasons.join(" · ");
    const res = killSwitch(pipelineId);
    if (res.ok) {
      pushAlert({
        kind: "error_spike",
        severity: "critical",
        title: "Agent auto-paused",
        detail: `Thresholds exceeded in the last hour: ${reason}. Queued actions are held — review and resume from Overview.`,
        pipelineId,
      });
      toast(`Agent auto-paused — ${reason}`, "error");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [breached, pipelineId]);

  return (
    <div
      id="agent-first-hour-watch"
      style={{
        border: `1px solid ${breached ? "color-mix(in srgb, var(--rose-500) 45%, transparent)" : "color-mix(in srgb, var(--green-500) 30%, transparent)"}`,
        background: breached ? "color-mix(in srgb, var(--rose-500) 7%, transparent)" : "color-mix(in srgb, var(--green-500) 5%, transparent)",
        borderRadius: "var(--radius-md)",
        padding: "0.7rem 0.75rem",
        marginTop: "0.7rem",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap", marginBottom: "0.5rem" }}>
        <span className={`badge ${breached ? "badge-danger" : "badge-success"}`} style={{ fontSize: "0.56rem" }}>
          {config.paused ? "paused" : breached ? "threshold breach" : firstHour ? "first-hour watch" : "live monitor"}
        </span>
        <span style={{ fontSize: "0.72rem", color: "var(--text-primary)", fontWeight: 700 }}>
          Last 60 minutes · {stats.attempted} attempted · {stats.sent} sent
        </span>
        <div style={{ flex: 1 }} />
        {!config.paused ? (
          <button
            type="button"
            className="btn-danger"
            id="watch-pause"
            disabled={!canPause}
            title={canPause ? "Pause this pipeline and hold every queued action" : "Needs “Publish & launch” permission"}
            style={{ fontSize: "0.68rem", padding: "0.3rem 0.6rem", opacity: canPause ? 1 : 0.5 }}
            onClick={() => {
              const res = killSwitch(pipelineId);
              toast(res.ok ? "Paused from watch panel — queued actions held" : res.error ?? "Pause denied", res.ok ? "warn" : "error");
            }}
          >
            ⏸ Pause now
          </button>
        ) : null}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(132px, 1fr))", gap: "0.4rem" }}>
        {[
          { k: "Opt-out rate", v: `${stats.optOutPct}%`, t: WATCH_THRESHOLDS.optOutPct, bad: stats.optOutPct > WATCH_THRESHOLDS.optOutPct },
          { k: "Error rate", v: `${stats.errorPct}%`, t: WATCH_THRESHOLDS.errorPct, bad: stats.errorPct > WATCH_THRESHOLDS.errorPct },
          { k: "Bounce rate", v: `${stats.bouncePct}%`, t: WATCH_THRESHOLDS.bouncePct, bad: stats.bouncePct > WATCH_THRESHOLDS.bouncePct },
          { k: "Opt-outs (count)", v: String(stats.optOuts), t: null, bad: false },
        ].map((m) => (
          <div key={m.k} style={{ border: `1px solid ${m.bad ? "color-mix(in srgb, var(--rose-500) 40%, transparent)" : "var(--border)"}`, borderRadius: "var(--radius-sm, 6px)", padding: "0.35rem 0.45rem", background: "color-mix(in srgb, var(--black) 12%, transparent)" }}>
            <div style={{ fontSize: "0.58rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em" }}>{m.k}</div>
            <div style={{ fontSize: "0.85rem", fontWeight: 800, color: m.bad ? "var(--rose-500)" : "var(--text-primary)" }}>
              {m.v}
              {m.t !== null ? <span style={{ fontSize: "0.58rem", fontWeight: 600, color: "var(--text-muted)" }}> / {m.t}%</span> : null}
            </div>
          </div>
        ))}
      </div>

      {breached ? (
        <div style={{ fontSize: "0.68rem", color: "var(--rose-500)", marginTop: "0.45rem", fontWeight: 700 }}>
          Automatic pause triggered — {breachReasons.join(" · ")}. Resume only after you have reviewed the actions below.
        </div>
      ) : null}

      <div style={{ display: "flex", flexDirection: "column", gap: "0.2rem", marginTop: "0.55rem" }}>
        <div style={{ fontSize: "0.6rem", color: "var(--text-label)", textTransform: "uppercase", letterSpacing: "0.06em" }}>Live feed</div>
        {stats.recent.length === 0 ? (
          <div style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>No outbound actions in the last hour yet.</div>
        ) : (
          stats.recent.map((a) => (
            <div key={a.id} id={`watch-action-${a.id}`} style={{ display: "flex", gap: "0.4rem", alignItems: "center", fontSize: "0.66rem", color: "var(--text-secondary)" }}>
              <span style={{ color: "var(--text-muted)", fontFamily: "var(--font-mono)" }}>{new Date(a.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
              <span className="badge badge-neutral" style={{ fontSize: "0.52rem" }}>{(a.channel ?? a.actionType).toUpperCase()}</span>
              <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{db.leads.find((l) => l.id === a.leadId)?.name ?? "Lead"}</span>
              <span className={`badge ${a.status === "failed" ? "badge-danger" : a.status === "pending_approval" ? "badge-warning" : "badge-success"}`} style={{ fontSize: "0.52rem" }}>
                {a.status}
              </span>
            </div>
          ))
        )}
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
  // §4.4 draft banner — how many fields differ from the live version.
  const changes = useMemo(() => (config ? draftChanges(pipeline.id) : []), [config, db, pipeline.id]);
  const canPublish = can("agent.publish");
  const canConfigure = can("agent.configure");
  const publishDenied = canPublish ? null : deniedReason("agent.publish", roleOf(db));
  const spend = monthSpend(pipeline.id);
  const scheduled = db.leads.filter((l) => l.pipelineId === pipeline.id && l.agentRunStatus === "scheduled").length;
  const dayStart = new Date();
  dayStart.setHours(0, 0, 0, 0);
  const actionsToday = actions.filter((a) => a.at >= dayStart.getTime()).length;

  const publish = async () => {
    const result = await publishPipeline(pipeline.id, blockers, roleOf(db));
    toast(result.message, result.ok ? (result.warn ? "warn" : "success") : "warn");
    if (!result.ok && blockers.length > 0) onFix(blockers[0].fix ?? "overview");
  };

  const discard = async () => {
    if (!canConfigure) {
      toast(deniedReason("agent.configure", roleOf(db)), "warn");
      return;
    }
    const ok = await confirmDialog(
      `Discard ${changes.length} unpublished change${changes.length === 1 ? "" : "s"} (${changes.join(", ")})? The draft goes back to v${config?.publishedVersion}.`,
      { title: "Discard draft changes", confirmLabel: "Discard changes", danger: true },
    );
    if (!ok) return;
    const res = discardDraft(pipeline.id);
    toast(res.ok ? "Draft discarded — back to the live version" : res.error ?? "Nothing to discard", res.ok ? "success" : "warn");
  };

  const turnOn = async () => {
    if (publishDenied) {
      toast(publishDenied, "warn");
      return;
    }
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
    const res = setAgentEnabled(pipeline.id, true);
    if (!res.ok) {
      toast(res.error ?? "Launch denied", "warn");
      return;
    }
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
            {config.publishedVersion > 0 && changes.length ? ` · draft changes: ${changes.length}` : config.draftDirty ? " · draft changes" : ""}
            {config.launchedAt ? ` · launched ${new Date(config.launchedAt).toLocaleDateString()}` : ""}
          </span>
        </div>

        {/* §4.4 draft banner — count + discard */}
        {changes.length > 0 ? (
          <div
            id="agent-draft-banner"
            style={{
              display: "flex",
              gap: "0.5rem",
              alignItems: "center",
              flexWrap: "wrap",
              marginTop: "0.6rem",
              border: "1px solid color-mix(in srgb, var(--indigo-500) 40%, transparent)",
              background: "color-mix(in srgb, var(--indigo-500) 8%, transparent)",
              borderRadius: "var(--radius-md)",
              padding: "0.45rem 0.6rem",
            }}
          >
            <span className="badge badge" style={{ fontSize: "0.56rem" }}>
              Draft
            </span>
            <span style={{ fontSize: "0.72rem", color: "var(--text-primary)", flex: 1, minWidth: 160 }}>
              {changes.length} unpublished change{changes.length === 1 ? "" : "s"}: {changes.join(", ")}
            </span>
            <button
              type="button"
              className="btn-ghost"
              id="agent-discard-draft"
              disabled={!canConfigure}
              title={canConfigure ? "Throw the draft away and return to the live version" : deniedReason("agent.configure", roleOf(db))}
              style={{ fontSize: "0.68rem", padding: "0.25rem 0.55rem", opacity: canConfigure ? 1 : 0.5 }}
              onClick={discard}
            >
              Discard
            </button>
          </div>
        ) : null}

        {db.orgAgentPause ? (
          <div
            id="agent-org-pause-banner"
            style={{
              display: "flex",
              gap: "0.5rem",
              alignItems: "center",
              flexWrap: "wrap",
              marginTop: "0.6rem",
              border: "1px solid color-mix(in srgb, var(--rose-500) 40%, transparent)",
              background: "color-mix(in srgb, var(--rose-500) 8%, transparent)",
              borderRadius: "var(--radius-md)",
              padding: "0.45rem 0.6rem",
            }}
          >
            <span className="badge badge-danger" style={{ fontSize: "0.56rem" }}>
              Org paused
            </span>
            <span style={{ fontSize: "0.72rem", color: "var(--text-primary)", flex: 1, minWidth: 160 }}>
              All AI agents paused org-wide by {db.orgAgentPause.by} on {new Date(db.orgAgentPause.at).toLocaleDateString()} — {db.orgAgentPause.reason}
            </span>
            <button
              type="button"
              className="btn-secondary"
              id="agent-org-resume"
              disabled={!canPublish}
              title={canPublish ? "Lift the org-wide pause" : deniedReason("agent.publish", roleOf(db))}
              style={{ fontSize: "0.68rem", padding: "0.25rem 0.55rem", opacity: canPublish ? 1 : 0.5 }}
              onClick={() => {
                const res = setOrgAgentPause(false);
                toast(res.ok ? "Org-wide pause lifted" : res.error ?? "Resume denied", res.ok ? "success" : "warn");
              }}
            >
              Resume all
            </button>
          </div>
        ) : null}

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
            style={{
              fontSize: "0.76rem",
              padding: "0.45rem 0.9rem",
              opacity: !canPublish || (config.publishedVersion > 0 && !config.draftDirty) ? 0.5 : 1,
              cursor: !canPublish || (config.publishedVersion > 0 && !config.draftDirty) ? "not-allowed" : "pointer",
            }}
            disabled={!canPublish || (config.publishedVersion > 0 && !config.draftDirty)}
            title={publishDenied ?? (config.publishedVersion > 0 && !config.draftDirty ? "Nothing to publish" : "Publish the current draft")}
            onClick={publish}
          >
            {config.publishedVersion === 0 ? "Publish v1" : config.draftDirty ? "Publish changes" : "Published ✓"}
          </button>
          {!config.enabled ? (
            <button
              type="button"
              className="btn-primary"
              id="agent-turn-on"
              style={{ fontSize: "0.76rem", padding: "0.45rem 0.9rem", opacity: blockers.length || !canPublish ? 0.5 : 1, cursor: blockers.length || !canPublish ? "not-allowed" : "pointer" }}
              disabled={blockers.length > 0 || !canPublish}
              title={
                publishDenied ??
                (blockers.length ? `Blocked — ${blockers.length} readiness check(s): ${blockers.map((b) => b.message).join(" · ")}` : "Open the launch dialog (pilot defaults)")
              }
              onClick={turnOn}
            >
              Turn on agent
            </button>
          ) : config.paused ? (
            <button
              type="button"
              className="btn-secondary"
              id="agent-resume"
              style={{ fontSize: "0.76rem", padding: "0.45rem 0.9rem", opacity: canPublish ? 1 : 0.5, cursor: canPublish ? "pointer" : "not-allowed" }}
              disabled={!canPublish}
              title={publishDenied ?? "Resume the pipeline agent"}
              onClick={() => {
                const res = resumeAgentPipeline(pipeline.id);
                toast(res.ok ? "Agent resumed" : res.error ?? "Resume denied", res.ok ? "success" : "warn");
              }}
            >
              ▶ Resume
            </button>
          ) : (
            <button
              type="button"
              className="btn-danger"
              id="agent-kill-switch"
              style={{ fontSize: "0.76rem", padding: "0.45rem 0.9rem", opacity: canPublish ? 1 : 0.5, cursor: canPublish ? "pointer" : "not-allowed" }}
              disabled={!canPublish}
              title={publishDenied ?? "Pause this pipeline and hold every queued action"}
              onClick={() => {
                const res = killSwitch(pipeline.id);
                toast(res.ok ? "Kill switch pressed — agent paused, queued actions held" : res.error ?? "Kill switch denied", res.ok ? "warn" : "error");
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

      {/* §14 — agent health card */}
      <HealthCard pipelineId={pipeline.id} config={config} />

      {/* §8.4 — first-hour watch: live feed, one-click pause, auto-pause */}
      {config.enabled ? <FirstHourWatch pipelineId={pipeline.id} config={config} /> : null}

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
    const res = setAgentEnabled(pipelineId, true);
    if (!res.ok) {
      toast(res.error ?? "Launch denied", "error");
      onClose();
      return;
    }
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
