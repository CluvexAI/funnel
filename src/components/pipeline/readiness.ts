// Readiness engine (R1–R17) + lifecycle + lead-level stop reasons.
// Spec: cluvex-ai-agent-configuration-implementation-plan.md §4.2, §6, §9;
// cluvex-voice-ai-configuration-implementation-plan.md §7/§22 (R17).

import { getFunnelsRaw, subscribeFunnels } from "@/components/funnel/storage";
import {
  consentOf,
  getCrm,
  isSuppressed,
  monthSpend,
  normalizeAgentConfig,
} from "./store";
import { enabledLanguages, languageLabel } from "./voice-adapters";
import type {
  AgentConfig,
  AgentLifecycle,
  Channel,
  CrmDb,
  CrmLead,
  PlaybookStep,
  ReadinessCheck,
  StopReasonCode,
} from "./types";

// ─── Playbook helpers ────────────────────────────────────────────────────────

export function activePlaybookSteps(db: CrmDb, agentConfigId: string): PlaybookStep[] {
  return db.playbookSteps
    .filter((s) => s.agentConfigId === agentConfigId && s.enabled)
    .sort((a, b) => a.order - b.order);
}

function stepChannel(step: PlaybookStep | undefined): Channel | null {
  if (!step) return null;
  return step.channel === "sms" || step.channel === "call" || step.channel === "email" ? step.channel : null;
}

// ─── Funnel consent scan (R2) ────────────────────────────────────────────────

function funnelConsentScan(pipelineId: string): { hasLinkedPage: boolean; consentOnPages: boolean; pageKey: string | null } {
  let hasLinkedPage = false;
  let consentOnPages = false;
  let pageKey: string | null = null;
  try {
    const raw = typeof window !== "undefined" ? getFunnelsRaw() : null;
    if (raw) {
      const funnels = JSON.parse(raw) as Record<string, Record<string, unknown>>;
      for (const [key, page] of Object.entries(funnels)) {
        if (page && typeof page === "object" && page.pipelineId === pipelineId) {
          hasLinkedPage = true;
          if (page.formConsentEnabled !== false) consentOnPages = true;
          // Deep link target for the consent control: prefer the canonical lead-magnet id over its slug.
          if (!pageKey || /^lm\d+$/.test(key)) pageKey = key;
        }
      }
    }
  } catch {
    /* ignore malformed funnels */
  }
  return { hasLinkedPage, consentOnPages, pageKey };
}

/** R2 deep link — the lead-magnet page feeding this pipeline, keyed in the funnel store. */
export function linkedFunnelPageKey(pipelineId: string): string | null {
  return funnelConsentScan(pipelineId).pageKey;
}

// ─── R1–R16 ──────────────────────────────────────────────────────────────────

/** §6 — results are cached for 60 s and recomputed on config change / provider events. */
const READINESS_TTL_MS = 60_000;
const readinessCache = new Map<string, { at: number; checks: ReadinessCheck[] }>();

if (typeof window !== "undefined") {
  const invalidate = () => readinessCache.clear();
  // CRM edits (config, playbook, stages) and funnel/consent edits both invalidate.
  window.addEventListener("cluvex:crm-updated", invalidate);
  window.addEventListener("cluvex:funnels-updated", invalidate);
  window.addEventListener("cluvex:leads-updated", invalidate);
  subscribeFunnels(invalidate); // saved pages changed on another tab / device
}

export function invalidateReadinessCache(): void {
  readinessCache.clear();
}

export function runReadiness(pipelineId: string): ReadinessCheck[] {
  const hit = readinessCache.get(pipelineId);
  if (hit && Date.now() - hit.at < READINESS_TTL_MS) return hit.checks;
  const checks = computeReadiness(pipelineId);
  readinessCache.set(pipelineId, { at: Date.now(), checks });
  return checks;
}

function computeReadiness(pipelineId: string): ReadinessCheck[] {
  const db = getCrm();
  const rawCfg = db.agentConfigs.find((c) => c.pipelineId === pipelineId);
  const config = rawCfg ? normalizeAgentConfig(rawCfg) : null;
  const lanes = db.lanes.filter((l) => l.pipelineId === pipelineId);
  const checks: ReadinessCheck[] = [];
  const add = (c: ReadinessCheck) => checks.push(c);

  // R1 — intake & terminal stages exist
  const hasWon = lanes.some((l) => l.stageKind === "won");
  const hasLost = lanes.some((l) => l.stageKind === "lost");
  add(
    lanes.length === 0 || !hasWon || !hasLost
      ? {
          id: "R1",
          severity: "blocker",
          status: "fail",
          message: "Intake & terminal stages (Won / Lost) must exist",
          detail: !hasWon && !hasLost ? "Won and Lost stages are missing." : !hasWon ? "Won stage missing." : "Lost stage missing.",
          fix: "stages",
        }
      : { id: "R1", severity: "blocker", status: "pass", message: "Intake & terminal stages exist" },
  );

  // R2 — consent capture on linked pages
  const scan = funnelConsentScan(pipelineId);
  add(
    scan.hasLinkedPage && !scan.consentOnPages
      ? {
          id: "R2",
          severity: "blocker",
          status: "fail",
          message: "Linked page has no consent control",
          detail: "Enable consent in Lead Magnet → Form fields.",
          fix: "knowledge",
        }
      : {
          id: "R2",
          severity: "blocker",
          status: "pass",
          message: "Consent capture configured",
          detail: scan.hasLinkedPage ? "Consent checkbox live on linked page." : "No linked page yet — nothing to block.",
        },
  );

  if (!config) {
    const pending: ReadinessCheck[] = ["R3", "R4", "R5", "R6", "R7", "R8", "R9", "R10", "R11", "R12", "R13", "R14", "R15", "R16"].map((id) => ({
      id: id as ReadinessCheck["id"],
      severity: "blocker",
      status: "pending",
      message: "Waiting for agent configuration",
      fix: "setup",
    }));
    return [...checks, ...pending];
  }

  const enabledChannels = (["sms", "voice", "email"] as const).filter((k) => config.channels[k].enabled);
  const activeStatuses = new Set(["verified", "active"]);

  // R3 — at least one channel connected & verified
  const anyVerified = enabledChannels.some((k) => activeStatuses.has(config.channelStatus[k]));
  const pendingChannel = enabledChannels.some((k) => ["connecting", "pending_verification"].includes(config.channelStatus[k]));
  add(
    enabledChannels.length === 0
      ? { id: "R3", severity: "blocker", status: "fail", message: "No channel enabled", detail: "Connect SMS, Voice or Email.", fix: "channels" }
      : anyVerified
        ? {
            id: "R3",
            severity: "blocker",
            status: "pass",
            message: "At least one channel connected & verified",
            detail: enabledChannels.filter((k) => activeStatuses.has(config.channelStatus[k])).map((k) => k.toUpperCase()).join(", "),
          }
        : {
            id: "R3",
            severity: "blocker",
            status: pendingChannel ? "pending" : "fail",
            message: pendingChannel ? "Channel verification pending" : "No channel verified",
            detail: pendingChannel ? "Waiting on provider verification." : "Run verification in Channels.",
            fix: "channels",
          },
  );

  // R4 — voice disclosure published, number verified, recording compliant (§7.2)
  const voiceCfg = config.voiceSetup;
  const voiceOff = !config.channels.voice.enabled;
  const voiceIssues: string[] = [];
  if (!voiceOff && config.disclosureText.trim().length <= 20) voiceIssues.push("disclosure missing");
  if (!voiceOff && voiceCfg?.numberStatus !== "verified") voiceIssues.push("calling number not verified");
  if (voiceCfg?.recordingEnabled && (voiceCfg.recordingNotice.trim().length < 10 || voiceCfg.retentionDays < 1)) {
    voiceIssues.push("recording on without a notice + retention period");
  }
  add(
    voiceIssues.length === 0
      ? { id: "R4", severity: "blocker", status: "pass", message: "Voice disclosure, number & recording compliant" }
      : {
          id: "R4",
          severity: "blocker",
          status: "fail",
          message: `Voice setup incomplete — ${voiceIssues.join(", ")}`,
          detail: "Fix in Channels → Voice (§7.2): restore the locked disclosure, verify the number, set recording notice + retention.",
          fix: "channels",
        },
  );

  // R5 — SMS templates approved (simulated DLT/A2P registration)
  const smsOk = !config.channels.sms.enabled || config.smsTemplatesApproved;
  add(
    smsOk
      ? { id: "R5", severity: "blocker", status: "pass", message: "SMS sender & templates approved" }
      : {
          id: "R5",
          severity: "blocker",
          status: "fail",
          message: "SMS templates not approved",
          detail: "Simulate A2P/DLT template approval in Channels.",
          fix: "channels",
        },
  );

  // R6 — email auth + footer
  const emailOk =
    !config.channels.email.enabled ||
    (config.emailFooter.businessName.trim().length > 1 &&
      config.emailFooter.address.trim().length > 3 &&
      config.emailFooter.unsubscribe &&
      config.emailAuth.spf &&
      config.emailAuth.dkim &&
      config.emailAuth.dmarc);
  add(
    emailOk
      ? { id: "R6", severity: "blocker", status: "pass", message: "Email auth & footer configured" }
      : {
          id: "R6",
          severity: "blocker",
          status: "fail",
          message: "Email SPF/DKIM/DMARC or footer incomplete",
          detail: "Run the DNS check and set the footer address in Channels.",
          fix: "channels",
        },
  );

  // R7 — business profile & offer
  const profileOk = !!(config.businessProfile.businessName.trim() && config.businessProfile.offerSummary.trim());
  add(
    profileOk
      ? { id: "R7", severity: "blocker", status: "pass", message: "Business profile & offer filled" }
      : {
          id: "R7",
          severity: "blocker",
          status: "fail",
          message: "Business profile & offer incomplete",
          detail: "Set business name and offer summary.",
          fix: "setup",
        },
  );

  // R8 — knowledge depth (warning)
  const faqCount = config.businessProfile.faq.length;
  const sourceCount = db.knowledge.filter((k) => k.agentConfigId === config.id).length;
  const knowledgeDeep = faqCount >= 10 || sourceCount >= 3;
  add(
    knowledgeDeep
      ? { id: "R8", severity: "warning", status: "pass", message: "Knowledge base has enough depth", detail: `${faqCount} FAQs · ${sourceCount} sources` }
      : {
          id: "R8",
          severity: "warning",
          status: "fail",
          message: "Knowledge base is thin (recommended: 10+ FAQs or 3 sources)",
          detail: `${faqCount} FAQs · ${sourceCount} sources — the agent may hit “I don't know” more often.`,
          fix: "knowledge",
        },
  );

  // R9 — quiet hours
  const qh = config.quietHours;
  const quietOk = !qh.enabled || (!!qh.start && !!qh.end && qh.start < qh.end);
  add(
    quietOk
      ? { id: "R9", severity: "blocker", status: "pass", message: "Quiet hours configured", detail: qh.enabled ? `${qh.start}–${qh.end} local` : "Disabled (allowed)" }
      : {
          id: "R9",
          severity: "blocker",
          status: "fail",
          message: "Quiet hours window is invalid",
          detail: "Start must be before end.",
          fix: "rules",
        },
  );

  // R10 — budget & caps
  const spend = monthSpend(pipelineId);
  const budgetOk = config.monthlyBudget > 0 && config.maxTouches > 0;
  const budgetSpent = config.monthlyBudget > 0 && spend >= config.monthlyBudget;
  add(
    !budgetOk
      ? { id: "R10", severity: "blocker", status: "fail", message: "Monthly budget & touch limits must be > 0", fix: "rules" }
      : budgetSpent
        ? { id: "R10", severity: "warning", status: "fail", message: "Monthly budget already exhausted", detail: `₹${spend.toFixed(0)} of ₹${config.monthlyBudget} spent this month.`, fix: "rules" }
        : {
            id: "R10",
            severity: "blocker",
            status: "pass",
            message: "Budget & caps configured",
            detail: `₹${spend.toFixed(0)} of ₹${config.monthlyBudget} this month · ${config.maxTouches} touches/lead`,
          },
  );

  // R11 — stage mapping valid
  const laneIds = new Set(lanes.map((l) => l.id));
  const mapped = Object.entries(config.stageMap).filter(([, v]) => !!v);
  const dangling = mapped.filter(([, v]) => !laneIds.has(v as string));
  const requiredKeys = ["verified_interested", "needs_human", "won", "lost"] as const;
  const missingRequired = requiredKeys.filter((k) => !config.stageMap[k]);
  add(
    dangling.length === 0 && missingRequired.length === 0
      ? { id: "R11", severity: "blocker", status: "pass", message: "Stage mapping valid", detail: `${mapped.length} outcomes mapped` }
      : {
          id: "R11",
          severity: "blocker",
          status: "fail",
          message: dangling.length > 0 ? "Stage mapping points at deleted stages" : "Required outcomes are unmapped",
          detail:
            dangling.length > 0
              ? `Broken: ${dangling.map(([k]) => k).join(", ")}`
              : `Missing: ${missingRequired.join(", ")}`,
          fix: "stages",
        },
  );

  // R12 — guardrails for a selling goal
  const guardOk = config.goal !== "sell" || config.allowedOffers.length > 0;
  add(
    guardOk
      ? { id: "R12", severity: "blocker", status: "pass", message: "Guardrails configured", detail: `Discount ≤ ${config.maxDiscountPct}% · floor ₹${config.priceFloor}` }
      : {
          id: "R12",
          severity: "blocker",
          status: "fail",
          message: "Selling goal needs at least one allowed offer",
          detail: "Add an offer in Rules & Limits so pricing is allow-listed.",
          fix: "rules",
        },
  );

  // R13 — test checklist (blocker on first launch, advisory afterwards)
  const tests = config.tests;
  const testsDone = tests.simulator && tests.ownerSend && tests.dryRun;
  add(
    testsDone
      ? { id: "R13", severity: "blocker", status: "pass", message: "Simulator · owner test · dry run complete" }
      : {
          id: "R13",
          severity: config.launchedAt ? "warning" : "blocker",
          status: "fail",
          message: config.launchedAt ? "Test checklist incomplete (advisory)" : "Run the test checklist before launch",
          detail: [
            !tests.simulator ? "simulator" : null,
            !tests.ownerSend ? "owner test send" : null,
            !tests.dryRun ? "dry run" : null,
          ]
            .filter(Boolean)
            .join(" · ") + " outstanding",
          fix: "test",
        },
  );

  // R14 — handoff recipient & inbox
  add(
    config.handoffTo.trim()
      ? { id: "R14", severity: "warning", status: "pass", message: "Handoff recipient configured", detail: `Deals > ₹${config.handoffAboveAmount.toLocaleString("en-IN")} route to ${config.handoffTo}` }
      : {
          id: "R14",
          severity: "warning",
          status: "fail",
          message: "No handoff recipient set",
          detail: "Set who receives high-value deals and “I want a human” replies.",
          fix: "rules",
        },
  );

  // R15 — tools the playbook depends on
  const steps = activePlaybookSteps(db, config.id);
  const needsPayment = steps.some((s) => s.body.includes("{link}"));
  const needsCalendar = config.goal === "book_meeting";
  const toolsMissing = [
    needsPayment && !config.tools.payment ? "payment" : null,
    needsCalendar && !config.tools.calendar ? "calendar" : null,
  ].filter(Boolean);
  add(
    toolsMissing.length === 0
      ? { id: "R15", severity: "blocker", status: "pass", message: "Required tools connected", detail: toolsSummary(config) }
      : {
          id: "R15",
          severity: "blocker",
          status: "fail",
          message: `Missing tool integration: ${toolsMissing.join(", ")}`,
          detail: "Connect tools in Channels so playbook steps can resolve.",
          fix: "channels",
        },
  );

  // R16 — an active approver exists
  const approver = db.users.find((u) => u.id === db.currentUserId) ?? db.users.find((u) => u.role === "owner" || u.role === "admin");
  add(
    approver
      ? { id: "R16", severity: "warning", status: "pass", message: "Active approver available", detail: `${approver.name} (${approver.role}) can approve agent actions.` }
      : { id: "R16", severity: "warning", status: "fail", message: "No active approver", detail: "Sign in as an owner/admin before launch.", fix: "autonomy" },
  );

  // R17 — voice plan: connected provider, pushed settings, language test gate
  const voiceOn = config.channels.voice.enabled;
  const voiceConn = db.voiceConnections.find((c) => c.id === config.voiceSetup.connectionId && c.status === "connected");
  const voiceGaps: string[] = [];
  if (voiceOn) {
    if (!voiceConn) voiceGaps.push("connect a voice provider");
    else if (!config.voiceSetup.pushedAt) voiceGaps.push("publish settings to the provider");
    const untested = enabledLanguages(config.voiceSetup).filter((l) => !config.voiceSetup.testedLanguages.includes(l));
    if (untested.length) voiceGaps.push(`test call missing for ${untested.map(languageLabel).join(", ")}`);
  }
  add(
    voiceGaps.length === 0
      ? {
          id: "R17",
          severity: "blocker",
          status: "pass",
          message: "Voice provider connected & verified",
          detail: voiceOn ? `${voiceConn?.name ?? ""} · ${config.voiceSetup.testedLanguages.map(languageLabel).join(", ") || "no language tested"}` : "Voice channel off",
        }
      : {
          id: "R17",
          severity: "blocker",
          status: "fail",
          message: `Voice setup incomplete — ${voiceGaps.length} item${voiceGaps.length > 1 ? "s" : ""}`,
          detail: voiceGaps.join(" · "),
          fix: "voice",
        },
  );

  return checks;
}

function toolsSummary(config: AgentConfig): string {
  const on = [config.tools.calendar ? "calendar" : null, config.tools.payment ? "payments" : null].filter(Boolean);
  return on.length ? on.join(" · ") : "No playbook step requires an external tool";
}

export function readinessBlockers(checks: ReadinessCheck[]): ReadinessCheck[] {
  return checks.filter((c) => c.severity === "blocker" && c.status !== "pass");
}

export function readinessWarnings(checks: ReadinessCheck[]): ReadinessCheck[] {
  return checks.filter((c) => c.severity === "warning" && c.status !== "pass");
}

// ─── §4.2 lifecycle ──────────────────────────────────────────────────────────

export function lifecycleOf(config: AgentConfig | null): AgentLifecycle {
  if (!config) return "not_configured";
  const c = normalizeAgentConfig(config);
  const degraded = (["sms", "voice", "email"] as const).some(
    (k) => c.channels[k].enabled && (c.channelStatus[k] === "degraded" || c.channelStatus[k] === "failed"),
  );
  if (c.enabled) {
    if (degraded) return "error";
    const spend = monthSpend(c.pipelineId);
    if (c.monthlyBudget > 0 && spend >= c.monthlyBudget) return "error";
    return c.paused ? "paused" : "live";
  }
  if (c.publishedVersion > 0 && !c.draftDirty) return "ready";
  return "draft";
}

// ─── §9.3 stop reasons ───────────────────────────────────────────────────────

export interface StopReason {
  code: StopReasonCode;
  message: string;
  /** CTA label shown on the chip. */
  cta?: string;
  /** Tab that resolves the reason (opens the agent panel). */
  fixTab?: ReadinessCheck["fix"];
}

const CONSENT_CODE: Record<Channel, StopReasonCode> = {
  sms: "no_consent_sms",
  call: "no_consent_call",
  email: "no_consent_email",
};

function withinQuietHours(config: AgentConfig, at = Date.now()): boolean {
  if (!config.quietHours.enabled) return true;
  const d = new Date(at);
  const minutes = d.getHours() * 60 + d.getMinutes();
  const [sh, sm] = config.quietHours.start.split(":").map(Number);
  const [eh, em] = config.quietHours.end.split(":").map(Number);
  return minutes >= (sh || 0) * 60 + (sm || 0) && minutes < (eh || 24) * 60 + (em || 0);
}

/** The channel the agent would use next for this lead (drives consent chips + reason). */
export function nextChannelForLead(db: CrmDb, lead: CrmLead, config: AgentConfig | null): Channel | null {
  if (!config) return null;
  const steps = activePlaybookSteps(db, config.id);
  const step = steps[lead.agentStepIndex] ?? steps[steps.length - 1];
  return stepChannel(step);
}

/** §9.3 — the single stop reason for a lead, in precedence order. */
export function stopReasonFor(leadId: string): StopReason | null {
  const db = getCrm();
  const lead = db.leads.find((l) => l.id === leadId);
  if (!lead) return null;
  const raw = db.agentConfigs.find((c) => c.pipelineId === lead.pipelineId);
  const config = raw ? normalizeAgentConfig(raw) : null;
  const lane = db.lanes.find((l) => l.id === lead.laneId);

  if (!config) {
    return { code: "no_agent_configured", message: "No agent configured for this pipeline", cta: "Configure agent", fixTab: "setup" };
  }
  if (lane && (lane.stageKind === "won" || lane.stageKind === "lost")) {
    return { code: "terminal_stage", message: `Stage “${lane.name}” is terminal — no outreach` };
  }
  if (lead.doNotContact) {
    return { code: "do_not_contact", message: "Lead marked do-not-contact" };
  }

  const channel = nextChannelForLead(db, lead, config);
  if (channel) {
    if (isSuppressed(db, channel, lead)) {
      return { code: "suppressed", message: `${channel.toUpperCase()} suppressed — opt-out on record` };
    }
  }

  // §9.1 — org-wide kill switch beats every resume action below it.
  if (db.orgAgentPause) {
    const p = db.orgAgentPause;
    const when = new Date(p.at).toLocaleDateString();
    return {
      code: "agent_paused_org",
      message: `Agent paused org-wide by ${p.by} on ${when} — ${p.reason}`,
      cta: "Resume",
      fixTab: "overview",
    };
  }

  // §9.3 — the agent handed this lead to a human (needs_human flag survives takeover).
  if (lead.flags.includes("needs_human")) {
    const reason = (lead.agentStoppedReason ?? "").replace(/^Handoff:\s*/i, "") || "the agent asked for a human";
    return { code: "handoff_needed", message: `Needs a human: ${reason}`, cta: "Take over", fixTab: "overview" };
  }

  if (lead.agentPaused && (!lead.pauseUntil || lead.pauseUntil > Date.now())) {
    return { code: "human_takeover", message: "Paused for this lead — a teammate took over", cta: "Resume agent", fixTab: "overview" };
  }
  if (config.paused) {
    return {
      code: "agent_paused_pipeline",
      message: config.pauseReason || "Agent paused on this pipeline",
      cta: "Resume",
      fixTab: "overview",
    };
  }
  if (!config.enabled) {
    return config.publishedVersion === 0
      ? { code: "agent_draft", message: "Agent is in draft — finish setup", cta: "Finish setup", fixTab: "setup" }
      : { code: "agent_draft", message: "Agent is switched off on this pipeline", cta: "Turn on agent", fixTab: "overview" };
  }

  if (lead.agentRunStatus === "awaiting_approval") {
    return { code: "awaiting_approval", message: "Next action is waiting for approval", cta: "Review approvals", fixTab: "autonomy" };
  }

  if (channel) {
    // §7.4 — a degraded/failed provider blocks the next action on that channel.
    const status = config.channelStatus[channel === "call" ? "voice" : channel];
    if (status === "degraded" || status === "failed") {
      return {
        code: "provider_error",
        message: `Channel problem: ${channel.toUpperCase()} is ${status === "degraded" ? "degraded" : "failing"} — check the connection`,
        cta: "Open channel settings",
        fixTab: "channels",
      };
    }
    const consent = consentOf(lead.id, channel);
    if (consent !== "granted") {
      return {
        code: CONSENT_CODE[channel],
        message: consent === "withdrawn" ? `Consent withdrawn for ${channel.toUpperCase()}` : `No ${channel.toUpperCase()} consent on record`,
        cta: "Grant consent",
      };
    }
    const target = channel === "email" ? lead.email : lead.phone;
    if (!target) {
      return { code: "invalid_contact", message: `No ${channel.toUpperCase()} on file for this lead` };
    }
    if (lead.verificationStatus === "invalid" || lead.verificationStatus === "wrong_person") {
      return { code: "invalid_contact", message: "Number marked invalid / wrong person" };
    }
  }

  if (!withinQuietHours(config)) {
    const [h, m] = config.quietHours.start.split(":").map(Number);
    const next = new Date();
    next.setHours(h || 9, m || 0, 0, 0);
    if (next.getTime() <= Date.now()) next.setDate(next.getDate() + 1);
    const label = next.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    return { code: "quiet_hours", message: `Quiet hours until ${config.quietHours.end} — resumes ${label}` };
  }

  const spend = monthSpend(lead.pipelineId);
  if (config.monthlyBudget > 0 && spend >= config.monthlyBudget) {
    return { code: "budget_exhausted", message: "Monthly budget exhausted", cta: "Raise budget", fixTab: "rules" };
  }

  const stamp = new Date().toISOString().slice(0, 10);
  if (channel && config.dayStamp === stamp) {
    const cap = config.dailyCaps[channel];
    const used = config.dayCounts[channel];
    if (cap > 0 && used >= cap) {
      return { code: "rate_limited", message: `Daily ${channel.toUpperCase()} cap reached (${cap})` };
    }
  }

  const steps = activePlaybookSteps(db, config.id);
  if (lead.agentStepIndex >= steps.length && steps.length > 0) {
    return { code: "cadence_complete", message: "Cadence complete — no further steps" };
  }
  if (lead.agentRunStatus === "done") {
    return { code: "stop_condition_met", message: lead.agentStoppedReason || "Agent run finished" };
  }

  return null;
}

// ─── §9.2 precheck chips ─────────────────────────────────────────────────────

export interface PrecheckChip {
  id: string;
  label: string;
  ok: boolean;
  /** for quiet hours: when outreach resumes. */
  note?: string;
  /** clicking a failing chip opens this. */
  action?: "consent" | "agent" | "unpause";
}

/** §9.2 — DND · per-channel consent · quiet hours · number valid · budget · channels. */
export function precheckChipsFor(leadId: string): PrecheckChip[] {
  const db = getCrm();
  const lead = db.leads.find((l) => l.id === leadId);
  if (!lead) return [];
  const raw = db.agentConfigs.find((c) => c.pipelineId === lead.pipelineId);
  const config = raw ? normalizeAgentConfig(raw) : null;
  const now = new Date();
  const localTime = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const chips: PrecheckChip[] = [
    { id: "dnd", label: "DND", ok: !lead.doNotContact },
    { id: "sms", label: "SMS consent", ok: consentOf(lead.id, "sms") === "granted", action: "consent" },
    { id: "call", label: "Call consent", ok: consentOf(lead.id, "call") === "granted", action: "consent" },
    { id: "email", label: "Email consent", ok: consentOf(lead.id, "email") === "granted", action: "consent" },
  ];

  let quietOk = true;
  let quietNote = `now ${localTime}`;
  if (config) {
    quietOk = withinQuietHours(config);
    if (!quietOk) quietNote = `${config.quietHours.end} → ${config.quietHours.start}`;
  }
  chips.push({ id: "quiet", label: "Quiet hours", ok: quietOk, note: quietNote });

  const numberOk = lead.verificationStatus !== "invalid" && lead.verificationStatus !== "wrong_person" && !!(lead.phone || lead.email);
  chips.push({ id: "number", label: "Number valid", ok: numberOk });

  const spend = monthSpend(lead.pipelineId);
  const budgetOk = !config || config.monthlyBudget <= 0 || spend < config.monthlyBudget;
  chips.push({ id: "budget", label: "Budget", ok: budgetOk, note: config ? `₹${spend.toFixed(0)}/₹${config.monthlyBudget}` : undefined, action: budgetOk ? undefined : "agent" });

  const channelsOk = !!config && (["sms", "voice", "email"] as const).some((k) => config.channels[k].enabled && ["verified", "active"].includes(config.channelStatus[k]));
  chips.push({ id: "channels", label: "Channels", ok: channelsOk, action: channelsOk ? undefined : "agent" });

  return chips;
}
