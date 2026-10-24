// AI Sales Agent engine (simulated channels + deterministic Policy Gate).
// The LLM layer is simulated: playbook templates produce structured proposals;
// the Policy Gate (consent · suppression · quiet hours · rate/budget · offer
// allow-list · autonomy) is real and authorizes every outbound action (§5–§6).

import { useEffect } from "react";
import { defaultPlaybookSteps, type PlaybookTemplateKey } from "./playbooks";
import {
  addLane,
  addNote,
  addTask,
  agentConfigOf,
  consentOf,
  DEFAULT_BANNED_CLAIMS,
  DEFAULT_DISCLOSURE,
  getCrm,
  isSuppressed,
  laneById,
  leadById,
  logCall,
  monthSpend,
  moveLead,
  pushAction,
  pushApproval,
  pushLedger,
  pushRun,
  registerLeadCaptureHook,
  setAgentPaused,
  setAgentRun,
  setLeadFlag,
  setVerification,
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
  setTestSent,
} from "./store";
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

export function policyGate(ctx: GateContext): GateResult {
  const { config, lead, channel } = ctx;
  const db = getCrm();

  if (ctx.isTest) {
    // Test mode (AG-19): routes to the owner only, never touches real leads.
    return { decision: "allowed" };
  }

  if (config.paused) return { decision: "blocked", reason: config.pauseReason || "Agent paused" };
  if (!config.enabled) return { decision: "blocked", reason: "Agent disabled on this pipeline" };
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
      if (channel === "call" && config.disclosureText.trim().length <= 20) {
        return { decision: "blocked", reason: "AI voice disclosure missing" };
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

  if (!isWithinQuietHours(config, Date.now())) {
    const at = nextQuietStart(config, new Date());
    return {
      decision: "blocked",
      reason: `Outside quiet hours — rescheduled for ${new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`,
      rescheduleAt: at,
    };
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
    const banned = [...BLOCKED_PHRASES, ...config.bannedClaims]
      .map((p) => p.trim().toLowerCase())
      .filter(Boolean);
    const hit = banned.find((p) => lower.includes(p));
    if (hit) return { decision: "blocked", reason: `Content policy: banned claim “${hit}”` };
  }

  if (ctx.offerName && config.allowedOffers.length > 0 && !config.allowedOffers.some((o) => o.name === ctx.offerName)) {
    return { decision: "blocked", reason: "Offer not in the allow-list" };
  }
  if (ctx.discountPct !== undefined && ctx.discountPct > config.maxDiscountPct) {
    return { decision: "needs_approval", reason: `Discount ${ctx.discountPct}% exceeds ceiling ${config.maxDiscountPct}%` };
  }
  if (ctx.amount !== undefined && config.handoffAboveAmount > 0 && ctx.amount > config.handoffAboveAmount) {
    return { decision: "needs_approval", reason: "Deal value above handoff threshold" };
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
  pushAction({
    id: uid("act"),
    leadId,
    agentConfigId: agentConfigOf(lead.pipelineId)?.id ?? "",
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

  if (/\bstop\b|unsubscribe|don'?t call|remove me|opt out/i.test(lower)) {
    if (lead.phone) {
      suppress({ channel: "sms", value: lead.phone, identifierType: "phone", reason: "opt_out", leadId });
      suppress({ channel: "call", value: lead.phone, identifierType: "phone", reason: "opt_out", leadId });
    }
    if (lead.email) suppress({ channel: "email", value: lead.email, identifierType: "email", reason: "opt_out", leadId });
    setAgentRun(leadId, { agentRunStatus: "stopped", agentNextRunAt: null, agentStoppedReason: "Opted out (STOP)" });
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
    const raw = typeof window !== "undefined" ? window.localStorage.getItem("cluvex:funnels") : null;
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

export function killSwitch(pipelineId: string): void {
  setAgentPaused(pipelineId, true, "Kill switch — queued actions cancelled");
  const db = getCrm();
  for (const lead of db.leads.filter((l) => l.pipelineId === pipelineId && l.agentRunStatus === "scheduled")) {
    setAgentRun(lead.id, { agentRunStatus: "held", agentNextRunAt: null, agentStoppedReason: "Agent paused (kill switch)" });
  }
}

export function resumeAgentPipeline(pipelineId: string): void {
  setAgentPaused(pipelineId, false);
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

export function forceRunLead(leadId: string): void {
  const lead = leadById(leadId);
  if (!lead) return;
  setAgentRun(leadId, {
    agentRunStatus: "scheduled",
    agentNextRunAt: Date.now(),
    agentPaused: false,
    pauseUntil: undefined,
    agentStoppedReason: undefined,
  });
}

/** Create or replace an agent config for a pipeline (used by the wizard). */
export function initAgentConfig(pipelineId: string, template: PlaybookTemplateKey = "verify_only"): AgentConfig {
  const existing = agentConfigOf(pipelineId);
  if (existing) return existing;
  const config: AgentConfig = {
    id: uid("agent"),
    pipelineId,
    enabled: false,
    paused: false,
    testMode: false,
    goal: "book_meeting",
    autonomyLevel: 1,
    approvalsRequiredUntil: 25,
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
    quietHours: { enabled: true, start: "09:00", end: "20:00" },
    maxTouches: 8,
    dailyCaps: { sms: 3, call: 2, email: 3 },
    dayStamp: todayStamp(),
    dayCounts: { sms: 0, call: 0, email: 0 },
    maxDiscountPct: 10,
    priceFloor: 0,
    allowedOffers: [],
    monthlyBudget: 2000,
    handoffAboveAmount: 50000,
    stageMap: defaultStageMap(pipelineId),
    testSent: false,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    channelStatus: { sms: "not_connected", voice: "not_connected", email: "not_connected" },
    smsTemplatesApproved: false,
    emailAuth: { spf: false, dkim: false, dmarc: false },
    disclosureText: DEFAULT_DISCLOSURE,
    emailFooter: { address: "", unsubscribe: true },
    tools: { calendar: false, payment: false },
    publishedVersion: 0,
    draftDirty: false,
    launchedAt: null,
    tests: { simulator: false, ownerSend: false, dryRun: false },
    bannedClaims: [...DEFAULT_BANNED_CLAIMS],
    dailyLeadCap: 20,
    newLeadsOnly: true,
    backfillEnabled: false,
    handoffTo: "",
  };
  upsertAgentConfig(config);
  upsertPlaybook(config.id, defaultPlaybookSteps(config).map((s) => ({ ...s, id: uid("step") })));
  return config;
}

// ─── Ticker ──────────────────────────────────────────────────────────────────

export function runAgentTick(): void {
  try {
    processDue();
  } catch {
    /* never break the UI */
  }
}

export function AgentTicker(): null {
  useEffect(() => {
    runAgentTick();
    const id = setInterval(runAgentTick, 1500);
    return () => clearInterval(id);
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
