"use client";

// AI Sales Agent panel — 10 tabs (§4.4) + 7-step setup wizard (§4.3).
// Policy Gate lives in agent.ts; readiness/lifecycle in readiness.ts;
// this file only surfaces configuration, tests and launch controls.

import { useMemo, useState } from "react";
import {
  actionsForPipeline,
  addKnowledgeSource,
  agentConfigOf,
  can,
  draftChanges,
  pendingApprovals,
  monthSpend,
  pipelineStats,
  removeKnowledgeSource,
  updatePlaybookStep,
  upsertAgentConfig,
  upsertPlaybook,
  useAgentConfig,
  useCrm,
} from "./store";
import {
  decideApproval,
  initAgentConfig,
  killSwitch,
  resumeAgentPipeline,
  testSend,
} from "./agent";
import { PLAYBOOK_TEMPLATES, templateSteps, type PlaybookTemplateKey } from "./playbooks";
import { GOALS, AUTONOMY, AutonomyTab, RulesTab, StagesTab } from "./agent-rules";
import { ChannelsTab } from "./agent-channels";
import { VoiceTab } from "./agent-voice";
import { TestTab } from "./agent-test";
import { ActivityTab } from "./agent-activity";
import { LifecycleBadge, OverviewTab, publishPipeline } from "./agent-readiness";
import { lifecycleOf, readinessBlockers, runReadiness } from "./readiness";
import { answerWithCitations, type KnowledgeAnswer } from "./knowledge";
import { timingPreview, validatePlaybook } from "./playbook-validation";
import { deniedReason, roleOf } from "./permissions";
import type { AgentConfig, AgentGoal, Pipeline, PlaybookChannel, PlaybookStep, ReadinessCheck } from "./types";
import { CHANNEL_LABEL, type Channel } from "./types";
import { Modal, StatusDot, fmtMoney, timeAgo, toast, Field, confirmDialog } from "./ui";
import { AGENT_DOT } from "./types";

const TABS = ["overview", "goal", "knowledge", "channels", "voice", "rules", "stages", "autonomy", "test", "activity"] as const;
type Tab = (typeof TABS)[number];
type LegacyTab = "setup" | "playbook" | "approvals" | "insights";

const TAB_LABEL: Record<Tab, string> = {
  overview: "Overview",
  goal: "Goal & Playbook",
  knowledge: "Knowledge",
  channels: "Channels",
  voice: "Voice",
  rules: "Rules & Limits",
  stages: "Stage Mapping",
  autonomy: "Autonomy & Approvals",
  test: "Test",
  activity: "Activity & Versions",
};

function mapLegacy(t: Tab | LegacyTab): Tab {
  if (t === "setup" || t === "insights") return "overview";
  if (t === "playbook") return "goal";
  if (t === "approvals") return "autonomy";
  return t;
}

export function AgentSettings({
  pipeline,
  initialTab = "overview",
  onClose,
}: {
  pipeline: Pipeline;
  initialTab?: Tab | LegacyTab;
  onClose: () => void;
}) {
  const db = useCrm();
  const config = useAgentConfig(pipeline.id);
  const [tab, setTab] = useState<Tab>(mapLegacy(initialTab));
  // §4.1 — the gear opens the wizard for a never-published agent, the tabs otherwise.
  const [wizard, setWizard] = useState<boolean>(() => {
    const t = mapLegacy(initialTab);
    if (t !== "overview") return false;
    return !!config && config.publishedVersion === 0;
  });
  const approvals = useMemo(() => pendingApprovals(pipeline.id), [db, pipeline.id]);
  const agent = config
    ? { lifecycle: lifecycleOf(config) }
    : { lifecycle: "not_configured" as const };

  const patch = (p: Partial<AgentConfig>) => {
    const c = config ?? initAgentConfig(pipeline.id);
    upsertAgentConfig({ ...c, ...p, updatedAt: Date.now() });
  };

  const goTab = (t: Tab | NonNullable<ReadinessCheck["fix"]>) => {
    setWizard(false);
    setTab(mapLegacy(t));
  };

  const changes = config ? draftChanges(pipeline.id) : [];
  const canPublish = can("agent.publish");
  const role = roleOf(db);
  const publishDenied = canPublish ? null : deniedReason("agent.publish", role);
  const blockers = useMemo(() => (config ? readinessBlockers(runReadiness(pipeline.id)) : []), [config, db, pipeline.id]);
  const isPaused = !!config && (config.paused || !config.enabled);

  const togglePause = async () => {
    if (!config) return;
    if (isPaused) {
      const res = resumeAgentPipeline(pipeline.id);
      toast(res.ok ? "Agent resumed" : res.error ?? "Resume denied", res.ok ? "success" : "error");
      return;
    }
    const ok = await confirmDialog(
      "The agent stops all further messages and calls on this pipeline. Leads stay where they are and you can resume any time.",
      { title: "Pause this agent", confirmLabel: "Pause" },
    );
    if (!ok) return;
    const res = killSwitch(pipeline.id);
    toast(res.ok ? "Agent paused" : res.error ?? "Pause denied", res.ok ? "success" : "error");
  };

  const publishFromHeader = async () => {
    const result = await publishPipeline(pipeline.id, blockers, role);
    toast(result.message, result.ok ? "success" : "warn");
    if (result.ok) setWizard(false);
  };

  return (
    <>
      <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 850, background: "color-mix(in srgb, var(--black) 65%, transparent)", backdropFilter: "blur(4px)" }} />
      <div
        id="agent-settings-panel"
        className="animate-fade-up"
        role="dialog"
        aria-label="AI agent settings"
        style={{
          position: "fixed",
          top: 0,
          right: 0,
          bottom: 0,
          width: "min(100%, 640px)",
          zIndex: 860,
          background: "var(--bg-panel)",
          borderLeft: "1px solid var(--border)",
          boxShadow: "-20px 0 60px color-mix(in srgb, var(--black) 50%, transparent)",
          display: "flex",
          flexDirection: "column",
        }}
      >
        {/* header */}
        <div style={{ padding: "0.9rem 1.1rem 0", borderBottom: "1px solid var(--border)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap" }}>
            <span style={{ fontSize: "1.1rem" }}>🤖</span>
            <div>
              <div style={{ fontWeight: 800, fontSize: "0.98rem", color: "var(--text-primary)" }}>
                AI Sales Agent
                <span style={{ fontWeight: 500, color: "var(--text-muted)", fontSize: "0.78rem" }}> · {pipeline.name}</span>
              </div>
              <div style={{ marginTop: "0.15rem", display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                <StatusDot color={AGENT_DOT[config?.enabled && !config.paused ? "on" : config?.paused ? "paused" : config ? "off" : "setup"]} label={config ? (config.enabled ? (config.paused ? "AI paused" : "AI on") : "AI off") : "No agent"} />
                <LifecycleBadge lifecycle={agent.lifecycle} />
                {config ? (
                  <span style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>
                    L{config.autonomyLevel} · {config.speed === "fast" ? "fast demo timing" : "real timing"}
                    {config.publishedVersion > 0 ? ` · v${config.publishedVersion}` : ""}
                  </span>
                ) : null}
              </div>
            </div>
            <div style={{ flex: 1 }} />
            {config ? (
              <div style={{ display: "flex", gap: "0.35rem", alignItems: "center", flexWrap: "wrap", justifySelf: "end" }}>
                {changes.length ? (
                  <span className="badge badge-warning" id="agent-header-draft-count" style={{ fontSize: "0.58rem" }}>
                    Draft changes: {changes.length}
                  </span>
                ) : null}
                <button
                  type="button"
                  className="btn-secondary"
                  id="agent-header-pause"
                  onClick={togglePause}
                  style={{ fontSize: "0.72rem", padding: "0.3rem 0.7rem" }}
                >
                  {isPaused ? "Resume" : "Pause"}
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  id="agent-header-publish"
                  disabled={!canPublish}
                  title={publishDenied ?? (blockers.length ? `${blockers.length} blocker(s) must be fixed before publishing` : "Promote the draft to the live version")}
                  style={{ fontSize: "0.72rem", padding: "0.3rem 0.7rem", opacity: canPublish ? 1 : 0.5, cursor: canPublish ? "pointer" : "not-allowed" }}
                  onClick={publishFromHeader}
                >
                  Publish changes
                </button>
              </div>
            ) : null}
            <button type="button" className="btn-ghost" id="agent-settings-close" aria-label="Close agent settings" onClick={onClose}>
              ✕
            </button>
          </div>

          {/* tabs */}
          {!wizard ? (
            <div role="tablist" aria-label="Agent settings sections" style={{ display: "flex", gap: "0.1rem", marginTop: "0.75rem", overflowX: "auto" }}>
              {TABS.map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  id={`agent-tab-${t}`}
                  aria-selected={tab === t}
                  aria-controls="agent-tabpanel"
                  onClick={() => setTab(t)}
                  style={{
                    padding: "0.4rem 0.6rem",
                    fontSize: "0.7rem",
                    fontWeight: 700,
                    whiteSpace: "nowrap",
                    color: tab === t ? "var(--text-primary)" : "var(--text-muted)",
                    background: "transparent",
                    border: "none",
                    borderBottom: `2px solid ${tab === t ? "var(--accent)" : "transparent"}`,
                    cursor: "pointer",
                  }}
                >
                  {TAB_LABEL[t]}
                  {t === "autonomy" && approvals.length ? ` (${approvals.length})` : ""}
                </button>
              ))}
            </div>
          ) : (
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginTop: "0.7rem" }}>
              <span className="badge badge" style={{ fontSize: "0.6rem" }}>
                Setup wizard
              </span>
              <div style={{ flex: 1 }} />
              <button
                type="button"
                className="btn-ghost"
                id="wizard-exit"
                style={{ fontSize: "0.7rem", padding: "0.2rem 0.5rem" }}
                onClick={() => setWizard(false)}
              >
                Skip to tabs →
              </button>
            </div>
          )}
        </div>

        <div id="agent-tabpanel" role="tabpanel" aria-labelledby={`agent-tab-${tab}`} style={{ flex: 1, overflowY: "auto", padding: "1rem 1.1rem 2rem" }}>
          {!config ? (
            <div style={{ textAlign: "center", padding: "3rem 1rem" }}>
              <div style={{ fontSize: "2rem", marginBottom: "0.5rem" }}>🧠</div>
              <div style={{ fontWeight: 800, color: "var(--text-primary)", marginBottom: "0.4rem" }}>No agent on this pipeline yet</div>
              <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", maxWidth: 380, margin: "0 auto 1rem" }}>
                The agent starts in a safe state: disabled, no approvals used, nothing touches your leads until you turn it on.
              </div>
              <button
                type="button"
                className="btn-primary"
                id="agent-create-btn"
                onClick={() => {
                  initAgentConfig(pipeline.id, "verify_only");
                  setWizard(true);
                  toast("Agent created — finish the 7-step setup", "success");
                }}
              >
                Create agent & open setup
              </button>
            </div>
          ) : wizard ? (
            <SetupWizard config={config} pipeline={pipeline} patch={patch} onGoTab={goTab} />
          ) : tab === "overview" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "1.2rem" }}>
              <OverviewTab pipeline={pipeline} onFix={goTab} onOpenWizard={() => setWizard(true)} />
              <InsightsTab pipelineId={pipeline.id} />
            </div>
          ) : tab === "goal" ? (
            <GoalPlaybookTab config={config} patch={patch} />
          ) : tab === "knowledge" ? (
            <KnowledgeTab config={config} patch={patch} />
          ) : tab === "channels" ? (
            <ChannelsTab config={config} pipelineId={pipeline.id} />
          ) : tab === "voice" ? (
            <VoiceTab config={config} pipelineId={pipeline.id} patch={patch} onOpenKnowledge={() => goTab("knowledge")} />
          ) : tab === "rules" ? (
            <RulesTab config={config} patch={patch} />
          ) : tab === "stages" ? (
            <StagesTab config={config} patch={patch} pipelineId={pipeline.id} />
          ) : tab === "autonomy" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "1.2rem" }}>
              <AutonomyTab config={config} patch={patch} />
              <div style={{ fontSize: "0.66rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase" }}>Approvals inbox</div>
              <ApprovalsInbox pipelineId={pipeline.id} />
            </div>
          ) : tab === "test" ? (
            <TestTab config={config} pipelineId={pipeline.id} />
          ) : (
            <ActivityTab config={config} pipelineId={pipeline.id} />
          )}
        </div>
      </div>
    </>
  );
}

// ─── Goal & Playbook tab (§4.4 “Goal & Playbook”) ───────────────────────────

function GoalPlaybookTab({ config, patch }: { config: AgentConfig; patch: (p: Partial<AgentConfig>) => void }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.2rem" }}>
      <div>
        <div style={{ fontSize: "0.66rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase", marginBottom: "0.4rem" }}>Goal</div>
        <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
          {GOALS.map((g) => (
            <button
              key={g.key}
              type="button"
              id={`agent-goal-${g.key}`}
              className={`btn-${config.goal === g.key ? "primary" : "secondary"}`}
              style={{ fontSize: "0.72rem", padding: "0.4rem 0.75rem" }}
              onClick={() => patch({ goal: g.key as AgentGoal })}
            >
              {g.label}
            </button>
          ))}
        </div>
      </div>
      <PlaybookEditor config={config} patch={patch} />
    </div>
  );
}

// ─── setup wizard (§4.3 — 7 steps) ──────────────────────────────────────────

function SetupWizard({
  config,
  pipeline,
  patch,
  onGoTab,
}: {
  config: AgentConfig;
  pipeline: Pipeline;
  patch: (p: Partial<AgentConfig>) => void;
  onGoTab: (t: Tab | NonNullable<ReadinessCheck["fix"]>) => void;
}) {
  const [step, setStep] = useState(1);

  const total = 7;
  const stepTitles = ["Goal", "Business", "Knowledge", "Channels", "Playbook", "Rules", "Launch"];

  return (
    <div>
      {/* stepper */}
      <div style={{ display: "flex", gap: "0.3rem", marginBottom: "1rem" }}>
        {stepTitles.map((t, i) => (
          <button
            key={t}
            type="button"
            id={`wizard-step-${i + 1}`}
            onClick={() => setStep(i + 1)}
            style={{
              flex: 1,
              padding: "0.4rem 0.3rem",
              fontSize: "0.66rem",
              fontWeight: 700,
              border: "none",
              borderBottom: `3px solid ${step >= i + 1 ? "var(--accent)" : "var(--border)"}`,
              background: "transparent",
              color: step === i + 1 ? "var(--text-primary)" : "var(--text-muted)",
              cursor: "pointer",
              textAlign: "left",
            }}
          >
            {i + 1}. {t}
          </button>
        ))}
      </div>

      {step === 1 ? (
        <div>
          <div style={{ fontWeight: 800, color: "var(--text-primary)", marginBottom: "0.3rem" }}>What should this agent do?</div>
          <div style={{ fontSize: "0.76rem", color: "var(--text-muted)", marginBottom: "0.8rem" }}>
            Saved instantly as you choose.
          </div>
          {GOALS.map((g) => (
            <label
              key={g.key}
              style={{
                display: "flex",
                gap: "0.6rem",
                alignItems: "flex-start",
                border: `1px solid ${config.goal === g.key ? "var(--accent)" : "var(--border)"}`,
                background: config.goal === g.key ? "var(--accent-glow)" : "var(--bg-elevated)",
                borderRadius: "var(--radius-md)",
                padding: "0.65rem 0.7rem",
                marginBottom: "0.5rem",
                cursor: "pointer",
              }}
            >
              <input type="radio" name="goal" checked={config.goal === g.key} onChange={() => patch({ goal: g.key })} style={{ marginTop: 3 }} />
              <span>
                <span style={{ fontSize: "0.82rem", fontWeight: 700, color: "var(--text-primary)" }}>{g.label}</span>
                <br />
                <span style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>{g.hint}</span>
              </span>
            </label>
          ))}
          <div style={{ display: "flex", gap: "1.2rem", marginTop: "0.7rem", flexWrap: "wrap" }}>
            <Field label="Demo speed" hint="Fast = playbook delays ÷ 60 so you can watch it work.">
              <select className="input" value={config.speed} onChange={(e) => patch({ speed: e.target.value as AgentConfig["speed"] })} style={{ fontSize: "0.78rem" }}>
                <option value="fast">Fast (demo, recommended)</option>
                <option value="real">Real timing (minutes/hours)</option>
              </select>
            </Field>
            <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.78rem", color: "var(--text-secondary)", marginTop: "1.4rem", cursor: "pointer" }}>
              <input type="checkbox" checked={config.testMode} onChange={(e) => patch({ testMode: e.target.checked })} />
              Test mode (labels all actions sandbox)
            </label>
          </div>
        </div>
      ) : null}

      {step === 2 ? (
        <div>
          <div style={{ fontWeight: 800, color: "var(--text-primary)", marginBottom: "0.3rem" }}>Who are you, and what are you offering?</div>
          <div style={{ fontSize: "0.76rem", color: "var(--text-muted)", marginBottom: "0.8rem" }}>
            The agent uses this to write messages. Keep it short and true.
          </div>
          <Field label="Business name" htmlFor="agent-business-name">
            <input id="agent-business-name" className="input" value={config.businessProfile.businessName} onChange={(e) => patch({ businessProfile: { ...config.businessProfile, businessName: e.target.value } })} placeholder="Cluvex Learning" />
          </Field>
          <Field label="Offer summary" htmlFor="agent-offer" hint="One line the agent can say on a call or in SMS.">
            <input id="agent-offer" className="input" value={config.businessProfile.offerSummary} onChange={(e) => patch({ businessProfile: { ...config.businessProfile, offerSummary: e.target.value } })} placeholder="2-day live workshop on funnels, ₹4,999" />
          </Field>
          <div style={{ display: "flex", gap: "0.6rem" }}>
            <Field label="Tone" htmlFor="agent-tone">
              <select id="agent-tone" className="input" value={config.businessProfile.tone} onChange={(e) => patch({ businessProfile: { ...config.businessProfile, tone: e.target.value as AgentConfig["businessProfile"]["tone"] } })}>
                <option value="friendly">Friendly</option>
                <option value="professional">Professional</option>
                <option value="concise">Concise</option>
              </select>
            </Field>
            <Field label="Language" htmlFor="agent-language">
              <input id="agent-language" className="input" value={config.businessProfile.language} onChange={(e) => patch({ businessProfile: { ...config.businessProfile, language: e.target.value } })} />
            </Field>
          </div>
          <Field label="Signature" htmlFor="agent-signature">
            <input id="agent-signature" className="input" value={config.businessProfile.signature} onChange={(e) => patch({ businessProfile: { ...config.businessProfile, signature: e.target.value } })} placeholder="— Team Cluvex" />
          </Field>
          <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
            FAQ answers live in the <button type="button" className="btn-ghost" style={{ fontSize: "0.72rem", padding: "0 0.3rem", color: "var(--accent-light)" }} onClick={() => onGoTab("knowledge")}>Knowledge tab →</button>
          </div>
        </div>
      ) : null}

      {step === 3 ? (
        <div>
          <div style={{ fontWeight: 800, color: "var(--text-primary)", marginBottom: "0.3rem" }}>Teach it your business</div>
          <div style={{ fontSize: "0.76rem", color: "var(--text-muted)", marginBottom: "0.8rem" }}>
            The agent may only answer from this knowledge — 10+ FAQs recommended (R8).
          </div>
          <KnowledgeTab config={config} patch={patch} />
          <div style={{ marginTop: "0.7rem" }}>
            <button type="button" className="btn-secondary" style={{ fontSize: "0.72rem" }} onClick={() => onGoTab("knowledge")}>
              Open full Knowledge tab →
            </button>
          </div>
        </div>
      ) : null}

      {step === 4 ? (
        <div>
          <div style={{ fontWeight: 800, color: "var(--text-primary)", marginBottom: "0.3rem" }}>Which channels can it use?</div>
          <div style={{ fontSize: "0.76rem", color: "var(--text-muted)", marginBottom: "0.8rem" }}>
            A channel with consent but disabled does nothing. The gate checks this every time.
          </div>
          <ChannelRow
            label={CHANNEL_LABEL.sms}
            enabled={config.channels.sms.enabled}
            onToggle={(v) => patch({ channels: { ...config.channels, sms: { ...config.channels.sms, enabled: v } } })}
            input={config.channels.sms.senderId}
            onInput={(v) => patch({ channels: { ...config.channels, sms: { ...config.channels.sms, senderId: v } } })}
            placeholder="Sender ID e.g. CLUVEX"
            id="agent-sms"
          />
          <ChannelRow
            label={CHANNEL_LABEL.call}
            enabled={config.channels.voice.enabled}
            onToggle={(v) => patch({ channels: { ...config.channels, voice: { ...config.channels.voice, enabled: v } } })}
            input={config.channels.voice.number}
            onInput={(v) => patch({ channels: { ...config.channels, voice: { ...config.channels.voice, number: v } } })}
            placeholder="Voice number e.g. +91 80 4000 1111"
            id="agent-call"
          />
          <ChannelRow
            label={CHANNEL_LABEL.email}
            enabled={config.channels.email.enabled}
            onToggle={(v) => patch({ channels: { ...config.channels, email: { ...config.channels.email, enabled: v } } })}
            input={config.channels.email.from}
            onInput={(v) => patch({ channels: { ...config.channels, email: { ...config.channels.email, from: v } } })}
            placeholder="From: sales@yourdomain.com"
            id="agent-email"
          />
          <div style={{ marginTop: "0.8rem", display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--text-label)" }}>Verify channels:</span>
            {(["sms", "call", "email"] as Channel[]).map((ch) => (
              <button
                key={ch}
                type="button"
                className="btn-secondary"
                style={{ fontSize: "0.7rem", padding: "0.3rem 0.6rem" }}
                onClick={() => {
                  const res = testSend(pipeline.id, ch);
                  toast(res.ok ? `Test ${ch.toUpperCase()} logged (sandbox — nothing left the building)` : res.error ?? "Failed", res.ok ? "success" : "error");
                }}
              >
                Test {ch}
              </button>
            ))}
            <button type="button" className="btn-ghost" style={{ fontSize: "0.7rem", padding: "0.3rem 0.5rem", color: "var(--accent-light)" }} onClick={() => onGoTab("channels")}>
              Connect & verify (DNS/A2P/disclosure) →
            </button>
          </div>
        </div>
      ) : null}

      {step === 6 ? (
        <div>
          <div style={{ fontWeight: 800, color: "var(--text-primary)", marginBottom: "0.6rem" }}>How free is the agent?</div>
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

          <div style={{ marginTop: "1rem", display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem" }}>
            <Field label="Quiet hours start" htmlFor="agent-quiet-start">
              <input id="agent-quiet-start" className="input" type="time" value={config.quietHours.start} onChange={(e) => patch({ quietHours: { ...config.quietHours, start: e.target.value } })} />
            </Field>
            <Field label="Quiet hours end" htmlFor="agent-quiet-end">
              <input id="agent-quiet-end" className="input" type="time" value={config.quietHours.end} onChange={(e) => patch({ quietHours: { ...config.quietHours, end: e.target.value } })} />
            </Field>
            <label style={{ gridColumn: "span 2", display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.76rem", color: "var(--text-secondary)", cursor: "pointer" }}>
              <input type="checkbox" checked={config.quietHours.enabled} onChange={(e) => patch({ quietHours: { ...config.quietHours, enabled: e.target.checked } })} />
              Enforce quiet hours (agent honestly reschedules outside the window)
            </label>
            <Field label="Max touches / lead" htmlFor="agent-max-touches">
              <input id="agent-max-touches" className="input" type="number" min={1} max={20} value={config.maxTouches} onChange={(e) => patch({ maxTouches: Math.max(1, Number(e.target.value) || 1) })} />
            </Field>
            <Field label="Daily SMS cap" htmlFor="agent-cap-sms">
              <input id="agent-cap-sms" className="input" type="number" min={0} value={config.dailyCaps.sms} onChange={(e) => patch({ dailyCaps: { ...config.dailyCaps, sms: Math.max(0, Number(e.target.value) || 0) } })} />
            </Field>
            <Field label="Daily call cap" htmlFor="agent-cap-call">
              <input id="agent-cap-call" className="input" type="number" min={0} value={config.dailyCaps.call} onChange={(e) => patch({ dailyCaps: { ...config.dailyCaps, call: Math.max(0, Number(e.target.value) || 0) } })} />
            </Field>
            <Field label="Daily email cap" htmlFor="agent-cap-email">
              <input id="agent-cap-email" className="input" type="number" min={0} value={config.dailyCaps.email} onChange={(e) => patch({ dailyCaps: { ...config.dailyCaps, email: Math.max(0, Number(e.target.value) || 0) } })} />
            </Field>
            <Field label="Max discount %" htmlFor="agent-max-discount" hint="Gate blocks deeper discounts than this.">
              <input id="agent-max-discount" className="input" type="number" min={0} max={90} value={config.maxDiscountPct} onChange={(e) => patch({ maxDiscountPct: Math.max(0, Number(e.target.value) || 0) })} />
            </Field>
            <Field label="Monthly budget (₹)" htmlFor="agent-budget" hint="Agent pauses itself when spend reaches this.">
              <input id="agent-budget" className="input" type="number" min={0} value={config.monthlyBudget} onChange={(e) => patch({ monthlyBudget: Math.max(0, Number(e.target.value) || 0) })} />
            </Field>
            <Field label="Handoff above (₹)" htmlFor="agent-handoff" hint="Deals over this go to a human.">
              <input id="agent-handoff" className="input" type="number" min={0} value={config.handoffAboveAmount} onChange={(e) => patch({ handoffAboveAmount: Math.max(0, Number(e.target.value) || 0) })} />
            </Field>
            <Field label="Price floor (₹)" htmlFor="agent-floor">
              <input id="agent-floor" className="input" type="number" min={0} value={config.priceFloor} onChange={(e) => patch({ priceFloor: Math.max(0, Number(e.target.value) || 0) })} />
            </Field>
          </div>

          <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", marginTop: "0.9rem" }}>
            <button type="button" className="btn-secondary" style={{ fontSize: "0.72rem" }} onClick={() => onGoTab("rules")}>
              Full rules: offers, banned claims, handoff →
            </button>
          </div>
        </div>
      ) : null}

      {step === 5 ? (
        <div>
          <div style={{ fontWeight: 800, color: "var(--text-primary)", marginBottom: "0.3rem" }}>Playbook & stages</div>
          <div style={{ fontSize: "0.76rem", color: "var(--text-muted)", marginBottom: "0.7rem" }}>
            Pick a template, then check where outcomes land (R11). Full step editing lives in the Goal & Playbook tab.
          </div>
          <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", marginBottom: "0.8rem" }}>
            {PLAYBOOK_TEMPLATES.map((tpl) => (
              <button
                key={tpl.key}
                type="button"
                id={`wizard-template-${tpl.key}`}
                className={`btn-${config.playbookTemplate === tpl.key ? "primary" : "secondary"}`}
                style={{ fontSize: "0.72rem", padding: "0.35rem 0.65rem" }}
                onClick={async () => {
                  const ok = await confirmDialog(`Load the “${tpl.name}” template? Current steps are replaced.`, {
                    title: "Replace playbook",
                    confirmLabel: "Load template",
                  });
                  if (!ok) return;
                  const newSteps: PlaybookStep[] = templateSteps(tpl.key).map((s, i) => ({
                    ...s,
                    id: `step_${config.id}_${tpl.key}_${i}`,
                    agentConfigId: config.id,
                  }));
                  upsertPlaybook(config.id, newSteps);
                  patch({ playbookTemplate: tpl.key });
                  toast(`Playbook replaced with “${tpl.name}”`, "success");
                }}
              >
                {tpl.name} · {templateSteps(tpl.key).length} steps
              </button>
            ))}
          </div>
          <StagesTab config={config} patch={patch} pipelineId={pipeline.id} />
          <div style={{ marginTop: "0.7rem" }}>
            <button type="button" className="btn-secondary" style={{ fontSize: "0.72rem" }} onClick={() => onGoTab("goal")}>
              Edit playbook steps in detail →
            </button>
          </div>
        </div>
      ) : null}

      {step === 7 ? (
        <div>
          <div style={{ fontWeight: 800, color: "var(--text-primary)", marginBottom: "0.3rem" }}>Launch</div>
          <div style={{ fontSize: "0.76rem", color: "var(--text-muted)", marginBottom: "0.8rem" }}>
            Publish an immutable version, run the test checklist, then Turn on — the launch dialog applies the CFG-12 pilot defaults.
          </div>
          <OverviewTab pipeline={pipeline} onFix={onGoTab} onOpenWizard={() => setStep(1)} />
          <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.9rem", flexWrap: "wrap" }}>
            <button type="button" className="btn-secondary" style={{ fontSize: "0.72rem" }} onClick={() => onGoTab("test")}>
              Run simulator & dry run (R13) →
            </button>
            <button type="button" className="btn-secondary" style={{ fontSize: "0.72rem" }} onClick={() => onGoTab("channels")}>
              Verify channels (R3–R6) →
            </button>
          </div>
        </div>
      ) : null}

      {/* wizard nav */}
      <div style={{ display: "flex", justifyContent: "space-between", marginTop: "1.4rem", borderTop: "1px solid var(--border)", paddingTop: "0.9rem" }}>
        <button type="button" className="btn-secondary" disabled={step === 1} style={{ opacity: step === 1 ? 0.4 : 1 }} onClick={() => setStep((s) => Math.max(1, s - 1))}>
          ← Back
        </button>
        <span style={{ fontSize: "0.72rem", color: "var(--text-muted)", alignSelf: "center" }}>Step {step} of {total} · autosaved</span>
        <button type="button" className="btn-primary" id="wizard-next" disabled={step === total} style={{ opacity: step === total ? 0.4 : 1 }} onClick={() => setStep((s) => Math.min(total, s + 1))}>
          Next →
        </button>
      </div>
    </div>
  );
}

function ChannelRow({
  label,
  enabled,
  onToggle,
  input,
  onInput,
  placeholder,
  id,
}: {
  label: string;
  enabled: boolean;
  onToggle: (v: boolean) => void;
  input: string;
  onInput: (v: string) => void;
  placeholder: string;
  id: string;
}) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: "0.6rem",
        border: "1px solid var(--border)",
        borderRadius: "var(--radius-md)",
        padding: "0.55rem 0.7rem",
        marginBottom: "0.5rem",
        background: "var(--bg-elevated)",
      }}
    >
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        id={`${id}-toggle`}
        aria-label={`Toggle ${label}`}
        onClick={() => onToggle(!enabled)}
        className={`toggle-track ${enabled ? "on" : ""}`}
        style={{ padding: 0, border: "none", cursor: "pointer" }}
      >
        <span className="toggle-knob" />
      </button>
      <span style={{ fontSize: "0.78rem", fontWeight: 700, color: "var(--text-primary)", minWidth: 44 }}>{label}</span>
      <input
        id={`${id}-identity`}
        className="input"
        value={input}
        onChange={(e) => onInput(e.target.value)}
        placeholder={placeholder}
        style={{ flex: 1, fontSize: "0.74rem", padding: "0.35rem 0.5rem" }}
      />
    </div>
  );
}

// ─── playbook editor ─────────────────────────────────────────────────────────

function PlaybookEditor({ config, patch }: { config: AgentConfig; patch: (p: Partial<AgentConfig>) => void }) {
  const db = useCrm();
  const steps = db.playbookSteps
    .filter((s) => s.agentConfigId === config.id)
    .sort((a, b) => a.order - b.order);
  const [confirmTemplate, setConfirmTemplate] = useState<PlaybookTemplateKey | null>(null);
  const issues = useMemo(() => validatePlaybook(steps, config), [steps, config]);
  const preview = useMemo(() => timingPreview(steps, config), [steps, config]);

  const reorder = (index: number, dir: -1 | 1) => {
    const j = index + dir;
    if (j < 0 || j >= steps.length) return;
    const next = steps.map((s) => ({ ...s }));
    const tmpOrder = next[index].order;
    next[index] = { ...next[index], order: next[j].order };
    next[j] = { ...next[j], order: tmpOrder };
    upsertPlaybook(config.id, next);
  };

  return (
    <div>
      <div style={{ fontWeight: 800, color: "var(--text-primary)", marginBottom: "0.3rem" }}>Playbook</div>
      <div style={{ fontSize: "0.76rem", color: "var(--text-muted)", marginBottom: "0.7rem" }}>
        The sequence the agent follows for each new lead. Conditions skip steps that don&apos;t apply.
      </div>

      <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", marginBottom: "0.9rem" }}>
        {PLAYBOOK_TEMPLATES.map((tpl) => (
          <button
            key={tpl.key}
            type="button"
            id={`playbook-template-${tpl.key}`}
            className="btn-secondary"
            style={{
              fontSize: "0.72rem",
              padding: "0.35rem 0.65rem",
              borderColor: config.playbookTemplate === tpl.key ? "var(--accent)" : undefined,
            }}
            onClick={() => setConfirmTemplate(tpl.key)}
          >
            {tpl.name} · {templateSteps(tpl.key).length} steps
          </button>
        ))}
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
        {steps.map((step, i) => (
          <div
            key={step.id}
            id={`playbook-step-${step.order}`}
            style={{
              border: `1px solid ${step.enabled ? "var(--border)" : "var(--border)"}`,
              borderRadius: "var(--radius-md)",
              padding: "0.6rem 0.7rem",
              background: step.enabled ? "var(--bg-elevated)" : "color-mix(in srgb, var(--white) 2%, transparent)",
              opacity: step.enabled ? 1 : 0.6,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
              <span className="badge badge-neutral" style={{ fontSize: "0.6rem" }}>
                {step.order + 1}
              </span>
              <input
                aria-label="Step label"
                className="input"
                value={step.label}
                onChange={(e) => updatePlaybookStep(step.id, { label: e.target.value })}
                style={{ flex: 1, minWidth: 130, fontSize: "0.76rem", padding: "0.3rem 0.45rem", fontWeight: 700 }}
              />
              <select
                aria-label="Step channel"
                className="input"
                value={step.channel}
                onChange={(e) => updatePlaybookStep(step.id, { channel: e.target.value as PlaybookChannel })}
                style={{ fontSize: "0.7rem", width: 88, padding: "0.3rem 0.35rem" }}
              >
                <option value="sms">SMS</option>
                <option value="call">Call</option>
                <option value="email">Email</option>
                <option value="wait">Wait</option>
                <option value="task">Task</option>
              </select>
              <input
                aria-label="Delay minutes"
                className="input"
                type="number"
                min={0}
                value={Math.round(step.delaySeconds / 60)}
                onChange={(e) => updatePlaybookStep(step.id, { delaySeconds: Math.max(0, Number(e.target.value) || 0) * 60 })}
                style={{ fontSize: "0.7rem", width: 64, padding: "0.3rem 0.35rem" }}
                title="Delay in minutes after the previous step"
              />
              <span style={{ fontSize: "0.64rem", color: "var(--text-muted)" }}>min</span>
              <select
                aria-label="Step condition"
                className="input"
                value={step.condition}
                onChange={(e) => updatePlaybookStep(step.id, { condition: e.target.value as typeof step.condition })}
                style={{ fontSize: "0.7rem", width: 96, padding: "0.3rem 0.35rem" }}
              >
                <option value="always">always</option>
                <option value="verified">if verified</option>
                <option value="unverified">if unverified</option>
                <option value="no_reply">if no reply</option>
              </select>
              <input
                type="checkbox"
                aria-label="Step enabled"
                checked={step.enabled}
                onChange={(e) => updatePlaybookStep(step.id, { enabled: e.target.checked })}
                title="Enabled"
              />
              <button type="button" className="btn-ghost" aria-label="Move step up" disabled={i === 0} style={{ fontSize: "0.75rem", padding: "0.15rem 0.35rem", opacity: i === 0 ? 0.35 : 1 }} onClick={() => reorder(i, -1)}>
                ↑
              </button>
              <button type="button" className="btn-ghost" aria-label="Move step down" disabled={i === steps.length - 1} style={{ fontSize: "0.75rem", padding: "0.15rem 0.35rem", opacity: i === steps.length - 1 ? 0.35 : 1 }} onClick={() => reorder(i, 1)}>
                ↓
              </button>
              <button
                type="button"
                className="btn-ghost"
                aria-label="Delete step"
                style={{ fontSize: "0.75rem", padding: "0.15rem 0.35rem", color: "var(--rose-500)" }}
                onClick={() => {
                  const rest = steps.filter((s) => s.id !== step.id).map((s, idx) => ({ ...s, order: idx }));
                  upsertPlaybook(config.id, rest);
                }}
              >
                🗑
              </button>
            </div>
            {step.channel === "sms" || step.channel === "email" ? (
              <textarea
                aria-label="Message body"
                className="input"
                rows={2}
                value={step.body}
                onChange={(e) => updatePlaybookStep(step.id, { body: e.target.value })}
                placeholder="Message body — variables: {first_name} {business} {offer} {link} {faq} {signature}"
                style={{ fontSize: "0.72rem", marginTop: "0.45rem", width: "100%", fontFamily: "var(--font-mono)" }}
              />
            ) : null}
            {issues
              .filter((is) => is.stepId === step.id)
              .map((is, k) => (
                <div
                  key={k}
                  id={`playbook-issue-${step.order}-${k}`}
                  style={{
                    fontSize: "0.66rem",
                    marginTop: "0.35rem",
                    color: is.severity === "blocker" ? "var(--rose-500)" : "var(--amber-500)",
                    display: "flex",
                    gap: "0.3rem",
                    alignItems: "baseline",
                  }}
                >
                  <span>{is.severity === "blocker" ? "⛔" : "⚠"}</span>
                  <span>{is.message}</span>
                </div>
              ))}
          </div>
        ))}
        <button
          type="button"
          className="btn-ghost"
          id="playbook-add-step"
          style={{ border: "1px dashed var(--border)", borderRadius: "var(--radius-md)", fontSize: "0.74rem", color: "var(--text-muted)" }}
          onClick={() => {
            const maxOrder = steps.length ? steps[steps.length - 1].order : -1;
            upsertPlaybook(config.id, [
              ...steps,
              {
                id: `step_${Date.now()}`,
                agentConfigId: config.id,
                order: maxOrder + 1,
                channel: "sms",
                label: "New step",
                delaySeconds: 600,
                body: "Hi {first_name}, quick follow-up from {business}.",
                condition: "always",
                enabled: true,
              },
            ]);
          }}
        >
          + Add step
        </button>
      </div>

      {/* validation summary (A4) */}
      <div style={{ marginTop: "1rem", border: `1px solid ${issues.some((i) => i.severity === "blocker") ? "color-mix(in srgb, var(--rose-500) 40%, transparent)" : issues.length ? "color-mix(in srgb, var(--amber-500) 40%, transparent)" : "color-mix(in srgb, var(--emerald-500) 35%, transparent)"}`, background: issues.some((i) => i.severity === "blocker") ? "color-mix(in srgb, var(--rose-500) 6%, transparent)" : issues.length ? "color-mix(in srgb, var(--amber-500) 6%, transparent)" : "color-mix(in srgb, var(--emerald-500) 6%, transparent)", borderRadius: "var(--radius-md)", padding: "0.6rem 0.7rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", marginBottom: "0.3rem" }}>
          <span style={{ fontSize: "0.66rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase" }}>Playbook validation</span>
          <span className={`badge ${issues.some((i) => i.severity === "blocker") ? "badge-danger" : issues.length ? "badge-warning" : "badge-success"}`} style={{ fontSize: "0.56rem" }}>
            {issues.length === 0 ? "all steps pass" : `${issues.length} issue${issues.length === 1 ? "" : "s"}`}
          </span>
        </div>
        {issues.length === 0 ? (
          <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>
            Bodies, banned claims, opt-out wording, tool dependencies and delays all check out.
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
            {issues.map((is, k) => (
              <div key={k} style={{ fontSize: "0.68rem", color: is.severity === "blocker" ? "var(--rose-500)" : "var(--amber-500)" }}>
                Step {is.order + 1} · {is.message}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* quiet-hours / timezone preview (A4) */}
      <div style={{ marginTop: "0.7rem", border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.6rem 0.7rem", background: "var(--bg-elevated)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", marginBottom: "0.4rem", flexWrap: "wrap" }}>
          <span style={{ fontSize: "0.66rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase" }}>Timing preview</span>
          <span style={{ fontSize: "0.64rem", color: "var(--text-muted)" }}>
            {config.speed === "fast" ? "fast demo timing (delays ÷ 60) · " : "real timing · "}
            quiet hours {config.quietHours.enabled ? `${config.quietHours.start}–${config.quietHours.end}` : "off"}
          </span>
          <div style={{ flex: 1 }} />
          <span className={`badge ${config.quietHours.enabled ? "badge-warning" : "badge-neutral"}`} style={{ fontSize: "0.56rem" }}>
            {config.quietHours.enabled ? "local timezone" : "no window"}
          </span>
        </div>
        {preview.length === 0 ? (
          <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>No enabled steps.</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "0.2rem" }}>
            {preview.slice(0, 8).map((row) => (
              <div key={row.order} style={{ display: "flex", gap: "0.5rem", alignItems: "baseline", fontSize: "0.7rem", flexWrap: "wrap" }}>
                <span style={{ color: "var(--text-muted)", minWidth: 46 }}>#{row.order + 1}</span>
                <span style={{ color: "var(--text-primary)", fontWeight: 700, minWidth: 90, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{row.label}</span>
                <span className="badge badge-neutral" style={{ fontSize: "0.54rem" }}>{row.channel}</span>
                <span style={{ color: "var(--text-secondary)" }}>{row.raw.toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit" })}</span>
                {row.shifted ? (
                  <>
                    <span style={{ color: "var(--text-muted)" }}>→</span>
                    <span style={{ color: "var(--amber-500)" }}>
                      {row.effective.toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit" })} (quiet hours)
                    </span>
                  </>
                ) : (
                  <span style={{ color: "var(--emerald-500)" }}>✓ inside window</span>
                )}
              </div>
            ))}
            {preview.length > 8 ? <div style={{ fontSize: "0.64rem", color: "var(--text-muted)" }}>…and {preview.length - 8} more steps</div> : null}
          </div>
        )}
      </div>

      {confirmTemplate ? (() => {
        const def = PLAYBOOK_TEMPLATES.find((t) => t.key === confirmTemplate)!;
        return (
        <Modal
          title={`Load “${def.name}” template?`}
          subtitle={def.desc}
          onClose={() => setConfirmTemplate(null)}
          width={430}
          id="playbook-template-confirm"
          footer={
            <>
              <button type="button" className="btn-secondary" onClick={() => setConfirmTemplate(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary"
                id="playbook-template-apply"
                onClick={() => {
                  const steps: PlaybookStep[] = templateSteps(confirmTemplate).map((s, i) => ({
                    ...s,
                    id: `step_${config.id}_${confirmTemplate}_${i}`,
                    agentConfigId: config.id,
                  }));
                  upsertPlaybook(config.id, steps);
                  patch({ playbookTemplate: confirmTemplate });
                  toast(`Playbook replaced with “${def.name}”`, "success");
                  setConfirmTemplate(null);
                }}
              >
                Replace playbook
              </button>
            </>
          }
        >
          <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)", lineHeight: 1.6 }}>
            Your current steps are replaced. You can edit every step afterwards.
          </div>
        </Modal>
        );
      })() : null}
    </div>
  );
}

// ─── approvals ───────────────────────────────────────────────────────────────

function ApprovalsInbox({ pipelineId }: { pipelineId: string }) {
  const db = useCrm();
  const approvals = pendingApprovals(pipelineId);
  const [editing, setEditing] = useState<string | null>(null);
  const [editedBody, setEditedBody] = useState("");
  const [rejectReason, setRejectReason] = useState("");

  if (approvals.length === 0) {
    return (
      <div style={{ textAlign: "center", padding: "3rem 1rem" }}>
        <div style={{ fontSize: "1.8rem", marginBottom: "0.4rem" }}>✅</div>
        <div style={{ fontWeight: 800, color: "var(--text-primary)" }}>Inbox zero</div>
        <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginTop: "0.3rem" }}>
          No pending approvals. With autonomy L0 the agent will queue every message here first.
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.7rem" }}>
      <div style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>
        {approvals.length} action{approvals.length === 1 ? "" : "s"} waiting. Approve sends it, edit lets you rewrite before sending.
      </div>
      {approvals.map((a) => {
        const action = db.actions.find((x) => x.id === a.agentActionId);
        const lead = db.leads.find((l) => l.id === a.leadId);
        if (!action) return null;
        return (
          <div
            key={a.id}
            id={`approval-${a.id}`}
            style={{
              border: "1px solid color-mix(in srgb, var(--amber-500) 40%, transparent)",
              background: "color-mix(in srgb, var(--amber-500) 6%, transparent)",
              borderRadius: "var(--radius-md)",
              padding: "0.7rem 0.8rem",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap", marginBottom: "0.4rem" }}>
              <span className="badge badge-warning" style={{ fontSize: "0.58rem" }}>
                {action.channel ?? action.actionType}
              </span>
              <span style={{ fontSize: "0.8rem", fontWeight: 800, color: "var(--text-primary)" }}>{lead?.name ?? "Lead"}</span>
              <span style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>{lead?.phone || lead?.email}</span>
              <div style={{ flex: 1 }} />
              <span style={{ fontSize: "0.64rem", color: "var(--text-muted)" }}>{timeAgo(a.createdAt)}</span>
            </div>
            <div
              style={{
                fontSize: "0.74rem",
                color: "var(--text-secondary)",
                whiteSpace: "pre-wrap",
                border: "1px solid var(--border)",
                borderRadius: "var(--radius-sm, 6px)",
                padding: "0.5rem 0.6rem",
                background: "var(--bg-elevated)",
                marginBottom: "0.4rem",
              }}
            >
              {action.payload.body}
            </div>
            {action.policyReason ? (
              <div style={{ fontSize: "0.66rem", color: "var(--amber-500)", marginBottom: "0.4rem" }}>
                Policy: {action.policyReason}
              </div>
            ) : null}

            {editing === a.id ? (
              <div style={{ marginBottom: "0.4rem" }}>
                <textarea
                  className="input"
                  rows={3}
                  value={editedBody}
                  onChange={(e) => setEditedBody(e.target.value)}
                  style={{ fontSize: "0.74rem", width: "100%" }}
                  autoFocus
                />
              </div>
            ) : null}

            <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", alignItems: "center" }}>
              <button
                type="button"
                className="btn-primary"
                style={{ fontSize: "0.72rem", padding: "0.35rem 0.8rem" }}
                onClick={() => {
                  const res = decideApproval(a.id, "approve", editing === a.id ? editedBody : undefined);
                  toast(res.ok ? "Approved & queued" : res.error ?? "Failed", res.ok ? "success" : "error");
                  setEditing(null);
                }}
              >
                Approve
              </button>
              <button
                type="button"
                className="btn-secondary"
                style={{ fontSize: "0.72rem", padding: "0.35rem 0.8rem" }}
                onClick={() => {
                  if (editing === a.id) {
                    setEditing(null);
                    return;
                  }
                  setEditing(a.id);
                  setEditedBody(action.payload.body ?? "");
                }}
              >
                {editing === a.id ? "Cancel edit" : "Edit first"}
              </button>
              <input
                className="input"
                placeholder="Reject reason (optional)"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                style={{ flex: 1, minWidth: 130, fontSize: "0.7rem", padding: "0.35rem 0.5rem" }}
              />
              <button
                type="button"
                className="btn-ghost"
                style={{ fontSize: "0.72rem", color: "var(--rose-500)" }}
                onClick={() => {
                  const res = decideApproval(a.id, "reject", undefined, rejectReason || undefined);
                  toast(res.ok ? "Rejected" : res.error ?? "Failed", res.ok ? "warn" : "error");
                  setRejectReason("");
                }}
              >
                Reject
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ─── knowledge ───────────────────────────────────────────────────────────────

function KnowledgeTab({ config, patch }: { config: AgentConfig; patch: (p: Partial<AgentConfig>) => void }) {
  const db = useCrm();
  const faq = config.businessProfile.faq;
  const setFaq = (next: typeof faq) => patch({ businessProfile: { ...config.businessProfile, faq: next } });
  const sources = db.knowledge.filter((k) => k.agentConfigId === config.id).sort((a, b) => b.updatedAt - a.updatedAt);
  const [url, setUrl] = useState("");
  const [pasteText, setPasteText] = useState("");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<KnowledgeAnswer | null>(null);

  /** §13 — answer strictly from retrieved passages (FAQ + indexed sources) with citations. */
  const ask = () => {
    const q = question.trim();
    if (!q) {
      toast("Type a question first", "warn");
      return;
    }
    setAnswer(answerWithCitations(config, sources, q, 4));
  };

  return (
    <div>
      <div style={{ fontWeight: 800, color: "var(--text-primary)", marginBottom: "0.3rem" }}>Knowledge</div>
      <div style={{ fontSize: "0.76rem", color: "var(--text-muted)", marginBottom: "0.8rem" }}>
        The agent may only use these answers when a lead asks something (<code>{`{faq}`}</code> variable in playbook steps).
      </div>

      <Field label="Links the agent can share" htmlFor="agent-links" hint="Payment link, booking page, brochure…">
        <input id="agent-links" className="input" value={config.businessProfile.links} onChange={(e) => patch({ businessProfile: { ...config.businessProfile, links: e.target.value } })} placeholder="https://…" />
      </Field>

      {/* §4.3 step 3 — ingest URLs & docs */}
      <div style={{ marginTop: "0.9rem" }}>
        <div style={{ fontSize: "0.66rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase", marginBottom: "0.4rem" }}>
          Knowledge sources ({sources.length})
        </div>
        <div style={{ display: "flex", gap: "0.4rem", marginBottom: "0.5rem", flexWrap: "wrap" }}>
          <input
            id="kb-url-input"
            className="input"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://yourdomain.com/pricing"
            style={{ flex: 1, minWidth: 180, fontSize: "0.74rem" }}
          />
          <button
            type="button"
            className="btn-secondary"
            id="kb-url-add"
            style={{ fontSize: "0.72rem" }}
            onClick={() => {
              if (!/^https?:\/\/\S+\.\S+/.test(url.trim())) {
                toast("Enter a full URL (https://…)", "warn");
                return;
              }
              addKnowledgeSource(config.id, "url", url.trim());
              setUrl("");
              toast("URL queued for indexing", "success");
            }}
          >
            + Index URL
          </button>
          <label className="btn-secondary" id="kb-doc-upload" style={{ fontSize: "0.72rem", padding: "0.4rem 0.7rem", cursor: "pointer" }}>
            ↑ Upload doc
            <input
              type="file"
              accept=".pdf,.doc,.docx,.txt,.md,.csv"
              style={{ display: "none" }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  // Text files are extracted in the browser; binary docs are indexed by title in this build.
                  if (/\.(txt|md|csv)$/i.test(file.name)) {
                    const reader = new FileReader();
                    reader.onload = () => addKnowledgeSource(config.id, "file", file.name, String(reader.result ?? ""));
                    reader.readAsText(file);
                  } else {
                    addKnowledgeSource(config.id, "file", file.name);
                  }
                }
                e.target.value = "";
              }}
            />
          </label>
        </div>
        <textarea
          id="kb-paste-text"
          className="input"
          rows={3}
          value={pasteText}
          onChange={(e) => setPasteText(e.target.value)}
          placeholder="Paste text to index (pricing, terms, offers) — text is chunked into short passages"
          style={{ fontSize: "0.72rem", width: "100%", marginBottom: "0.4rem" }}
        />
        <button
          type="button"
          className="btn-secondary"
          id="kb-paste-add"
          style={{ fontSize: "0.72rem", marginBottom: "0.5rem" }}
          onClick={() => {
            const text = pasteText.trim();
            if (text.length < 20) {
              toast("Paste at least a sentence or two of text", "warn");
              return;
            }
            addKnowledgeSource(config.id, "text", text.split(/\s+/).slice(0, 8).join(" "), text);
            setPasteText("");
            toast("Text queued for indexing", "success");
          }}
        >
          + Index pasted text
        </button>
        {sources.length === 0 ? (
          <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", border: "1px dashed var(--border)", borderRadius: "var(--radius-md)", padding: "0.5rem" }}>
            No sources yet — FAQs below are the minimum (R8 recommends 10+ FAQs or 3 sources).
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "0.3rem" }}>
            {sources.map((s) => (
              <div key={s.id} id={`kb-source-${s.id}`} style={{ display: "flex", gap: "0.5rem", alignItems: "center", border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.4rem 0.5rem", background: "var(--bg-elevated)", fontSize: "0.72rem" }}>
                <span style={{ fontSize: "0.7rem" }}>{s.type === "url" ? "🔗" : s.type === "file" ? "📄" : "📝"}</span>
                <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "var(--text-primary)" }}>{s.title}</span>
                {s.status === "ready" && s.chunkCount > 0 ? (
                  <span className="badge badge-neutral" style={{ fontSize: "0.55rem" }}>{s.chunkCount} chunk{s.chunkCount === 1 ? "" : "s"}</span>
                ) : null}
                <span className={`badge ${s.status === "ready" ? "badge-success" : s.status === "failed" ? "badge-danger" : "badge-warning"}`} style={{ fontSize: "0.55rem" }}>
                  {s.status}
                </span>
                <button
                  type="button"
                  className="btn-ghost"
                  aria-label="Remove source"
                  style={{ color: "var(--rose-500)", padding: "0.1rem 0.35rem" }}
                  onClick={() => removeKnowledgeSource(s.id)}
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div style={{ display: "flex", alignItems: "center", margin: "1rem 0 0.4rem" }}>
        <span style={{ fontSize: "0.66rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase" }}>FAQ</span>
        <div style={{ flex: 1 }} />
        <span className="badge badge-success" style={{ fontSize: "0.56rem" }}>
          ready
        </span>
      </div>

      {faq.map((f, i) => (
        <div
          key={i}
          style={{
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-md)",
            padding: "0.55rem 0.65rem",
            marginBottom: "0.5rem",
            background: "var(--bg-elevated)",
          }}
        >
          <div style={{ display: "flex", gap: "0.4rem" }}>
            <input
              className="input"
              value={f.q}
              placeholder="Question"
              onChange={(e) => setFaq(faq.map((x, j) => (j === i ? { ...x, q: e.target.value } : x)))}
              style={{ fontSize: "0.74rem", fontWeight: 700, marginBottom: "0.35rem" }}
            />
            <button
              type="button"
              className="btn-ghost"
              aria-label="Delete FAQ"
              style={{ color: "var(--rose-500)", padding: "0.2rem 0.45rem" }}
              onClick={() => setFaq(faq.filter((_, j) => j !== i))}
            >
              ✕
            </button>
          </div>
          <textarea
            className="input"
            rows={2}
            value={f.a}
            placeholder="Answer"
            onChange={(e) => setFaq(faq.map((x, j) => (j === i ? { ...x, a: e.target.value } : x)))}
            style={{ fontSize: "0.74rem", width: "100%" }}
          />
        </div>
      ))}
      <button
        type="button"
        className="btn-secondary"
        id="faq-add"
        style={{ fontSize: "0.74rem" }}
        onClick={() => setFaq([...faq, { q: "", a: "" }])}
      >
        + Add FAQ
      </button>

      {/* §4.3 step 3 — ask a test question */}
      <div style={{ marginTop: "1rem", border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.65rem 0.7rem", background: "var(--bg-elevated)" }}>
        <div style={{ fontSize: "0.66rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase", marginBottom: "0.4rem" }}>
          Ask a test question
        </div>
        <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
          <input
            id="kb-ask-input"
            className="input"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") ask();
            }}
            placeholder="e.g. How much does the workshop cost?"
            style={{ flex: 1, minWidth: 170, fontSize: "0.74rem" }}
          />
          <button type="button" className="btn-primary" id="kb-ask-run" style={{ fontSize: "0.72rem" }} onClick={ask}>
            Ask
          </button>
        </div>
        {answer ? (
          <div
            id="kb-ask-result"
            style={{
              marginTop: "0.5rem",
              border: `1px solid ${answer.grounded ? "color-mix(in srgb, var(--emerald-500) 40%, transparent)" : "color-mix(in srgb, var(--amber-500) 40%, transparent)"}`,
              background: answer.grounded ? "color-mix(in srgb, var(--emerald-500) 7%, transparent)" : "color-mix(in srgb, var(--amber-500) 7%, transparent)",
              borderRadius: "var(--radius-md)",
              padding: "0.5rem 0.6rem",
              fontSize: "0.74rem",
              color: "var(--text-secondary)",
            }}
          >
            {answer.grounded ? (
              <>
                <div style={{ color: "var(--text-primary)", marginBottom: "0.2rem" }}>{answer.answer}</div>
                <div style={{ fontSize: "0.64rem", color: "var(--text-muted)" }}>
                  Cited:{" "}
                  {answer.hits.map((h, i) => (
                    <span key={`${h.sourceId}-${i}`} className="badge badge-neutral" style={{ fontSize: "0.55rem", marginRight: "0.25rem" }} title={h.passage.slice(0, 120)}>
                      {h.sourceLabel} · {Math.round(h.score * 100)}%
                    </span>
                  ))}
                  · {sources.filter((s) => s.status === "ready").length} indexed source(s)
                </div>
              </>
            ) : (
              <>
                Nothing relevant found in the FAQ or indexed sources — the agent will hand off to a human instead of guessing (§13).
                {answer.hits.length ? ` Closest passage scored ${Math.round(answer.hits[0].score * 100)}% (below the grounding threshold).` : ""}
              </>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}

// ─── insights ────────────────────────────────────────────────────────────────

function InsightsTab({ pipelineId }: { pipelineId: string }) {
  const db = useCrm();
  const stats = pipelineStats(pipelineId);
  const actions = useMemo(
    () => [...actionsForPipeline(pipelineId)].sort((a, b) => b.at - a.at).slice(0, 15),
    [db, pipelineId],
  );
  const spend = monthSpend(pipelineId);
  const leads = db.leads.filter((l) => l.pipelineId === pipelineId);
  const contacted = leads.filter((l) => l.lastContactedAt);
  const speedAvg = contacted.length
    ? Math.round(contacted.reduce((sum, l) => sum + (l.lastContactedAt! - l.createdAt), 0) / contacted.length / 1000)
    : null;
  const pct = (n: number) => (stats.total ? Math.round((n / stats.total) * 100) : 0);
  const lanes = db.lanes.filter((l) => l.pipelineId === pipelineId).sort((a, b) => a.sortOrder - b.sortOrder);
  const maxLane = Math.max(1, ...lanes.map((l) => stats.byLane[l.id] ?? 0));

  const kpis: { label: string; value: string; hint?: string }[] = [
    { label: "Speed to lead", value: speedAvg !== null ? `${speedAvg}s` : "—", hint: "avg first contact after capture" },
    { label: "Contacted", value: `${pct(contacted.length)}%`, hint: `${contacted.length}/${stats.total}` },
    { label: "Verified", value: `${pct(stats.verified)}%`, hint: `${stats.verified} leads` },
    { label: "Win rate", value: `${pct(stats.won)}%`, hint: `${stats.won} won · ${fmtMoney(stats.wonAmount)}` },
    { label: "Opt-outs", value: String(stats.optOuts), hint: "STOP / withdraw" },
    { label: "Blocked by gate", value: String(stats.blockedActions), hint: "policy refusals" },
    { label: "Spend this month", value: fmtMoney(spend), hint: "unit costs from ledger" },
    { label: "Pending approvals", value: String(stats.pendingApprovals), hint: "waiting on you" },
  ];

  return (
    <div>
      <div style={{ fontWeight: 800, color: "var(--text-primary)", marginBottom: "0.7rem" }}>Insights</div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(135px, 1fr))", gap: "0.5rem", marginBottom: "1.1rem" }}>
        {kpis.map((k) => (
          <div key={k.label} style={{ border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.6rem 0.7rem", background: "var(--bg-elevated)" }}>
            <div style={{ fontSize: "0.62rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase", letterSpacing: "0.05em" }}>{k.label}</div>
            <div style={{ fontSize: "1.15rem", fontWeight: 800, color: "var(--text-primary)", marginTop: "0.15rem" }}>{k.value}</div>
            {k.hint ? <div style={{ fontSize: "0.62rem", color: "var(--text-muted)", marginTop: "0.1rem" }}>{k.hint}</div> : null}
          </div>
        ))}
      </div>

      {/* stage funnel */}
      <div style={{ border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.7rem 0.8rem", marginBottom: "1rem", background: "var(--bg-elevated)" }}>
        <div style={{ fontSize: "0.64rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase", marginBottom: "0.5rem" }}>
          Stage funnel
        </div>
        {lanes.map((l) => {
          const n = stats.byLane[l.id] ?? 0;
          return (
            <div key={l.id} style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.3rem" }}>
              <span style={{ fontSize: "0.7rem", color: "var(--text-secondary)", width: 110, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{l.name}</span>
              <div style={{ flex: 1, height: 14, background: "color-mix(in srgb, var(--white) 5%, transparent)", borderRadius: "var(--radius-pill)", overflow: "hidden" }}>
                <div style={{ width: `${(n / maxLane) * 100}%`, minWidth: n ? 4 : 0, height: "100%", background: l.color, opacity: 0.85 }} />
              </div>
              <span style={{ fontSize: "0.68rem", color: "var(--text-muted)", width: 26, textAlign: "right" }}>{n}</span>
            </div>
          );
        })}
      </div>

      {/* recent actions */}
      <div style={{ border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.7rem 0.8rem", background: "var(--bg-elevated)" }}>
        <div style={{ fontSize: "0.64rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase", marginBottom: "0.5rem" }}>
          Recent agent actions
        </div>
        {actions.length === 0 ? (
          <div style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>No actions yet — turn the agent on and capture a lead.</div>
        ) : (
          actions.map((a) => {
            const lead = db.leads.find((l) => l.id === a.leadId);
            const color =
              a.policyDecision === "allowed" ? "var(--green-500)" : a.policyDecision === "needs_approval" ? "var(--amber-500)" : "var(--rose-500)";
            return (
              <div key={a.id} style={{ display: "flex", gap: "0.5rem", alignItems: "baseline", marginBottom: "0.35rem", fontSize: "0.7rem" }}>
                <span style={{ color: "var(--text-muted)", width: 54, flexShrink: 0 }}>{timeAgo(a.at)}</span>
                <span style={{ color, fontWeight: 800, width: 74, flexShrink: 0, fontSize: "0.64rem", textTransform: "uppercase" }}>
                  {a.policyDecision}
                </span>
                <span style={{ color: "var(--text-primary)", fontWeight: 600 }}>{lead?.name || "test"}</span>
                <span style={{ color: "var(--text-muted)" }}>
                  {a.actionType} {a.policyReason ? `· ${a.policyReason}` : ""} {a.cost ? `· ${fmtMoney(a.cost)}` : ""}
                </span>
              </div>
            );
          })
        )}
      </div>
      <span hidden data-agent-config-id={agentConfigOf(pipelineId)?.id ?? ""} />
    </div>
  );
}
