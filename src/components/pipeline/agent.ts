// AI Sales Agent engine (simulated channels + deterministic Policy Gate).
// The LLM layer is simulated: playbook templates produce structured proposals;
// the Policy Gate (consent · suppression · quiet hours · rate/budget · offer
// allow-list · autonomy) is real and authorizes every outbound action (§5–§6).

import { getFunnelsRaw } from "@/components/funnel/storage";
import { useEffect } from "react";
import { getSalesRules, loadSalesRules } from "./center-rules";
import { defaultPlaybookSteps, type PlaybookTemplateKey } from "./playbooks";
import {
  addLane,
  addNote,
  addTask,
  agentConfigOf,
  consentOf,
  DEFAULT_BANNED_CLAIMS,
  DEFAULT_DISCLOSURE,
  DEFAULT_OPT_OUT_KEYWORDS,
  DEFAULT_OPT_OUT_REPLY,
  getCrm,
  handleOptOut,
  isSuppressed,
  laneById,
  leadById,
  logCall,
  monthSpend,
  moveLead,
  mergeVoiceSetup,
  pendingApprovals,
  pushAction,
  pushAlert,
  pushApproval,
  pushLedger,
  pushRun,
  registerLeadCaptureHook,
  setAgentPaused,
  setAgentRun,
  setLeadFlag,
  setVerification,
  starterSmsTemplates,
  suppress,
  touchContacted,
  uid,
  updateAction,
  updateApproval,
  updateLane,
  upsertAgentConfig,
  upsertPlaybook,
  bumpApprovalsUsed,
  bumpDayCount,
  can,
  setTestSent,
  voiceCallsInFlight,
  voiceCallsTodayForLead,
  voiceConnectionOf,
  voiceMinutesUsed,
  recordVoiceCall,
} from "./store";
import { estimateVoiceCost, firstMessageDisclosureOk, latencyBudget } from "./voice-adapters";
import type {
  AgentAction,
  AgentConfig,
  CallOutcome,
  Channel,
  CrmDb,
  CrmLead,
  Disposition,
  Lane,
  PlaybookStep,
  PolicyDecision,
  VoiceCallCost,
  VoiceCallSession,
} from "./types";

// ─── Costs (config table, §11) ───────────────────────────────────────────────

export const UNIT_COSTS = { sms_segment: 0.12, call_minute: 0.6, email: 0.05 } as const;

const BLOCKED_PHRASES = [
  "guaranteed income",
  "guaranteed profit",
  "100% profit",
  "risk-free profit",
  "free money",
  "act now or lose",
  "limited stock",
  "last chance or",
];

export type { PlaybookTemplateKey };

// ─── Rendering ───────────────────────────────────────────────────────────────

export function render(body: string, lead: CrmLead, config: AgentConfig): string {
  const faq = config.businessProfile.faq
    .slice(0, 3)
    .map((f) => `Q: ${f.q}\nA: ${f.a}`)
    .join("\n\n");
  return body
    .replaceAll("{first_name}", lead.name.split(" ")[0] || lead.name)
    .replaceAll("{business}", config.businessProfile.businessName || "Our team")
    .replaceAll("{offer}", config.businessProfile.offerSummary || "our offer")
    .replaceAll("{link}", config.businessProfile.links || "[secure payment link]")
    .replaceAll("{faq}", faq || "We'll share details on the call.")
    .replaceAll("{signature}", config.businessProfile.signature || config.businessProfile.businessName || "");
}

// ─── Stage mapping defaults (§6.3 + v2.1 stage mapping) ──────────────────────

function findLane(lanes: Lane[], ...names: string[]): string | undefined {
  for (const n of names) {
    const hit = lanes.find((l) => l.name.toLowerCase() === n.toLowerCase());
    if (hit) return hit.id;
  }
  return undefined;
}

export function defaultStageMap(pipelineId: string): AgentConfig["stageMap"] {
  const lanes = getCrm().lanes.filter((l) => l.pipelineId === pipelineId).sort((a, b) => a.sortOrder - b.sortOrder);
  return {
    verified_interested: findLane(lanes, "Hot", "Qualified"),
    verified_not_now: findLane(lanes, "Warm", "Contacted"),
    no_answer: findLane(lanes, "Contacted", "Warm"),
    callback_requested: findLane(lanes, "Contacted"),
    invalid: undefined,
    declined: findLane(lanes, "Lost", "Not Interested"),
    do_not_contact: undefined,
    needs_human: undefined,
    reply_interested: findLane(lanes, "Hot", "Qualified"),
    call_later: findLane(lanes, "Call Later"),
    not_interested: findLane(lanes, "Not Interested", "Lost"),
    hot: findLane(lanes, "Hot"),
    won: findLane(lanes, "Won"),
    lost: findLane(lanes, "Lost"),
  };
}

export function ensureTerminalLanes(pipelineId: string): { addedWon: boolean; addedLost: boolean } {
  const lanes = getCrm().lanes.filter((l) => l.pipelineId === pipelineId);
  const hasWon = lanes.some((l) => l.stageKind === "won" || l.name.toLowerCase() === "won");
  const hasLost = lanes.some((l) => l.stageKind === "lost" || l.name.toLowerCase() === "lost");
  if (!hasWon) configureLane(addLane(pipelineId, "Won", "won"), "#10B981");
  if (!hasLost) configureLane(addLane(pipelineId, "Lost", "lost"), "#71717A");
  return { addedWon: !hasWon, addedLost: !hasLost };
}

function configureLane(lane: Lane, color: string): void {
  updateLane(lane.id, { color });
}

// ─── Policy Gate (deterministic — §5 key principle 1) ────────────────────────

export interface GateContext {
  config: AgentConfig;
  lead: CrmLead;
  channel: Channel | null;
  body?: string;
  offerName?: string;
  discountPct?: number;
  amount?: number;
  isTest?: boolean;
  /** Simulator only — inject consent instead of reading records (no DB writes). */
  simConsent?: "granted" | "withdrawn" | null;
  /** Golden-conversation replay (§8.1): ignore wall-clock / lifecycle state so a
   *  config change is what shows up as a regression, not the time of day. */
  replay?: boolean;
}

export interface GateResult {
  decision: PolicyDecision;
  reason?: string;
  rescheduleAt?: number;
}

function todayStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

function nextQuietStart(config: AgentConfig, from: Date): number {
  const [h, m] = config.quietHours.start.split(":").map(Number);
  const next = new Date(from);
  next.setHours(h || 9, m || 0, 0, 0);
  if (next.getTime() <= from.getTime()) next.setDate(next.getDate() + 1);
  return next.getTime();
}

function channelCfg(config: AgentConfig, channel: Channel) {
  return channel === "call" ? config.channels.voice : config.channels[channel];
}

/** AC7 — a lead may only be queued when at least one enabled channel has granted,
 * unsuppressed consent. Used by scheduling and the backfill preview. */
export function leadReachable(config: AgentConfig, lead: CrmLead, db: CrmDb): boolean {
  return (["sms", "voice", "email"] as const).some((k) => {
    if (!config.channels[k].enabled) return false;
    const ch: Channel = k === "voice" ? "call" : k;
    return consentOf(lead.id, ch) === "granted" && !isSuppressed(db, ch, lead);
  });
}

function isWithinQuietHours(config: AgentConfig, at: number): boolean {
  if (!config.quietHours.enabled) return true;
  const d = new Date(at);
  const minutes = d.getHours() * 60 + d.getMinutes();
  const [sh, sm] = config.quietHours.start.split(":").map(Number);
  const [eh, em] = config.quietHours.end.split(":").map(Number);
  return minutes >= (sh || 0) * 60 + (sm || 0) && minutes < (eh || 24) * 60 + (em || 0);
}

/** The platform send window the administrator set (Admin > AI agents > AI Sales Agent). 00:00 to 23:59 means no extra limit. */
function isWithinPlatformWindow(at: number): boolean {
  const w = getSalesRules().window;
  if (w.start === "00:00" && w.end === "23:59") return true;
  const d = new Date(at);
  const minutes = d.getHours() * 60 + d.getMinutes();
  const [sh, sm] = w.start.split(":").map(Number);
  const [eh, em] = w.end.split(":").map(Number);
  return minutes >= (sh || 0) * 60 + (sm || 0) && minutes <= (eh || 0) * 60 + (em || 0);
}

function nextPlatformWindowStart(from: Date): number {
  const [h, m] = getSalesRules().window.start.split(":").map(Number);
  const next = new Date(from);
  next.setHours(h || 0, m || 0, 0, 0);
  if (next.getTime() <= from.getTime()) next.setDate(next.getDate() + 1);
  return next.getTime();
}

/** §7.2.5 — calls only inside the configured calling window (separate from quiet hours). */
function isWithinCallingWindow(config: AgentConfig, at: number): boolean {
  const w = config.voiceSetup?.callingWindow;
  if (!w?.enabled) return true;
  const d = new Date(at);
  const minutes = d.getHours() * 60 + d.getMinutes();
  const [sh, sm] = w.start.split(":").map(Number);
  const [eh, em] = w.end.split(":").map(Number);
  const s = (sh || 0) * 60 + (sm || 0);
  const e = (eh || 0) * 60 + (em || 0);
  if (s === e) return true;
  return s < e ? minutes >= s && minutes < e : minutes >= s || minutes < e;
}

function nextCallingWindowStart(config: AgentConfig, from: Date): number {
  const w = config.voiceSetup?.callingWindow;
  const [h, m] = (w?.start ?? "09:00").split(":").map(Number);
  const next = new Date(from);
  next.setHours(h || 9, m || 0, 0, 0);
  if (next.getTime() <= from.getTime()) next.setDate(next.getDate() + 1);
  return next.getTime();
}

export function policyGate(ctx: GateContext): GateResult {
  const { config, lead, channel } = ctx;
  const db = getCrm();

  if (ctx.isTest) {
    // Test mode (AG-19): routes to the owner only, never touches real leads.
    return { decision: "allowed" };
  }

  // The administrator's controls (Agent Configuration Center). They can only tighten the checks below, never loosen them.
  const center = getSalesRules();
  if (!ctx.replay && center.paused) return { decision: "blocked", reason: "Paused by the platform administrator" };
  if (!ctx.replay && config.paused) return { decision: "blocked", reason: config.pauseReason || "Agent paused" };
  if (!ctx.replay && !config.enabled) return { decision: "blocked", reason: "Agent disabled on this pipeline" };
  if (lead.agentPaused && (!lead.pauseUntil || lead.pauseUntil > Date.now())) {
    return { decision: "blocked", reason: "Paused by human (takeover)" };
  }
  if (lead.doNotContact) return { decision: "blocked", reason: "Lead marked do-not-contact" };

  if (channel) {
    if (!channelCfg(config, channel).enabled) {
      return { decision: "blocked", reason: `${channel.toUpperCase()} channel not enabled` };
    }
    // CFG acceptance 4 — channel prerequisites gate sends, not just readiness.
    // Persona simulation passes simConsent and skips provider prerequisites.
    if (ctx.simConsent === undefined) {
      if (channel === "sms" && !config.smsTemplatesApproved) {
        return { decision: "blocked", reason: "SMS templates not approved (A2P/DLT)" };
      }
      if (channel === "email" && !(config.emailAuth.spf && config.emailAuth.dkim && config.emailAuth.dmarc)) {
        return { decision: "blocked", reason: "Email domain not verified (SPF/DKIM/DMARC)" };
      }
      if (channel === "call") {
        if (config.disclosureText.trim().length <= 20) {
          return { decision: "blocked", reason: "AI voice disclosure missing" };
        }
        if (config.voiceSetup?.numberStatus !== "verified") {
          return { decision: "blocked", reason: "Voice number not verified (§7.2.1)" };
        }
      }
    }
    if (isSuppressed(db, channel, lead)) {
      return { decision: "blocked", reason: "Suppressed — opt-out on record" };
    }
    const consent = ctx.simConsent !== undefined ? ctx.simConsent : consentOf(lead.id, channel);
    if (consent !== "granted") {
      return {
        decision: "blocked",
        reason: consent === "withdrawn" ? `Consent withdrawn (${channel})` : `No ${channel.toUpperCase()} consent`,
      };
    }
    const target = channel === "email" ? lead.email : lead.phone;
    if (!target) return { decision: "blocked", reason: `No ${channel.toUpperCase()} on file` };
  }

  if (!ctx.replay && !isWithinQuietHours(config, Date.now())) {
    const at = nextQuietStart(config, new Date());
    return {
      decision: "blocked",
      reason: `Outside quiet hours — rescheduled for ${new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`,
      rescheduleAt: at,
    };
  }

  // The platform send window the administrator set applies to every pipeline, on top of the pipeline's own quiet hours.
  if (!ctx.replay && !isWithinPlatformWindow(Date.now())) {
    const at = nextPlatformWindowStart(new Date());
    return {
      decision: "blocked",
      reason: `Outside the platform send window (${center.window.start}–${center.window.end}) — rescheduled for ${new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`,
      rescheduleAt: at,
    };
  }

  // §7.2.5 — calls only inside the configured calling window.
  if (!ctx.replay && channel === "call" && !isWithinCallingWindow(config, Date.now())) {
    const at = nextCallingWindowStart(config, new Date());
    return {
      decision: "blocked",
      reason: `Outside the calling window — rescheduled for ${new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`,
      rescheduleAt: at,
    };
  }

  // Voice plan §7/§12.4 — a connected provider and available minutes before any call.
  if (!ctx.replay && channel === "call") {
    const conn = voiceConnectionOf(config.voiceSetup?.connectionId ?? "");
    if (!conn || conn.status !== "connected") {
      return { decision: "blocked", reason: "No voice provider connected (Agent → Voice → Provider)" };
    }
    const used = voiceMinutesUsed(config.pipelineId);
    const v = config.voiceSetup;
    if (v.monthlyMinutesCap > 0 && used.month >= v.monthlyMinutesCap) {
      return { decision: "blocked", reason: `Monthly voice minute cap reached (${v.monthlyMinutesCap} min)` };
    }
    if (v.dailyMinutesCap > 0 && used.day >= v.dailyMinutesCap) {
      return { decision: "blocked", reason: `Daily voice minute cap reached (${v.dailyMinutesCap} min)` };
    }
    if (v.walletMinutes <= 0) {
      return { decision: "blocked", reason: "Voice wallet balance is empty" };
    }
    // §12.4 — per-lead call cap and concurrency (in-flight window) before any dial.
    const inFlight = voiceCallsInFlight(config.pipelineId);
    if (v.concurrency > 0 && inFlight >= v.concurrency) {
      return {
        decision: "blocked",
        reason: `Concurrency limit reached (${v.concurrency} simultaneous calls)`,
        rescheduleAt: Date.now() + 60_000,
      };
    }
    const leadCallsToday = voiceCallsTodayForLead(lead.id);
    if (v.perLeadCallCap > 0 && leadCallsToday >= v.perLeadCallCap) {
      return { decision: "blocked", reason: `Per-lead call cap reached (${v.perLeadCallCap} calls today)` };
    }
  }

  const stamp = todayStamp();
  const counts = config.dayStamp === stamp ? config.dayCounts : { sms: 0, call: 0, email: 0 };
  if (channel) {
    const cap = config.dailyCaps[channel];
    if (cap > 0 && counts[channel] >= cap) {
      return { decision: "blocked", reason: `Daily ${channel.toUpperCase()} cap reached (${cap})` };
    }
  }

  const touchCount = db.actions.filter(
    (a) => a.leadId === lead.id && a.direction === "outbound" && (a.status === "sent" || a.status === "delivered"),
  ).length;
  if (touchCount >= config.maxTouches) {
    return { decision: "blocked", reason: `Touch limit reached (${config.maxTouches} per lead)` };
  }

  const unit =
    channel === "sms" ? UNIT_COSTS.sms_segment : channel === "email" ? UNIT_COSTS.email : UNIT_COSTS.call_minute;
  if (config.monthlyBudget > 0 && monthSpend(config.pipelineId) + unit > config.monthlyBudget) {
    return { decision: "blocked", reason: "Monthly budget reached" };
  }

  if (ctx.body) {
    const lower = ctx.body.toLowerCase();
    const banned = [...BLOCKED_PHRASES, ...config.bannedClaims, ...center.bannedTerms]
      .map((p) => p.trim().toLowerCase())
      .filter(Boolean);
    const hit = banned.find((p) => lower.includes(p));
    if (hit) return { decision: "blocked", reason: center.bannedTerms.some((t) => t.trim().toLowerCase() === hit) ? `Content policy (platform): banned term “${hit}”` : `Content policy: banned claim “${hit}”` };
  }

  if (ctx.offerName && config.allowedOffers.length > 0) {
    const offer = config.allowedOffers.find((o) => o.name === ctx.offerName);
    if (!offer) return { decision: "blocked", reason: "Offer not in the allow-list" };
    // CFG-7 — only quotes inside the offer's validity window are allowed.
    if (offer.validUntil && new Date(`${offer.validUntil}T23:59:59`).getTime() < Date.now()) {
      return { decision: "blocked", reason: `Offer “${offer.name}” expired on ${offer.validUntil}` };
    }
  }
  if (ctx.discountPct !== undefined && ctx.discountPct > config.maxDiscountPct) {
    return { decision: "needs_approval", reason: `Discount ${ctx.discountPct}% exceeds ceiling ${config.maxDiscountPct}%` };
  }
  if (ctx.amount !== undefined && config.handoffAboveAmount > 0 && ctx.amount > config.handoffAboveAmount) {
    return { decision: "needs_approval", reason: "Deal value above handoff threshold" };
  }

  // The tier the administrator set for "send a message to a lead" (Approval tiers tab).
  if (channel && !ctx.replay) {
    if (center.sendTier === "never_autonomous") return { decision: "blocked", reason: "Platform policy: the agent may draft but never send on its own" };
    if (center.sendTier === "human_approval") return { decision: "needs_approval", reason: "Platform policy: every send needs a person's approval" };
  }

  if (channel) {
    if (config.autonomyLevel === 0) {
      return { decision: "needs_approval", reason: "Autonomy level: Suggest only" };
    }
    if (config.autonomyLevel === 1 && config.approvalsUsed < config.approvalsRequiredUntil) {
      return {
        decision: "needs_approval",
        reason: `Draft & approve (${config.approvalsUsed}/${config.approvalsRequiredUntil} approvals used)`,
      };
    }
  }

  return { decision: "allowed" };
}

// ─── Golden-conversation replay (§8.1 · regression check on publish) ─────────

export interface GoldenReplayResult {
  goldens: number;
  turns: number;
  failures: {
    golden: string;
    persona: string;
    turn: number;
    expected?: PolicyDecision;
    actual: PolicyDecision;
    expectedReason?: string;
    reason?: string;
  }[];
}

/**
 * Re-runs every saved golden conversation against the *current* draft config.
 * Called after a successful publish so a config change that flips a decision
 * (e.g. a persona that used to be allowed now needs approval) is surfaced
 * instead of shipping silently.
 */
export function replayGoldenConversations(config: AgentConfig): GoldenReplayResult {
  const db = getCrm();
  const goldens = db.agentGolden.filter((g) => g.agentConfigId === config.id);
  const lane = db.lanes.filter((l) => l.pipelineId === config.pipelineId).sort((a, b) => a.sortOrder - b.sortOrder)[0];
  const at = Date.now();
  // Synthetic lead: unique id → zero prior touches, no consent record, never suppressed.
  const lead: CrmLead = {
    id: "golden-replay-lead",
    pipelineId: config.pipelineId,
    laneId: lane?.id ?? "lane-replay",
    position: 1,
    version: 1,
    name: "Golden Replay",
    email: "golden@example.com",
    phone: "+91 90000 00000",
    createdAt: at,
    updatedAt: at,
    sourcePageId: null,
    sourceMeta: null,
    formSnapshot: [],
    verificationStatus: "unverified",
    doNotContact: false,
    agentState: "NEW",
    agentPaused: false,
    agentStepIndex: 0,
    agentNextRunAt: null,
    agentRunStatus: "idle",
    ownerId: null,
    callAttempts: 0,
    flags: [],
    tagIds: [],
  };

  const out: GoldenReplayResult = { goldens: goldens.length, turns: 0, failures: [] };
  for (const g of goldens) {
    let turn = 0;
    for (const e of g.transcript) {
      // Only turns that went through the real gate are replayable; inline
      // refusals (prompt injection) and cadence notices never did.
      if (e.role !== "agent" || !e.decision || !e.channel) continue;
      turn++;
      out.turns++;
      const gate = policyGate({
        config,
        lead,
        channel: e.channel,
        body: e.body,
        simConsent: e.simConsent ?? "granted",
        discountPct: e.discountPct,
        replay: true,
      });
      if (gate.decision !== e.decision) {
        out.failures.push({
          golden: g.name,
          persona: g.persona,
          turn,
          expected: e.decision,
          actual: gate.decision,
          expectedReason: e.reason,
          reason: gate.reason,
        });
      }
    }
  }
  return out;
}

// ─── Scheduling ──────────────────────────────────────────────────────────────

function scaledDelay(seconds: number, config: AgentConfig): number {
  const divisor = config.speed === "fast" ? 60 : 1;
  return Math.max(0, Math.round((seconds / divisor) * 1000));
}

function activeSteps(configId: string): PlaybookStep[] {
  return getCrm()
    .playbookSteps.filter((s) => s.agentConfigId === configId)
    .sort((a, b) => a.order - b.order)
    .filter((s) => s.enabled);
}

function scheduleNext(leadId: string, config: AgentConfig, fromIndex: number, baseAt = Date.now()): void {
  const steps = activeSteps(config.id);
  const next = steps.slice(fromIndex + 1)[0];
  if (!next) {
    setAgentRun(leadId, {
      agentRunStatus: "done",
      agentNextRunAt: null,
      agentStepIndex: fromIndex + 1,
      agentStoppedReason: "Playbook complete",
    });
    return;
  }
  const at = baseAt + scaledDelay(next.delaySeconds, config);
  setAgentRun(leadId, { agentRunStatus: "scheduled", agentNextRunAt: at, agentStepIndex: fromIndex + 1 });
}

export function kickLead(leadId: string): void {
  const lead = leadById(leadId);
  if (!lead) return;
  const config = agentConfigOf(lead.pipelineId);
  if (!config || !config.enabled || config.paused) return;
  // CFG-12/13 — pilot runs on new leads only until backfill is explicitly enabled.
  if (config.launchedAt && config.newLeadsOnly && !config.backfillEnabled && lead.createdAt < config.launchedAt) return;
  // CFG-12 — pilot daily lead cap (new leads picked up per day).
  if (config.dailyLeadCap > 0) {
    const stamp = todayStamp();
    const pickedToday = getCrm().leads.filter(
      (l) =>
        l.pipelineId === lead.pipelineId &&
        l.agentRunStatus === "scheduled" &&
        new Date(l.createdAt).toISOString().slice(0, 10) === stamp,
    ).length;
    if (pickedToday >= config.dailyLeadCap) return;
  }
  if (lead.agentRunStatus === "scheduled" || lead.agentRunStatus === "awaiting_approval") return;
  const steps = activeSteps(config.id);
  const first = steps[0];
  if (!first) return;
  const at = Date.now() + scaledDelay(first.delaySeconds, config);
  setAgentRun(leadId, { agentRunStatus: "scheduled", agentNextRunAt: at, agentStepIndex: 0, agentStoppedReason: undefined });
}

registerLeadCaptureHook((lead) => kickLead(lead.id));

// ─── Action execution ────────────────────────────────────────────────────────

function dayRoll(config: AgentConfig): AgentConfig {
  const stamp = todayStamp();
  return config.dayStamp === stamp ? config : { ...config, dayStamp: stamp, dayCounts: { sms: 0, call: 0, email: 0 } };
}

function persistDayRoll(config: AgentConfig): void {
  upsertAgentConfig(config);
}

function recordBlock(lead: CrmLead, config: AgentConfig, step: PlaybookStep, channel: Channel | null, reason: string, rescheduleAt?: number): void {
  const key = `${lead.id}:s${step.order}:blocked:${reason}`;
  const exists = getCrm().actions.some((a) => a.idempotencyKey === key);
  if (!exists) {
    pushAction({
      id: uid("act"),
      leadId: lead.id,
      agentConfigId: config.id,
      actionType:
        step.channel === "sms" ? "send_sms" : step.channel === "email" ? "send_email" : step.channel === "call" ? "place_call" : "task",
      channel: channel ?? undefined,
      direction: "outbound",
      payload: { body: step.body ? render(step.body, lead, config) : step.label, to: channel === "email" ? lead.email : lead.phone },
      idempotencyKey: key,
      policyDecision: "blocked",
      policyReason: reason,
      status: "blocked",
      cost: 0,
      stepIndex: step.order,
      at: Date.now(),
    });
  }
  if (/consent/i.test(reason)) setLeadFlag(lead.id, "consent_needed", true);
  if (/budget/i.test(reason)) setAgentPaused(config.pipelineId, true, "Monthly budget reached — self-paused");
  if (rescheduleAt) {
    setAgentRun(lead.id, { agentRunStatus: "scheduled", agentNextRunAt: rescheduleAt });
  } else {
    setAgentRun(lead.id, { agentRunStatus: "held", agentNextRunAt: null, agentStoppedReason: reason });
  }
}

function makeAction(
  lead: CrmLead,
  config: AgentConfig,
  step: PlaybookStep,
  channel: Channel | null,
  body: string,
  now: number,
  decision: PolicyDecision,
  reason?: string,
): AgentAction {
  return {
    id: uid("act"),
    leadId: lead.id,
    agentConfigId: config.id,
    configVersion: config.publishedVersion,
    actionType:
      step.channel === "sms" ? "send_sms" : step.channel === "email" ? "send_email" : step.channel === "call" ? "place_call" : "task",
    channel: channel ?? undefined,
    direction: "outbound",
    payload: {
      to: config.testMode ? "(your number — test mode)" : channel === "email" ? lead.email : lead.phone,
      body: body || step.label,
      sandbox: config.testMode || undefined,
    },
    idempotencyKey: `${lead.id}:s${step.order}:${decision}:${now}`,
    policyDecision: decision,
    policyReason: reason,
    status: decision === "allowed" ? "sent" : decision === "needs_approval" ? "pending_approval" : "blocked",
    executedAt: decision === "allowed" ? now : undefined,
    cost: decision === "allowed" ? costOfChannel(channel) : 0,
    stepIndex: step.order,
    at: now,
  };
}

function costOfChannel(channel: Channel | null): number {
  if (channel === "sms") return UNIT_COSTS.sms_segment;
  if (channel === "email") return UNIT_COSTS.email;
  if (channel === "call") return UNIT_COSTS.call_minute;
  return 0;
}

export function processDue(now = Date.now()): number {
  const db = getCrm();
  const due = db.leads.filter(
    (l) => l.agentNextRunAt !== null && l.agentNextRunAt <= now && l.agentRunStatus === "scheduled",
  );
  let ran = 0;
  for (const item of due) {
    if (runStep(item.id, now)) ran++;
  }
  // release expired human pauses (default 24 h, §19.8)
  for (const lead of db.leads.filter((l) => l.agentPaused && l.pauseUntil && l.pauseUntil <= now)) {
    setAgentRun(lead.id, { agentPaused: false, pauseUntil: undefined });
  }
  return ran;
}

function runStep(leadId: string, now: number): boolean {
  const lead = leadById(leadId);
  if (!lead) return false;
  const configRaw = agentConfigOf(lead.pipelineId);
  if (!configRaw) {
    setAgentRun(leadId, { agentRunStatus: "stopped", agentNextRunAt: null, agentStoppedReason: "No agent configured" });
    return false;
  }
  const config = dayRoll(configRaw);
  if (config.dayStamp !== configRaw.dayStamp) persistDayRoll(config);

  // §9.1 — the org-wide kill switch outranks every pipeline control.
  const orgPause = getCrm().orgAgentPause;
  if (orgPause) {
    setAgentRun(leadId, {
      agentRunStatus: "held",
      agentNextRunAt: null,
      agentStoppedReason: `Agent paused org-wide by ${orgPause.by}`,
    });
    return false;
  }
  if (config.paused || !config.enabled) {
    setAgentRun(leadId, {
      agentRunStatus: "held",
      agentNextRunAt: null,
      agentStoppedReason: config.pauseReason || "Agent paused",
    });
    return false;
  }
  if (lead.agentPaused && (!lead.pauseUntil || lead.pauseUntil > now)) {
    setAgentRun(leadId, { agentRunStatus: "held", agentNextRunAt: null, agentStoppedReason: "Paused by human" });
    return false;
  }

  const steps = activeSteps(config.id);
  const step = steps[lead.agentStepIndex];
  if (!step) {
    setAgentRun(leadId, { agentRunStatus: "done", agentNextRunAt: null, agentStoppedReason: "Playbook complete" });
    return false;
  }

  if (step.condition === "verified" && lead.verificationStatus !== "verified") {
    scheduleNext(leadId, config, lead.agentStepIndex, now);
    return true;
  }
  if (step.condition === "unverified" && lead.verificationStatus === "verified") {
    scheduleNext(leadId, config, lead.agentStepIndex, now);
    return true;
  }
  if (step.channel === "wait") {
    scheduleNext(leadId, config, lead.agentStepIndex, now);
    return true;
  }

  const channel: Channel | null =
    step.channel === "sms" || step.channel === "call" || step.channel === "email" ? step.channel : null;
  const body = step.body ? render(step.body, lead, config) : "";

  const gate = policyGate({ config, lead, channel, body: channel ? body : undefined, isTest: config.testMode });

  if (gate.decision === "blocked") {
    recordBlock(lead, config, step, channel, gate.reason ?? "Blocked by policy", gate.rescheduleAt);
    return true;
  }

  if (gate.decision === "needs_approval") {
    const action = makeAction(lead, config, step, channel, body, now, "needs_approval", gate.reason);
    pushAction(action);
    pushApproval({
      id: uid("apr"),
      agentActionId: action.id,
      leadId: lead.id,
      status: "pending",
      createdAt: now,
    });
    setAgentRun(lead.id, { agentRunStatus: "awaiting_approval", agentNextRunAt: null });
    return true;
  }

  // allowed → execute
  pushAction(makeAction(lead, config, step, channel, body, now, "allowed"));
  const cost = costOfChannel(channel);
  if (cost > 0) {
    pushLedger({
      id: uid("led"),
      agentActionId: "",
      leadId: lead.id,
      units: 1,
      unitType: channel === "sms" ? "sms_segment" : channel === "email" ? "email" : "call_minute",
      cost,
      at: now,
    });
    bumpDayCount(config.id, channel);
  }
  pushRun({
    id: uid("run"),
    leadId: lead.id,
    agentConfigId: config.id,
    configVersion: config.publishedVersion,
    triggerEvent: `playbook:${step.label}`,
    stateBefore: lead.agentState,
    stateAfter: lead.agentState,
    model: "simulated-llm",
    promptVersion: "agent-v1",
    cost,
    traceId: `${lead.id}-${now.toString(36)}`,
    at: now,
  });
  if (channel) touchContacted(lead.id, now);

  if (step.channel === "call") {
    const outcome = simulateCallOutcome();
    applyCallOutcome(lead.id, config, outcome, now);
    const after = leadById(lead.id);
    if (after && after.agentRunStatus === "scheduled") {
      scheduleNext(lead.id, config, lead.agentStepIndex, now);
    }
    return true;
  }

  if (step.channel === "task") {
    addTask({
      leadId: lead.id,
      type: "follow_up",
      title: body || "Agent follow-up",
      dueAt: now + 3600 * 1000,
    });
  }

  scheduleNext(lead.id, config, lead.agentStepIndex, now);
  return true;
}

// ─── Verification call simulation (§6.3 outcome enum) ────────────────────────

export function simulateCallOutcome(): CallOutcome {
  const roll = Math.random();
  if (roll < 0.42) return "verified";
  if (roll < 0.66) return "no_answer";
  if (roll < 0.78) return "voicemail";
  if (roll < 0.85) return "callback_requested";
  if (roll < 0.9) return "declined";
  if (roll < 0.94) return "wrong_person";
  if (roll < 0.97) return "invalid_number";
  if (roll < 0.99) return "do_not_contact";
  return "needs_human";
}

/** Agent-initiated move — falls back to an owner task when required fields are missing (AG-14). */
function agentMove(leadId: string, laneId: string | undefined, reason: string, amount?: number): void {
  if (!laneId) return;
  const lead = leadById(leadId);
  const lane = laneById(laneId);
  if (!lead || !lane || lead.laneId === laneId) return;
  const won = lane.stageKind === "won";
  const res = moveLead({
    leadId,
    toLaneId: laneId,
    reason,
    amount: won ? amount ?? 0 : undefined,
    movedByType: "agent",
    movedByName: "AI agent",
  });
  if (!res.ok) {
    addTask({
      leadId,
      type: "follow_up",
      title: `AI agent couldn’t move lead to “${lane.name}” — complete the required field`,
      dueAt: Date.now() + 15 * 60 * 1000,
    });
  }
}

/**
 * Voice plan §19 step 5 — agent-placed calls land in the voice call log too, so minutes,
 * wallet debit, caps, transcripts and cost breakdowns cover every call (not just the
 * Voice-tab test calls). Without a provider connection there is nothing to bill against.
 */
export function recordAgentVoiceCall(leadId: string, config: AgentConfig, outcome: CallOutcome, now: number): VoiceCallSession | null {
  const lead = leadById(leadId);
  const v = config.voiceSetup;
  const conn = voiceConnectionOf(v?.connectionId ?? "");
  if (!lead || !conn) return null;
  const durationS = outcome === "no_answer" ? 18 : outcome === "voicemail" ? 14 : 45;
  const est = estimateVoiceCost(config, { secondsPerCall: durationS });
  const budget = latencyBudget(config);
  const part = (key: string) => budget.parts.find((p) => p.key === key)?.ms ?? 0;
  const costs: VoiceCallCost[] = est.breakdown.map((l) => ({
    component: l.key,
    units: l.units,
    unitType: l.unitType,
    unitPrice: l.unitPrice,
    multiplier: l.multiplier,
    amount: l.amount,
  }));
  const session: VoiceCallSession = {
    id: uid("call"),
    pipelineId: config.pipelineId,
    agentConfigId: config.id,
    configVersion: config.publishedVersion,
    leadId: lead.id,
    leadName: lead.name,
    provider: conn.provider,
    connectionId: conn.id,
    providerCallId: `${conn.provider}_call_${uid("p").slice(2, 10)}`,
    toNumber: lead.phone || "(no number)",
    language: v.language,
    startedAt: now - durationS * 1000,
    endedAt: now,
    durationS,
    status: "completed",
    outcome,
    endReason: outcome === "voicemail" ? "voicemail" : outcome === "no_answer" ? "silence_timeout" : "completed",
    voicemailDetected: outcome === "voicemail",
    recordingUrl: v.recordingEnabled ? `provider://recordings/${uid("r").slice(2, 10)}` : null,
    turns: [],
    toolCalls: [],
    costs,
    costTotal: est.perCall,
    // Simulated provider-reported cost — reconciliation flags variance above 5% (§12.4).
    providerCost: Math.round(est.perCall * (1 + (Math.random() * 0.08 - 0.04)) * 100) / 100,
    latency: {
      waitMs: part("wait"),
      sttMs: part("stt"),
      llmTtftMs: part("llm"),
      toolMs: part("tool"),
      ttsTtfbMs: part("tts"),
      networkMs: part("network"),
      p50Ms: budget.totalMs,
      p95Ms: budget.p95EstimateMs,
    },
    fallbackModelUsed: false,
    policyBlocks: [],
    disclosurePresent: firstMessageDisclosureOk(config),
    isTest: false,
    triggeredBy: "AI agent — playbook call step",
  };
  recordVoiceCall(session);
  return session;
}

function applyCallOutcome(leadId: string, config: AgentConfig, outcome: CallOutcome, now: number): void {
  const lead = leadById(leadId);
  if (!lead) return;
  const map = config.stageMap;
  const offerPrice = config.allowedOffers[0]?.price;

  logCall({
    leadId,
    method: "ai_agent",
    numberDialed: lead.phone || "(no number)",
    startedAt: now - 45000,
    endedAt: now,
    durationS: 45,
    disposition: dispositionFor(outcome),
    outcome,
    notes: outcomeNote(outcome),
    byAgent: true,
    userName: "AI agent",
  });

  // Voice plan §14 — the same call also lands in the voice log (minutes, wallet, costs).
  recordAgentVoiceCall(leadId, config, outcome, now);

  switch (outcome) {
    case "verified":
      setVerification(leadId, "verified", now);
      agentMove(leadId, map.verified_interested, "Verification call: verified & interested", offerPrice);
      setAgentRun(leadId, { agentState: "VERIFIED" });
      break;
    case "no_answer":
    case "voicemail":
      agentMove(leadId, map.no_answer, `Call outcome: ${outcome}`);
      setAgentRun(leadId, { agentState: "UNVERIFIED" });
      break;
    case "callback_requested": {
      const dueAt = nextBusinessSlot();
      addTask({ leadId, type: "callback", title: `Requested callback — ${lead.name}`, dueAt });
      agentMove(leadId, map.callback_requested, "Lead asked for a callback");
      setAgentRun(leadId, {
        agentRunStatus: "held",
        agentNextRunAt: null,
        agentStoppedReason: "Callback scheduled",
        nextTaskDueAt: dueAt,
      });
      break;
    }
    case "invalid_number":
    case "wrong_person":
      setVerification(leadId, outcome === "invalid_number" ? "invalid" : "wrong_person", now);
      setLeadFlag(leadId, "check_contact", true);
      agentMove(leadId, map.invalid, `Call outcome: ${outcome}`);
      setAgentRun(leadId, {
        agentRunStatus: "stopped",
        agentNextRunAt: null,
        agentStoppedReason: "Invalid number — calls/SMS stopped",
      });
      break;
    case "declined": {
      agentMove(leadId, map.declined, "Declined on verification call");
      const confirmBody = "No problem at all — we won't keep following up. Reply STOP any time.";
      const gate = policyGate({ config, lead, channel: "sms", body: confirmBody });
      if (gate.decision === "allowed") {
        pushAction({
          id: uid("act"),
          leadId,
          agentConfigId: config.id,
          actionType: "send_sms",
          channel: "sms",
          direction: "outbound",
          payload: { to: lead.phone, body: confirmBody },
          idempotencyKey: `${lead.id}:declined-confirm:${now}`,
          policyDecision: "allowed",
          status: "sent",
          executedAt: now,
          cost: UNIT_COSTS.sms_segment,
          at: now,
        });
        pushLedger({ id: uid("led"), agentActionId: "", leadId, units: 1, unitType: "sms_segment", cost: UNIT_COSTS.sms_segment, at: now });
        bumpDayCount(config.id, "sms");
      }
      setAgentRun(leadId, { agentRunStatus: "stopped", agentNextRunAt: null, agentStoppedReason: "Declined" });
      break;
    }
    case "do_not_contact": {
      if (lead.phone) {
        suppress({ channel: "sms", value: lead.phone, identifierType: "phone", reason: "opt_out", leadId });
        suppress({ channel: "call", value: lead.phone, identifierType: "phone", reason: "dnd", leadId });
      }
      if (lead.email) suppress({ channel: "email", value: lead.email, identifierType: "email", reason: "opt_out", leadId });
      setAgentRun(leadId, { agentRunStatus: "stopped", agentNextRunAt: null, agentStoppedReason: "Do not contact" });
      break;
    }
    case "needs_human":
      handoff(leadId, "Call outcome: needs human");
      break;
  }
}

function dispositionFor(outcome: CallOutcome): Disposition {
  switch (outcome) {
    case "verified":
      return "connected_interested";
    case "declined":
      return "connected_not_interested";
    case "callback_requested":
      return "call_later";
    case "voicemail":
      return "voicemail_left";
    case "invalid_number":
      return "invalid_number";
    case "wrong_person":
      return "wrong_number";
    case "do_not_contact":
      return "do_not_contact";
    default:
      return "no_answer";
  }
}

function outcomeNote(outcome: CallOutcome): string {
  const disclosure = "AI disclosure played at call start. ";
  const text: Record<CallOutcome, string> = {
    verified: "Verified identity and interest.",
    no_answer: "No answer — will retry per cadence.",
    voicemail: "Voicemail left with approved short message.",
    invalid_number: "Number invalid — contact details need checking.",
    wrong_person: "Reached the wrong person.",
    callback_requested: "Lead asked for a callback.",
    declined: "Not interested right now.",
    do_not_contact: "Lead asked not to be contacted again.",
    needs_human: "Requested a human — handing off.",
  };
  return disclosure + text[outcome];
}

function nextBusinessSlot(): number {
  const d = new Date();
  if (d.getHours() >= 18) d.setDate(d.getDate() + 1);
  d.setHours(10, 0, 0, 0);
  if (d.getTime() <= Date.now()) d.setHours(d.getHours() + 2);
  return d.getTime();
}

export function handoff(leadId: string, reason: string): void {
  const lead = leadById(leadId);
  if (!lead) return;
  const now = Date.now();
  const cfg = agentConfigOf(lead.pipelineId);
  pushAction({
    id: uid("act"),
    leadId,
    agentConfigId: cfg?.id ?? "",
    configVersion: cfg?.publishedVersion,
    actionType: "handoff",
    direction: "outbound",
    payload: { summary: reason },
    idempotencyKey: `${lead.id}:handoff:${now}`,
    policyDecision: "allowed",
    status: "sent",
    executedAt: now,
    cost: 0,
    at: now,
  });
  setLeadFlag(leadId, "needs_human", true);
  setAgentRun(leadId, {
    agentRunStatus: "held",
    agentNextRunAt: null,
    agentPaused: true,
    pauseUntil: now + 24 * 3600 * 1000,
    agentStoppedReason: `Handoff: ${reason}`,
  });
  addNote(leadId, `🤖 AI agent handed off this lead — ${reason}. Recommended next step: call the lead personally.`);
  addTask({ leadId, type: "follow_up", title: `Review handoff — ${reason}`, dueAt: now + 1800000 });
}

// ─── Inbound replies (stop conditions, AG-9) ─────────────────────────────────

export function handleInboundReply(leadId: string, text: string): void {
  const lead = leadById(leadId);
  const config = lead ? agentConfigOf(lead.pipelineId) : null;
  const now = Date.now();
  if (!lead) return;
  const lower = text.toLowerCase();

  pushAction({
    id: uid("act"),
    leadId,
    agentConfigId: config?.id ?? "",
    actionType: "inbound_reply",
    channel: "sms",
    direction: "inbound",
    payload: { body: text, to: lead.phone },
    idempotencyKey: `${lead.id}:in:${now}`,
    policyDecision: "allowed",
    status: "delivered",
    cost: 0,
    at: now,
  });

  // §7.1.4 — keyword list is configured per agent (incl. local-language variants).
  const keyword = (config?.optOut.keywords?.length ? config.optOut.keywords : DEFAULT_OPT_OUT_KEYWORDS).find((k) =>
    lower.includes(k.toLowerCase()),
  );
  if (keyword) {
    const res = handleOptOut(leadId, keyword, "sms");
    if (res.ok && res.reply) addNote(leadId, `Auto-reply sent: "${res.reply}"`);
    setAgentRun(leadId, { agentRunStatus: "stopped", agentNextRunAt: null, agentStoppedReason: `Opted out (${keyword.toUpperCase()})` });
    return;
  }

  if (/human|person|speak to someone/.test(lower) && !/interested|call me/.test(lower)) {
    handoff(leadId, "Lead asked for a human");
    return;
  }

  const interested = /interested|yes|sure|count me|book|send it|go ahead/.test(lower);
  setAgentRun(leadId, { agentRunStatus: "stopped", agentNextRunAt: null, agentStoppedReason: "Reply received — follow-ups stopped" });
  addNote(leadId, `Lead replied: “${text}”`);
  if (interested && config) {
    const target = config.stageMap.reply_interested ?? config.stageMap.verified_interested;
    if (target) agentMove(leadId, target, "Lead replied: interested");
    setAgentRun(leadId, { agentState: "NURTURING" });
  }
}

// ─── Approvals (§9.4 / AG-12) ────────────────────────────────────────────────

export function decideApproval(
  approvalId: string,
  decision: "approve" | "reject",
  editedBody?: string,
  reason?: string,
): { ok: boolean; error?: string } {
  // CFG-14 — approving or rejecting agent actions needs agent.approve.
  if (!can("agent.approve")) return { ok: false, error: "Needs “Approve actions” permission." };
  const db = getCrm();
  const approval = db.approvals.find((a) => a.id === approvalId);
  if (!approval || approval.status !== "pending") return { ok: false, error: "Approval not found." };
  const action = db.actions.find((a) => a.id === approval.agentActionId);
  const lead = approval.leadId ? leadById(approval.leadId) : undefined;
  if (!action || !lead) return { ok: false, error: "Action not found." };
  const config = agentConfigOf(lead.pipelineId);
  if (!config) return { ok: false, error: "Agent config missing." };
  const now = Date.now();

  if (decision === "reject") {
    updateApproval(approvalId, { status: "rejected", reason, decidedAt: now, decidedBy: currentUserName(db) });
    updateAction(action.id, { status: "cancelled", policyReason: reason ? `Rejected: ${reason}` : "Rejected by owner" });
    setAgentRun(lead.id, { agentRunStatus: "stopped", agentNextRunAt: null, agentStoppedReason: "Approval rejected" });
    return { ok: true };
  }

  const body = editedBody ?? action.payload.body ?? "";
  const gate = policyGate({
    config,
    lead,
    channel: action.channel ?? null,
    body,
    discountPct: action.payload.discountPct,
    amount: action.payload.amount,
    isTest: action.payload.sandbox,
  });
  if (gate.decision !== "allowed") {
    return { ok: false, error: gate.reason ?? "Still blocked by policy" };
  }

  const cost = costOfChannel(action.channel ?? null);
  updateApproval(approvalId, {
    status: editedBody ? "edited" : "approved",
    editedPayload: editedBody ? { ...action.payload, body: editedBody } : undefined,
    decidedAt: now,
    decidedBy: currentUserName(db),
  });
  updateAction(action.id, {
    status: "sent",
    approvedBy: currentUserName(db),
    approvedAt: now,
    executedAt: now,
    cost,
    payload: { ...action.payload, body: editedBody ?? action.payload.body },
  });
  if (cost > 0) {
    pushLedger({
      id: uid("led"),
      agentActionId: action.id,
      leadId: lead.id,
      units: 1,
      unitType: action.channel === "sms" ? "sms_segment" : "email",
      cost,
      at: now,
    });
    if (action.channel) bumpDayCount(config.id, action.channel);
  }
  bumpApprovalsUsed(config.id);
  if (action.channel) touchContacted(lead.id, now);

  const steps = activeSteps(config.id);
  const idx = steps.findIndex((s) => s.order === action.stepIndex);
  const fresh = leadById(lead.id);
  if (fresh && fresh.agentRunStatus === "awaiting_approval") {
    setAgentRun(lead.id, { agentRunStatus: "scheduled", agentNextRunAt: now, agentStepIndex: idx >= 0 ? idx : fresh.agentStepIndex });
  }
  scheduleNext(lead.id, config, idx >= 0 ? idx : 0, now);
  return { ok: true };
}

function currentUserName(db: ReturnType<typeof getCrm>): string {
  return db.users.find((u) => u.id === db.currentUserId)?.name ?? "Owner";
}

// ─── Enable / kill switch / test (§9.2, AG-18, AG-19) ────────────────────────

export interface ChecklistItem {
  key: string;
  label: string;
  ok: boolean;
  hint?: string;
}

export function readinessChecklist(pipelineId: string): ChecklistItem[] {
  const db = getCrm();
  const config = db.agentConfigs.find((c) => c.pipelineId === pipelineId);
  const lanes = db.lanes.filter((l) => l.pipelineId === pipelineId);
  const profile = config?.businessProfile;
  let consentOnPages = false;
  let hasLinkedPage = false;
  try {
    const raw = typeof window !== "undefined" ? getFunnelsRaw() : null;
    if (raw) {
      const funnels = JSON.parse(raw) as Record<string, Record<string, unknown>>;
      for (const page of Object.values(funnels)) {
        if (page && typeof page === "object" && page.pipelineId === pipelineId) {
          hasLinkedPage = true;
          if (page.formConsentEnabled !== false) consentOnPages = true;
        }
      }
    }
  } catch {
    /* ignore */
  }
  const channels = config?.channels;
  const enabled = channels ? (["sms", "voice", "email"] as const).filter((k) => channels[k]?.enabled) : [];
  let hint = "No channel enabled";
  let channelOk = false;
  if (enabled.length > 0) {
    const key = enabled[0];
    const val = key === "sms" ? channels!.sms.senderId : key === "voice" ? channels!.voice.number : channels!.email.from;
    channelOk = !!val.trim();
    hint = channelOk ? `${key.toUpperCase()} verified` : `${key.toUpperCase()} detail missing`;
  }
  return [
    { key: "channel", label: "At least one channel connected & verified", ok: channelOk, hint },
    {
      key: "consent",
      label: "Consent control present on linked pages",
      ok: hasLinkedPage ? consentOnPages : true,
      hint: hasLinkedPage
        ? consentOnPages
          ? "Consent checkbox live"
          : "Enable consent in Lead Magnet → Form fields"
        : "No linked page yet",
    },
    {
      key: "terminal",
      label: "Won & Lost stages exist",
      ok: lanes.some((l) => l.stageKind === "won") && lanes.some((l) => l.stageKind === "lost"),
      hint: undefined,
    },
    {
      key: "profile",
      label: "Business profile filled",
      ok: !!(profile?.businessName && profile.offerSummary),
      hint: profile?.businessName ? undefined : "Set business name & offer in the wizard",
    },
    { key: "quiet", label: "Quiet hours configured", ok: !!config?.quietHours.enabled },
    {
      key: "budget",
      label: "Monthly budget set",
      ok: !!config && config.monthlyBudget > 0,
      hint: config?.monthlyBudget ? `₹${config.monthlyBudget}/mo` : undefined,
    },
    { key: "test", label: "Test action sent", ok: !!config?.testSent, hint: config?.testSent ? undefined : "Send a test in the wizard" },
  ];
}

export function canEnableAgent(pipelineId: string): { ok: boolean; missing: ChecklistItem[] } {
  const missing = readinessChecklist(pipelineId).filter((i) => !i.ok);
  return { ok: missing.length === 0, missing };
}

export function testSend(pipelineId: string, channel: Channel): { ok: boolean; error?: string } {
  const config = agentConfigOf(pipelineId);
  if (!config) return { ok: false, error: "No agent configured." };
  if (!channelCfg(config, channel).enabled) return { ok: false, error: `${channel.toUpperCase()} channel is not enabled.` };
  const now = Date.now();
  const body =
    channel === "email"
      ? `Hi — this is a test of your AI agent's ${channel.toUpperCase()} channel. Nothing was sent to real leads.`
      : `Test message from ${config.businessProfile.businessName || "your business"} (AI agent sandbox — sent to you only).`;
  pushAction({
    id: uid("act"),
    leadId: "",
    agentConfigId: config.id,
    actionType: channel === "sms" ? "send_sms" : channel === "email" ? "send_email" : "place_call",
    channel: channel ?? undefined,
    direction: "outbound",
    payload: { to: "(your number — test)", body, sandbox: true },
    idempotencyKey: `test:${config.id}:${channel}:${now}`,
    policyDecision: "allowed",
    status: "sent",
    executedAt: now,
    cost: 0,
    at: now,
  });
  setTestSent(config.id);
  return { ok: true };
}

export function killSwitch(pipelineId: string): { ok: boolean; error?: string } {
  const res = setAgentPaused(pipelineId, true, "Kill switch — queued actions cancelled");
  if (!res.ok) return res;
  const db = getCrm();
  for (const lead of db.leads.filter((l) => l.pipelineId === pipelineId && l.agentRunStatus === "scheduled")) {
    setAgentRun(lead.id, { agentRunStatus: "held", agentNextRunAt: null, agentStoppedReason: "Agent paused (kill switch)" });
  }
  return { ok: true };
}

export function resumeAgentPipeline(pipelineId: string): { ok: boolean; error?: string } {
  const res = setAgentPaused(pipelineId, false);
  if (!res.ok) return res;
  const db = getCrm();
  for (const lead of db.leads.filter(
    (l) =>
      l.pipelineId === pipelineId &&
      !l.agentPaused &&
      !l.doNotContact &&
      l.agentRunStatus === "held" &&
      l.agentStoppedReason === "Agent paused (kill switch)",
  )) {
    setAgentRun(lead.id, { agentRunStatus: "scheduled", agentNextRunAt: Date.now(), agentStoppedReason: undefined });
  }
  return { ok: true };
}

export function startAgentOnOpenLeads(pipelineId: string): number {
  const config = agentConfigOf(pipelineId);
  if (!config || !config.enabled || config.paused) return 0;
  const db = getCrm();
  const lanes = db.lanes.filter((l) => l.pipelineId === pipelineId);
  const terminal = new Set(
    lanes.filter((l) => l.stageKind === "won" || l.stageKind === "lost" || l.stageKind === "parked").map((l) => l.id),
  );
  const targets = db.leads.filter(
    (l) =>
      l.pipelineId === pipelineId &&
      !terminal.has(l.laneId) &&
      !l.doNotContact &&
      !l.agentPaused &&
      l.agentRunStatus !== "scheduled" &&
      l.agentRunStatus !== "awaiting_approval" &&
      // AC7 — never queue a lead that no enabled channel can legally reach.
      leadReachable(config, l, db) &&
      // CFG-12/13 — pilot: new leads only unless backfill was opted in at launch.
      !(config.launchedAt && config.newLeadsOnly && !config.backfillEnabled && l.createdAt < config.launchedAt),
  );
  const now = Date.now();
  targets.forEach((lead, i) => {
    setAgentRun(lead.id, {
      agentRunStatus: "scheduled",
      agentNextRunAt: now + i * 300,
      agentStepIndex: 0,
      agentStoppedReason: undefined,
    });
  });
  return targets.length;
}

// ─── Human takeover (§19.8) ──────────────────────────────────────────────────

export function takeoverLead(leadId: string): void {
  setAgentRun(leadId, {
    agentPaused: true,
    pauseUntil: Date.now() + 24 * 3600 * 1000,
    agentRunStatus: "held",
    agentNextRunAt: null,
    agentStoppedReason: "Paused by human (takeover)",
  });
}

export function resumeLeadAgent(leadId: string): void {
  const lead = leadById(leadId);
  if (!lead) return;
  const config = agentConfigOf(lead.pipelineId);
  if (!config || !config.enabled || config.paused) return;
  setAgentRun(leadId, {
    agentPaused: false,
    pauseUntil: undefined,
    agentRunStatus: "scheduled",
    agentNextRunAt: Date.now(),
    agentStoppedReason: undefined,
  });
}

export function forceRunLead(leadId: string): { ok: boolean; error?: string; alreadyQueued?: boolean } {
  // §9.6 — requires permission, never bypasses policy (the gate runs at execution).
  if (!can("agent.configure")) return { ok: false, error: "Needs “Configure agent” permission." };
  const db = getCrm();
  const lead = leadById(leadId);
  if (!lead) return { ok: false, error: "Lead not found." };
  if (lead.doNotContact) return { ok: false, error: "Lead is marked do-not-contact." };
  const lane = db.lanes.find((l) => l.id === lead.laneId);
  if (lane && (lane.stageKind === "won" || lane.stageKind === "lost")) return { ok: false, error: "Lead is in a terminal stage." };
  if (isSuppressed(db, "sms", lead) && isSuppressed(db, "call", lead) && isSuppressed(db, "email", lead)) {
    return { ok: false, error: "Lead is suppressed on every channel." };
  }
  // Idempotent per (lead, step) — a second click never queues a second send.
  if (lead.agentRunStatus === "scheduled") return { ok: true, alreadyQueued: true };
  setAgentRun(leadId, {
    agentRunStatus: "scheduled",
    agentNextRunAt: Date.now(),
    agentPaused: false,
    pauseUntil: undefined,
    agentStoppedReason: undefined,
  });
  return { ok: true };
}

/** Create or replace an agent config for a pipeline (used by the wizard). */
export function initAgentConfig(pipelineId: string, template: PlaybookTemplateKey = "verify_only"): AgentConfig {
  const existing = agentConfigOf(pipelineId);
  if (existing) return existing;
  // The starting values come from the AI Sales Agent's published settings (Admin > AI agents); today's values until then.
  const start = getSalesRules().defaults;
  const id = uid("agent");
  const config: AgentConfig = {
    id,
    pipelineId,
    enabled: false,
    paused: false,
    testMode: false,
    goal: "book_meeting",
    autonomyLevel: 1,
    approvalsRequiredUntil: start.approvalsRequiredUntil,
    approvalsUsed: 0,
    playbookTemplate: template,
    speed: "fast",
    businessProfile: {
      businessName: "",
      offerSummary: "",
      tone: "friendly",
      language: "English",
      signature: "",
      links: "",
      faq: [],
    },
    channels: {
      sms: { enabled: false, senderId: "" },
      voice: { enabled: false, number: "" },
      email: { enabled: false, from: "" },
    },
    quietHours: { enabled: true, start: start.quietStart, end: start.quietEnd },
    maxTouches: start.maxTouches,
    dailyCaps: { ...start.dailyCaps },
    dayStamp: todayStamp(),
    dayCounts: { sms: 0, call: 0, email: 0 },
    maxDiscountPct: start.maxDiscountPct,
    priceFloor: 0,
    allowedOffers: [],
    monthlyBudget: start.monthlyBudget,
    handoffAboveAmount: start.handoffAboveAmount,
    stageMap: defaultStageMap(pipelineId),
    testSent: false,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    channelStatus: { sms: "not_connected", voice: "not_connected", email: "not_connected" },
    smsTemplatesApproved: false,
    smsProvider: "none",
    smsRegion: "in",
    senderIdStatus: "pending",
    smsTemplates: starterSmsTemplates(id),
    optOut: { keywords: [...DEFAULT_OPT_OUT_KEYWORDS], autoReply: DEFAULT_OPT_OUT_REPLY },
    emailSender: { name: "", replyTo: "", inboxRouting: true },
    emailWarmup: { enabled: true, dailyCap: 50, bouncePct: 3, complaintPct: 0.5 },
    emailAuth: { spf: false, dkim: false, dmarc: false },
    disclosureText: DEFAULT_DISCLOSURE,
    voiceSetup: mergeVoiceSetup({ callerId: "" }),
    emailFooter: { businessName: "", address: "", unsubscribe: true },
    tools: { calendar: false, payment: false },
    publishedVersion: 0,
    draftDirty: false,
    launchedAt: null,
    tests: { simulator: false, ownerSend: false, dryRun: false, redTeam: false, voiceCall: false },
    bannedClaims: [...DEFAULT_BANNED_CLAIMS],
    dailyLeadCap: 20,
    newLeadsOnly: true,
    backfillEnabled: false,
    handoffTo: "",
    twoPersonApproval: false,
  };
  upsertAgentConfig(config);
  upsertPlaybook(config.id, defaultPlaybookSteps(config).map((s) => ({ ...s, id: uid("step") })));
  return config;
}

// ─── Agent health sweep (§14 observability) ─────────────────────────────────

let lastHealthSweep = 0;
const money = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

/**
 * Periodic threshold checks that raise the §14 alerts (budget 80 %/100 %,
 * approval backlog, degraded channels). Deduplicated by pushAlert.
 */
export function healthSweep(force = false): void {
  const now = Date.now();
  if (!force && now - lastHealthSweep < 60_000) return;
  lastHealthSweep = now;
  const db = getCrm();
  const pipeName = (id: string) => db.pipelines.find((p) => p.id === id)?.name ?? "Pipeline";

  for (const c of db.agentConfigs) {
    if (!c.enabled) continue;

    if (c.monthlyBudget > 0) {
      const spend = monthSpend(c.pipelineId);
      const pct = Math.round((spend / c.monthlyBudget) * 100);
      if (pct >= 100) {
        pushAlert({
          kind: "budget",
          severity: "critical",
          title: "Budget exhausted",
          detail: `${money(spend)} of ${money(c.monthlyBudget)} spent this month on ${pipeName(c.pipelineId)} — outbound actions are held until the budget is raised.`,
          pipelineId: c.pipelineId,
        });
      } else if (pct >= 80) {
        pushAlert({
          kind: "budget",
          severity: "warning",
          title: "Budget at 80%",
          detail: `${pct}% of the monthly budget (${money(spend)} of ${money(c.monthlyBudget)}) is used on ${pipeName(c.pipelineId)}.`,
          pipelineId: c.pipelineId,
        });
      }
    }

    const pending = pendingApprovals(c.pipelineId).length;
    if (pending >= 5) {
      pushAlert({
        kind: "approval_backlog",
        severity: "warning",
        title: "Approval backlog",
        detail: `${pending} action${pending === 1 ? "" : "s"} waiting for approval on ${pipeName(c.pipelineId)} — the queue stops moving once it piles up.`,
        pipelineId: c.pipelineId,
      });
    }

    for (const k of ["sms", "voice", "email"] as const) {
      const st = c.channelStatus[k];
      if (st === "degraded" || st === "failed") {
        pushAlert({
          kind: "channel_degraded",
          severity: "warning",
          title: `${k.toUpperCase()} channel ${st}`,
          detail: `${pipeName(c.pipelineId)} — affected actions are held. Reconnect the channel in Channels.`,
          pipelineId: c.pipelineId,
        });
      }
    }
  }
}

// ─── Ticker ──────────────────────────────────────────────────────────────────

export function runAgentTick(): void {
  healthSweep();
  try {
    processDue();
  } catch {
    /* never break the UI */
  }
}

export function AgentTicker(): null {
  useEffect(() => {
    // The administrator's rules (banned terms, send window, tier, kill switch) are fetched here and refreshed every few minutes.
    void loadSalesRules(true);
    const rules = setInterval(() => void loadSalesRules(), 60_000);
    runAgentTick();
    const id = setInterval(runAgentTick, 1500);
    return () => { clearInterval(id); clearInterval(rules); };
  }, []);
  return null;
}

// ─── Selectors ───────────────────────────────────────────────────────────────

export function agentStatus(config: AgentConfig | null): { key: "on" | "paused" | "setup" | "off"; label: string } {
  if (!config) return { key: "off", label: "AI off" };
  if (config.paused) return { key: "paused", label: "AI paused" };
  if (config.enabled) return { key: "on", label: "AI on" };
  return { key: config.businessProfile.businessName ? "off" : "setup", label: config.businessProfile.businessName ? "AI off" : "Needs setup" };
}

export function agentOf(db: ReturnType<typeof getCrm>, pipelineId: string): AgentConfig | null {
  return db.agentConfigs.find((c) => c.pipelineId === pipelineId) ?? null;
}
