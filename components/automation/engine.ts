// Automation — realtime run engine (plan §11 execution, §11.2 Policy Gate,
// §9 Global Guards, §12 simulation is in graph.ts).
//
// Runs advance against wall-clock time: timers fire from `processWorkflowDue`
// (driven by a 2 s ticker in the UI), inbound events resolve waiting tokens via
// `workflowEvent`, and every outbound node passes the workflow Policy Gate
// (consent · suppression · quiet hours · frequency caps · budget · voice caps).
// Provider round-trips are the seam: sends and call attempts are recorded as
// node executions and wait for the provider events (`message.delivered`,
// `message.replied`, `call.outcome`) exactly as they would in production.

import type {
  NodeExecution,
  RunEvent,
  WfExecStatus,
  WfGuardAction,
  WfGuardRule,
  WfInboundEvent,
  WfNode,
  WfRunStatus,
  WfToken,
  Workflow,
  WorkflowGraph,
  WorkflowRun,
} from "./types";
import { WF_COST_PER_TOUCH, OTHERWISE_PORT, channelOf, isChannel, nodeDef, outcomeGroupOf, outputsOf } from "./catalog";
import { emptyGraph, nodeMap, outgoing, triggersOf, validateGraph } from "./graph";
import { resolveOutcomeEdge } from "./graph";
import { WF_RECIPES, buildRecipeGraph, recipeByKey } from "./recipes";
import {
  addNote,
  addTask,
  agentConfigOf,
  assignLead,
  consentOf,
  getCrm,
  isSuppressed,
  laneById,
  leadById,
  monthSpend,
  moveLead,
  nodeExecutionsFor,
  nodeExecutionsOf,
  pushAlert,
  pushWorkflowRunEvent,
  setDoNotContact,
  setLeadFlag,
  suppress,
  uid,
  upsertNodeExecution,
  upsertWorkflow,
  upsertWorkflowRun,
  voiceMinutesUsed,
  workflowById,
  workflowRunById,
  workflowRunsOf,
} from "../pipeline/store";
import type { Channel, CrmLead, PolicyDecision } from "../pipeline/types";

// ─── Policy Gate for workflows (§11.2) ──────────────────────────────────────

type WfChannel = "call" | "sms" | "whatsapp" | "email";

export interface WfGateResult {
  decision: Extract<PolicyDecision, "allowed" | "blocked"> | "deferred";
  reason: string;
  /** For `deferred`: when the action may run (next allowed window / cap reset). */
  deferTo?: number;
}

const consentChannel = (c: WfChannel): Channel => (c === "call" ? "call" : c === "email" ? "email" : "sms");
const channelLabel: Record<WfChannel, string> = { call: "CALL", sms: "SMS", whatsapp: "WhatsApp", email: "Email" };

function parseHM(hm: string): number[] {
  const [h, m] = (hm || "").split(":").map(Number);
  return [h || 0, m || 0];
}

function withinWindow(now: number, start: string, end: string): boolean {
  const d = new Date(now);
  const minutes = d.getHours() * 60 + d.getMinutes();
  const [sh, sm] = parseHM(start);
  const [eh, em] = parseHM(end);
  const s = sh * 60 + sm;
  const e = eh * 60 + em;
  if (s === e) return true;
  return s < e ? minutes >= s && minutes < e : minutes >= s || minutes < e;
}

function nextWindowStart(now: number, start: string): number {
  const [h, m] = parseHM(start);
  const next = new Date(now);
  next.setHours(h, m, 0, 0);
  if (next.getTime() <= now) next.setDate(next.getDate() + 1);
  return next.getTime();
}

function messagesSentSince(workflowId: string, leadId: string, since: number): number {
  // Only completed sends count — the node's own in-flight execution must not cap itself.
  return getCrm().nodeExecutions.filter(
    (e) => e.workflowId === workflowId && e.leadId === leadId && e.channel !== "call" && e.channel !== null && e.status === "completed" && e.startedAt >= since,
  ).length;
}

/**
 * §11.2 — ordered checks: do-not-contact → suppression → consent → quiet hours /
 * calling window → frequency caps → budget → voice caps. Result is `allowed`,
 * `deferred` (rescheduled with reason) or `blocked` (takes the node's blocked port).
 * Voice-provider checks (wallet, minute caps, channel switch) only apply to AI
 * calls — a manual call task is a human making a call (§6.2).
 */
export function wfGate(workflow: Workflow, lead: CrmLead, channel: WfChannel, now: number, opts: { aiCall?: boolean } = {}): WfGateResult {
  const cfg = agentConfigOf(workflow.pipelineId);
  const ch = consentChannel(channel);

  if (lead.doNotContact) return { decision: "blocked", reason: "Lead marked do-not-contact" };
  if (isSuppressed(getCrm(), ch, lead)) return { decision: "blocked", reason: "Suppressed — opt-out on record" };
  // Consent-first (§14) is unconditional — the entry condition is a separate pre-check.
  if (consentOf(lead.id, ch) !== "granted") {
    return { decision: "blocked", reason: `No ${channelLabel[channel]} consent on record` };
  }

  // Quiet hours (messaging) / calling window (calls) — lead-local time.
  const qh = cfg?.quietHours;
  if (qh?.enabled && !withinWindow(now, qh.start, qh.end)) {
    return { decision: "deferred", reason: `Quiet hours — rescheduled for ${qh.start}`, deferTo: nextWindowStart(now, qh.start) };
  }
  if (channel === "call" && cfg?.voiceSetup.callingWindow.enabled && !withinWindow(now, cfg.voiceSetup.callingWindow.start, cfg.voiceSetup.callingWindow.end)) {
    const w = cfg.voiceSetup.callingWindow;
    return { decision: "deferred", reason: `Outside the calling window — rescheduled for ${w.start}`, deferTo: nextWindowStart(now, w.start) };
  }

  // Global frequency caps (§11.1) — one automated message per lead per day / week by default.
  if (channel !== "call") {
    const day = messagesSentSince(workflow.id, lead.id, now - 24 * 3600 * 1000);
    const week = messagesSentSince(workflow.id, lead.id, now - 7 * 24 * 3600 * 1000);
    if (workflow.settings.dailyMessageCap > 0 && day >= workflow.settings.dailyMessageCap) {
      return { decision: "deferred", reason: `Daily message cap (${workflow.settings.dailyMessageCap}) reached for this lead`, deferTo: now + 6 * 3600 * 1000 };
    }
    if (workflow.settings.weeklyMessageCap > 0 && week >= workflow.settings.weeklyMessageCap) {
      return { decision: "deferred", reason: `Weekly message cap (${workflow.settings.weeklyMessageCap}) reached for this lead`, deferTo: nextWindowStart(now, "09:00") };
    }
  }

  // Budget & credits.
  const unitCost = channel === "call" ? 18 : WF_COST_PER_TOUCH[channel] ?? 0.1;
  if (cfg && cfg.monthlyBudget > 0 && monthSpend(workflow.pipelineId) + unitCost > cfg.monthlyBudget) {
    return { decision: "blocked", reason: "Monthly budget reached" };
  }
  if (channel === "call" && opts.aiCall && cfg) {
    const used = voiceMinutesUsed(workflow.pipelineId);
    const v = cfg.voiceSetup;
    if (!cfg.channels.voice.enabled) return { decision: "blocked", reason: "Voice channel is off" };
    if (v.walletMinutes <= 0) return { decision: "blocked", reason: "Voice wallet balance is empty" };
    if (v.monthlyMinutesCap > 0 && used.month >= v.monthlyMinutesCap) return { decision: "blocked", reason: `Monthly voice minute cap reached (${v.monthlyMinutesCap} min)` };
    if (v.dailyMinutesCap > 0 && used.day >= v.dailyMinutesCap) return { decision: "blocked", reason: `Daily voice minute cap reached (${v.dailyMinutesCap} min)` };
  }

  return { decision: "allowed", reason: "Policy Gate passed" };
}

// ─── Variables & intents (§3, §8) ───────────────────────────────────────────

function renderVars(text: string, lead: CrmLead, run: WorkflowRun, workflow: Workflow): string {
  const cfg = agentConfigOf(workflow.pipelineId);
  const first = lead.name.split(" ")[0] || lead.name;
  return text
    .replace(/\{\{\s*lead\.first_name\s*\}\}/g, first)
    .replace(/\{\{\s*lead\.name\s*\}\}/g, lead.name)
    .replace(/\{\{\s*lead\.phone\s*\}\}/g, lead.phone || "")
    .replace(/\{\{\s*lead\.language\s*\}\}/g, "")
    .replace(/\{\{\s*business_name\s*\}\}/g, cfg?.businessProfile.businessName || "our team")
    .replace(/\{\{\s*offer\s*\}\}/g, cfg?.businessProfile.offerSummary || "our offer")
    .replace(/\{\{\s*callback_at\s*\}\}/g, run.variables.callback_at ? String(run.variables.callback_at) : "the agreed time")
    .replace(/\{\{\s*intent\s*\}\}/g, String(run.variables.intent ?? ""))
    .replace(/\{\{\s*call\.outcome\s*\}\}/g, String(run.variables["call.outcome"] ?? ""))
    .replace(/\{\{\s*attempts\.call\s*\}\}/g, String(run.variables["attempts.call"] ?? 0))
    .replace(/\{\{\s*stage\.name\s*\}\}/g, laneById(leadById(run.leadId)?.laneId ?? "")?.name ?? "");
}

function resolveVarToken(token: string, run: WorkflowRun): string {
  const m = token.match(/^\{\{(.+)\}\}$/);
  if (!m) return token;
  const value = run.variables[m[1].trim()];
  return value === undefined || value === null ? "" : String(value);
}

const STOP_WORDS = ["stop", "unsubscribe", "cancel", "remove me", "do not call", "don't call", "dnd", "रोको", "बंद करो", "opt out", "optout"];

/** §8 hard rules — always win over the classifier; AI classification is a later node. */
export function classifyReply(text: string): string {
  const t = (text || "").toLowerCase().trim();
  if (!t) return "other";
  if (STOP_WORDS.some((w) => t.includes(w))) return "stop";
  if (/(complaint|lawyer|sue|harass|angry| furious)/.test(t)) return "complaint";
  if (/(who are you|how did you get|where.*number)/.test(t)) return "identity_question";
  if (/(call (me )?later|tomorrow|evening|afternoon|tonight|next week|\d{1,2}\s?(am|pm)|\d{1,2}:\d{2})/.test(t)) return "call_later";
  if (/(not interested|no thanks|not now|don't need|already (bought|have)|went with)/.test(t)) return "negative_hard";
  if (/(too expensive|price|cost|discount|cheaper)/.test(t)) return "price_objection";
  if (/(yes|interested|sure|ok|okay|go ahead|tell me|call me|haan|book)/.test(t)) return "positive";
  if (t.includes("?")) return "question";
  return "other";
}

// ─── Run lifecycle ──────────────────────────────────────────────────────────

function pushEvent(runId: string | null, leadId: string, type: RunEvent["type"], message: string): void {
  pushWorkflowRunEvent({ runId, leadId, type, message });
}

function guardAction(graph: { guards: WfGuardRule[] }, event: WfGuardRule["event"]): WfGuardAction | null {
  const rule = graph.guards.find((g) => g.event === event);
  if (!rule) return null;
  return rule.enabled || rule.locked ? rule.action : null;
}

function endRun(run: WorkflowRun, status: WfRunStatus, reason: string, goal = false): void {
  upsertWorkflowRun({
    ...run,
    status,
    tokens: [],
    endedAt: Date.now(),
    exitReason: reason,
    goalReached: goal,
    updatedAt: Date.now(),
  });
  pushEvent(run.id, run.leadId, goal ? "goal_reached" : "exited", goal ? `Goal reached — ${reason}` : `Run ended — ${reason}`);
}

function nextAttempt(run: WorkflowRun, nodeKey: string): number {
  return run.idempotency.filter((k) => k.startsWith(`${run.id}:${nodeKey}:`)).length + 1;
}

interface ExecResult {
  port: string | null;
  detail: string;
  cost: number;
  policy: "allowed" | "blocked" | null;
  wait?: { for: "timer" | "event"; dueAt?: number; events?: string[] };
  exit?: { reason: string; goal?: boolean };
  status: WfExecStatus;
}

function recordExecution(
  run: WorkflowRun,
  node: WfNode,
  attempt: number,
  status: WfExecStatus,
  outcomePort: string | null,
  detail: string,
  cost: number,
  policy: "allowed" | "blocked" | null,
  startedAt: number,
): void {
  const existing = nodeExecutionsOf(run.id).find((e) => e.nodeKey === node.key && e.attempt === attempt);
  const channel = channelOf(node.kind);
  const exec: NodeExecution = {
    id: existing?.id ?? uid("nex"),
    runId: run.id,
    workflowId: run.workflowId,
    leadId: run.leadId,
    nodeKey: node.key,
    attempt,
    status,
    outcomePort,
    outcomeGroup: outcomePort ? outcomeGroupOf(node, outcomePort) : null,
    detail,
    scheduledFor: null,
    startedAt,
    finishedAt: status === "waiting" || status === "scheduled" ? null : Date.now(),
    channel: (channel as NodeExecution["channel"]) ?? null,
    cost,
    policyDecision: policy,
  };
  upsertNodeExecution(exec);
}

/**
 * §8.2 — an outcome with no string is never dropped silently: the run pauses,
 * an owner task is created and the gap is recorded.
 */
function unhandledOutcome(workflow: Workflow, run: WorkflowRun, node: WfNode, outcomePort: string): void {
  const lead = leadById(run.leadId);
  upsertWorkflowRun({ ...run, status: "paused", pauseReason: `unhandled_outcome: ${outcomePort}`, pausedUntil: Date.now() + 24 * 3600 * 1000 });
  addTask({
    leadId: run.leadId,
    type: "follow_up",
    title: `Decide next step for ${lead?.name ?? "lead"}: ${outcomePort.replace(/_/g, " ")}`,
    dueAt: Date.now() + 2 * 3600 * 1000,
  });
  pushAlert({
    kind: "error_spike",
    severity: "warning",
    title: "Unhandled workflow outcome",
    detail: `“${node.label}” produced “${outcomePort.replace(/_/g, " ")}” with no string attached — run paused.`,
    pipelineId: workflow.pipelineId,
  });
  pushEvent(run.id, run.leadId, "blocked", `Unhandled outcome “${outcomePort.replace(/_/g, " ")}” — run paused, owner task created`);
}

/** §8.1 — the next tokens for an outcome: detail → group → Otherwise → null (safety). */
function followOutcomeTokens(graph: WorkflowGraph, run: WorkflowRun, node: WfNode, outcomePort: string): WfToken[] | null {
  const resolution = resolveOutcomeEdge(graph, node, outcomePort);
  if (!resolution.edge) return null;
  return outgoing(graph, node.key, resolution.edge.port).map((e) => ({ nodeKey: e.to, attempt: nextAttempt(run, e.to) }));
}

function executeNode(workflow: Workflow, run: WorkflowRun, node: WfNode, now: number): ExecResult {
  const lead = leadById(run.leadId);
  const def = nodeDef(node.kind);
  const channel = channelOf(node.kind);
  const base: ExecResult = { port: null, detail: def.label, cost: 0, policy: null, status: "completed" };

  if (!lead) return { ...base, port: "otherwise", detail: "Lead no longer exists", status: "failed" };

  // ── channels ──────────────────────────────────────────────────────────────
  if (channel) {
    const gate = wfGate(workflow, lead, channel, now, { aiCall: node.kind === "channel_call_ai" });
    if (gate.decision === "blocked") {
      pushEvent(run.id, run.leadId, "blocked", `${def.label} blocked — ${gate.reason}`);
      return { ...base, port: "blocked", detail: `Blocked: ${gate.reason}`, policy: "blocked", status: "blocked" };
    }
    if (gate.decision === "deferred") {
      pushEvent(run.id, run.leadId, "deferred", `${def.label} deferred — ${gate.reason}`);
      return {
        ...base,
        port: null,
        detail: `Deferred: ${gate.reason}`,
        policy: "allowed",
        status: "scheduled",
        wait: { for: "timer", dueAt: gate.deferTo },
      };
    }

    const template = renderVars(String(node.config.template ?? ""), lead, run, workflow);

    if (channel === "call" && node.kind === "channel_call_task") {
      addTask({
        leadId: lead.id,
        type: "callback",
        title: renderVars(String(node.config.title ?? node.label), lead, run, workflow) || `Call ${lead.name}`,
        dueAt: now + Number(node.config.dueHours ?? 2) * 3600 * 1000,
        note: renderVars(String(node.config.script ?? ""), lead, run, workflow),
      });
      pushEvent(run.id, run.leadId, "message_sent", `Call task created for ${node.label}`);
      return {
        ...base,
        port: null,
        detail: "Call task created — waiting for the disposition",
        policy: "allowed",
        cost: 0,
        status: "waiting",
        wait: { for: "event", events: ["call.outcome"], dueAt: now + 24 * 3600 * 1000 },
      };
    }

    if (channel === "call") {
      // AI call: attempt is made through the voice provider (the run waits for its outcome).
      run.variables["attempts.call"] = Number(run.variables["attempts.call"] ?? 0) + 1;
      addNote(lead.id, `📞 [Workflow] AI call attempted — ${renderVars(String(node.config.goal ?? ""), lead, run, workflow)}`);
      pushEvent(run.id, run.leadId, "message_sent", `AI call attempted (${node.label})`);
      return {
        ...base,
        port: null,
        detail: "Call placed — waiting for the call outcome",
        policy: "allowed",
        cost: WF_COST_PER_TOUCH.call,
        status: "waiting",
        wait: { for: "event", events: ["call.outcome"], dueAt: now + 2 * 3600 * 1000 },
      };
    }

    // messaging
    addNote(lead.id, `📨 [Workflow · ${channelLabel[channel]}] ${template.slice(0, 240)}`);
    pushEvent(run.id, run.leadId, "message_sent", `${def.label} sent to ${lead.name}`);
    const continueOnDelivery = node.config.continueOnDelivery !== false;
    const replyWindow = Number(node.config.replyWindowHours ?? 48) * 3600 * 1000;
    return {
      ...base,
      port: continueOnDelivery ? "delivered" : null,
      detail: continueOnDelivery ? "Message sent — continuing on delivery" : "Message sent — waiting for a reply",
      policy: "allowed",
      cost: WF_COST_PER_TOUCH[channel] ?? 0,
      status: continueOnDelivery ? "completed" : "waiting",
      wait: continueOnDelivery ? undefined : { for: "event", events: ["message.replied", "message.failed"], dueAt: now + replyWindow },
    };
  }

  // ── waits ─────────────────────────────────────────────────────────────────
  if (node.kind === "wait_duration") {
    return { ...base, detail: `Waiting ${Math.round(Number(node.config.durationMs) / 3600000 * 10) / 10} h`, status: "waiting", wait: { for: "timer", dueAt: now + Number(node.config.durationMs ?? 0) } };
  }
  if (node.kind === "wait_until") {
    const useVar = node.config.useVariable === true;
    const raw = useVar ? String(run.variables.callback_at ?? "") : "";
    const parsed = raw ? Date.parse(raw) : NaN;
    let dueAt: number;
    if (Number.isFinite(parsed)) {
      dueAt = parsed - 10 * 60 * 1000; // remind shortly before the promised time (§7.2)
    } else {
      dueAt = nextWindowStart(now, String(node.config.atLocalTime ?? "10:00"));
    }
    const cap = now + Number(node.config.maxWaitHours ?? 72) * 3600 * 1000;
    if (dueAt > cap) return { ...base, port: "timeout", detail: "No confirmed callback time within the window", status: "completed" };
    return { ...base, detail: `Waiting until ${new Date(dueAt).toLocaleString()}`, status: "waiting", wait: { for: "timer", dueAt } };
  }
  if (node.kind === "wait_for_event") {
    const event = String(node.config.event ?? "message.replied");
    return {
      ...base,
      detail: `Waiting for ${event}`,
      status: "waiting",
      wait: { for: "event", events: [event], dueAt: now + Number(node.config.timeoutHours ?? 48) * 3600 * 1000 },
    };
  }

  // ── logic ─────────────────────────────────────────────────────────────────
  if (node.kind === "condition") {
    const left = resolveVarToken(String(node.config.left ?? ""), run);
    const right = String(node.config.right ?? "");
    const op = String(node.config.op ?? "equals");
    const result =
      op === "exists" ? left !== "" : op === "contains" ? left.includes(right) : op === "gt" ? Number(left) > Number(right) : op === "lt" ? Number(left) < Number(right) : op === "not_equals" ? left !== right : left === right;
    return { ...base, port: result ? "true" : "false", detail: `${String(node.config.left)} ${op} ${right || "(unset)"} → ${result}` };
  }
  if (node.kind === "switch_outcome") {
    const value = resolveVarToken(String(node.config.variable ?? ""), run);
    const cases = String(node.config.cases ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    const port = cases.includes(value) ? value : "default";
    return { ...base, port, detail: `${String(node.config.variable)} = ${value || "(unset)"} → ${port}` };
  }
  if (node.kind === "split_ab") {
    const hash = [...run.id].reduce((s, c) => (s * 31 + c.charCodeAt(0)) >>> 0, 7);
    const port = hash % 100 < Number(node.config.percentA ?? 50) ? "a" : "b";
    return { ...base, port, detail: `A/B split → ${port.toUpperCase()}` };
  }
  if (node.kind === "merge") return { ...base, port: "done", detail: "Branches merged" };

  // ── CRM actions (§6.5) ────────────────────────────────────────────────────
  if (node.kind === "crm_move_stage") {
    const res = moveLead({
      leadId: run.leadId,
      toLaneId: String(node.config.laneId ?? ""),
      reason: renderVars(String(node.config.reason ?? "Workflow"), lead, run, workflow),
      movedByType: "agent",
      movedByName: "Workflow",
    });
    run.variables.__lane = String(node.config.laneId ?? "");
    if (res.ok) {
      pushEvent(run.id, run.leadId, "stage_changed", `Moved to ${laneById(String(node.config.laneId))?.name ?? "stage"} by workflow`);
      return { ...base, port: "done", detail: `Moved to ${laneById(String(node.config.laneId))?.name ?? "stage"}` };
    }
    return { ...base, port: "done", detail: `Move skipped — ${"error" in res ? res.error : "could not move"}`, status: "completed" };
  }
  if (node.kind === "crm_add_tag") {
    const tag = renderVars(String(node.config.tag ?? ""), lead, run, workflow);
    if (tag) setLeadFlag(run.leadId, tag, true);
    return { ...base, port: "done", detail: `Tagged “${tag}”` };
  }
  if (node.kind === "crm_task") {
    addTask({
      leadId: run.leadId,
      type: node.config.type === "callback" ? "callback" : "follow_up",
      title: renderVars(String(node.config.title ?? "Workflow follow-up"), lead, run, workflow),
      dueAt: now + Number(node.config.dueHours ?? 24) * 3600 * 1000,
    });
    return { ...base, port: "done", detail: `Task created: ${String(node.config.title)}` };
  }
  if (node.kind === "crm_note") {
    addNote(run.leadId, `📝 [Workflow] ${renderVars(String(node.config.text ?? ""), lead, run, workflow)}`);
    return { ...base, port: "done", detail: "Note added to the timeline" };
  }
  if (node.kind === "crm_set_dnc") {
    setDoNotContact(run.leadId, true, "call", { reason: "Workflow opt-out", actor: "Workflow" });
    pushEvent(run.id, run.leadId, "guard_fired", "Lead marked do-not-contact by workflow");
    return { ...base, port: "done", detail: "Marked do-not-contact + suppressed" };
  }
  if (node.kind === "crm_assign_owner") {
    const db = getCrm();
    const target =
      node.config.assignee === "round_robin"
        ? [...db.users].sort((a, b) => db.leads.filter((l) => l.ownerId === a.id).length - db.leads.filter((l) => l.ownerId === b.id).length)[0]?.id ?? null
        : node.config.assignee === "owner"
          ? lead.ownerId
          : String(node.config.assignee ?? "") || null;
    assignLead(run.leadId, target);
    return { ...base, port: "done", detail: `Owner assigned (${node.config.assignee})` };
  }

  // ── flow control ──────────────────────────────────────────────────────────
  if (node.kind === "goal_reached") {
    return { ...base, port: null, detail: `Goal: ${String(node.config.reason)}`, exit: { reason: String(node.config.reason), goal: true } };
  }
  if (node.kind === "stop") {
    return { ...base, port: null, detail: `Exit: ${String(node.config.reason)}`, exit: { reason: String(node.config.reason) } };
  }

  return { ...base, port: outputsOf(node)[0]?.id ?? null, detail: def.label };
}

// ─── Tick / advancement ─────────────────────────────────────────────────────

const MAX_STEPS_PER_RUN = 200;
const MAX_NODES_PER_TICK = 25;

function checkGuards(graph: WorkflowGraph, run: WorkflowRun, now: number): boolean {
  const lead = leadById(run.leadId);

  const maxDays = graph.guards.find((g) => g.event === "max_duration")?.days ?? run.maxDurationDays ?? 30;
  if (guardAction(graph, "max_duration") && now - run.startedAt > maxDays * 24 * 3600 * 1000) {
    endRun(run, "exited", "Run exceeded the maximum duration");
    return true;
  }
  if (!lead) {
    endRun(run, "exited", "Lead deleted or anonymized");
    return true;
  }
  if (guardAction(graph, "stop_dnd") && lead.doNotContact) {
    endRun(run, "exited", "Opted out / do-not-contact");
    return true;
  }
  const lane = laneById(lead.laneId);
  if (guardAction(graph, "terminal_stage") && lane && (lane.stageKind === "won" || lane.stageKind === "lost")) {
    endRun(run, "exited", `Terminal stage — ${lane.name}`, lane.stageKind === "won");
    return true;
  }
  if (guardAction(graph, "goal_reached") && lane?.stageKind === "won") {
    endRun(run, "completed", "Goal reached — deal won", true);
    return true;
  }
  if (guardAction(graph, "stage_changed") && run.variables.__lane && lead.laneId !== run.variables.__lane) {
    endRun(run, "exited", `Stage changed by human — ${lane?.name ?? "unknown stage"}`);
    return true;
  }
  if (guardAction(graph, "human_takeover") && lead.agentPaused && run.status !== "paused") {
    upsertWorkflowRun({ ...run, status: "paused", pauseReason: "Human takeover", pausedUntil: now + 24 * 3600 * 1000 });
    pushEvent(run.id, run.leadId, "paused", "Paused — human takeover (auto-resume in 24 h)");
    return true;
  }
  return false;
}

function advanceRun(workflow: Workflow, run: WorkflowRun, now: number): number {
  if (run.status !== "active" && run.status !== "waiting") return 0;
  const graph = workflow.publishedGraph ?? workflow.graph;
  const nodes = nodeMap(graph);
  let executed = 0;
  let current: WorkflowRun = run;

  while (executed < MAX_NODES_PER_TICK) {
    const due = current.tokens.filter((t) => !t.waitingFor || (t.waitingFor === "timer" && (t.dueAt ?? 0) <= now));
    if (!due.length) break;

    let progressed = false;
    for (const token of due) {
      const node = nodes.get(token.nodeKey);
      if (!node) {
        current = { ...current, tokens: current.tokens.filter((t) => t !== token) };
        continue;
      }
      const attempt = token.attempt;
      const idemKey = `${current.id}:${node.key}:${attempt}`;
      if (current.idempotency.includes(idemKey)) {
        current = { ...current, tokens: current.tokens.filter((t) => t !== token) };
        continue;
      }
      if (current.idempotency.length >= MAX_STEPS_PER_RUN) {
        endRun(current, "failed", "Run exceeded the maximum number of steps");
        return executed;
      }

      // A wait node whose timer just fired resolves straight to its outcome port —
      // it must not schedule another wait (that would loop forever).
      const timerFired = token.waitingFor === "timer" && nodeDef(node.kind).category === "wait";
      if (timerFired) {
        const port = node.kind === "wait_for_event" ? "timeout" : "done";
        recordExecution(current, node, attempt, "completed", port, node.kind === "wait_for_event" ? "No event within the window — timeout" : "Wait finished", 0, null, now);
        let tokens = current.tokens.filter((t) => t !== token);
        const next = followOutcomeTokens(graph, current, node, port);
        if (!next) {
          unhandledOutcome(workflow, { ...current, tokens, idempotency: [...current.idempotency, idemKey] }, node, port);
          return executed + 1;
        }
        for (const t of next) tokens = [...tokens, t];
        current = { ...current, tokens, idempotency: [...current.idempotency, idemKey] };
        executed += 1;
        progressed = true;
        continue;
      }

      recordExecution(current, node, attempt, "running", null, "Executing…", 0, null, now);
      const result = executeNode(workflow, current, node, now);
      if (channelOf(node.kind) && result.policy) {
        pushEvent(current.id, current.leadId, "node_completed", `${node.label}: ${result.detail}`);
      }

      const waiting = !!result.wait;
      recordExecution(
        current,
        node,
        attempt,
        result.status,
        waiting ? null : result.port,
        result.detail,
        result.cost,
        result.policy,
        now,
      );

      let tokens = current.tokens.filter((t) => t !== token);
      if (result.exit) {
        endRun({ ...current, tokens, idempotency: [...current.idempotency, idemKey] }, "completed", result.exit.reason, result.exit.goal);
        return executed + 1;
      }
      if (waiting && result.wait) {
        // The resolution of this wait is a fresh step: give it the next attempt so
        // idempotency does not swallow the fired timer/event.
        tokens = [
          ...tokens,
          {
            nodeKey: node.key,
            attempt: attempt + 1,
            waitingFor: result.wait.for,
            dueAt: result.wait.dueAt,
            events: result.wait.events,
          },
        ];
      } else if (result.port) {
        const next = followOutcomeTokens(graph, current, node, result.port);
        if (!next) {
          unhandledOutcome(workflow, { ...current, tokens, idempotency: [...current.idempotency, idemKey] }, node, result.port);
          return executed + 1;
        }
        for (const t of next) tokens = [...tokens, t];
      }

      current = { ...current, tokens, idempotency: [...current.idempotency, idemKey], variables: { ...current.variables } };
      executed += 1;
      progressed = true;
    }

    // A waiting node keeps its token; a timer token that became due is handled next pass.
    if (!progressed) break;
  }

  const status: WfRunStatus = current.tokens.length ? (current.tokens.some((t) => t.waitingFor) ? "waiting" : "active") : "completed";
  if (status === "completed" && current.status !== "completed") {
    endRun(current, "completed", "Flow completed");
  } else {
    upsertWorkflowRun({ ...current, status });
  }
  return executed;
}

/** Poll-diff state: which lane each lead was in at the previous tick. */
const seenLeadLanes = new Map<string, string>();
let triggersInitialized = false;

/** Timers, guards, stage triggers and run advancement — call from a ticker. */
export function processWorkflowDue(now = Date.now()): number {
  let executed = 0;

  // Resume paused runs whose pause window elapsed.
  for (const run of workflowRunsOf({ status: "paused" })) {
    if (run.pausedUntil && run.pausedUntil <= now) {
      upsertWorkflowRun({ ...run, status: "active", pausedUntil: null, pauseReason: null });
      pushEvent(run.id, run.leadId, "resumed", "Run resumed automatically");
    }
  }

  // New leads + stage moves (poll-diff keeps triggers realtime without store coupling).
  const db = getCrm();
  for (const lead of db.leads) {
    const lastLane = seenLeadLanes.get(lead.id);
    if (lastLane === undefined) {
      seenLeadLanes.set(lead.id, lead.laneId);
      if (triggersInitialized) fireTriggers("lead_created", lead, null, now);
      continue;
    }
    if (lastLane !== lead.laneId) {
      seenLeadLanes.set(lead.id, lead.laneId);
      fireTriggers("stage", lead, lastLane, now);
      for (const run of workflowRunsOf({ leadId: lead.id, status: "waiting" }).concat(workflowRunsOf({ leadId: lead.id, status: "active" }))) {
        const wf = workflowById(run.workflowId);
        if (!wf) continue;
        if (checkGuards(wf.publishedGraph ?? wf.graph, run, now)) continue;
      }
    }
  }
  triggersInitialized = true;

  for (const run of workflowRunsOf({ status: "active" }).concat(workflowRunsOf({ status: "waiting" }))) {
    const workflow = workflowById(run.workflowId);
    if (!workflow) continue;
    if (checkGuards(workflow.publishedGraph ?? workflow.graph, run, now)) continue;
    executed += advanceRun(workflow, run, now);
  }
  return executed;
}

function fireTriggers(kind: "lead_created" | "stage", lead: CrmLead, lastLane: string | null, now: number): void {
  for (const workflow of workflowsOfLive(lead.pipelineId)) {
    const graph = workflow.publishedGraph ?? workflow.graph;
    for (const trigger of triggersOf(graph)) {
      const matches =
        (kind === "lead_created" && trigger.kind === "trigger_lead_created") ||
        (kind === "stage" && trigger.kind === "trigger_stage_enter" && String(trigger.config.laneId) === lead.laneId) ||
        (kind === "stage" && trigger.kind === "trigger_stage_leave" && String(trigger.config.laneId) === lastLane);
      if (!matches) continue;
      enrollLead(workflow.id, lead.id, "trigger", trigger.key);
    }
  }
  void now;
}

function workflowsOfLive(pipelineId: string): Workflow[] {
  return getCrm().workflows.filter((w) => w.pipelineId === pipelineId && w.status === "live");
}

/** Safe wrapper for intervals — never throws into the UI. */
export function runWorkflowTick(): void {
  try {
    processWorkflowDue();
  } catch {
    /* never break the UI */
  }
}

// ─── Enrollment (§6.1 entry conditions) ─────────────────────────────────────

export function enrollLead(
  workflowId: string,
  leadId: string,
  source: WorkflowRun["enrolledBy"] = "manual",
  triggerKey?: string,
): { ok: boolean; error?: string; runId?: string } {
  const workflow = workflowById(workflowId);
  if (!workflow) return { ok: false, error: "Workflow not found." };
  if (workflow.status === "archived") return { ok: false, error: "Workflow is archived." };
  if (workflow.status !== "live" && source !== "manual") return { ok: false, error: "Workflow is not live." };
  const lead = leadById(leadId);
  if (!lead) return { ok: false, error: "Lead not found." };
  if (lead.pipelineId !== workflow.pipelineId) return { ok: false, error: "Lead belongs to another pipeline (target mismatch)." };
  if (lead.doNotContact) return { ok: false, error: "Lead is marked do-not-contact." };

  const active = workflowRunsOf({ workflowId, leadId }).find((r) => r.status === "active" || r.status === "waiting" || r.status === "paused");
  if (active) return { ok: false, error: "Lead is already in this workflow." };

  const cooldownMs = workflow.entry.cooldownDays * 24 * 3600 * 1000;
  const previous = workflowRunsOf({ workflowId, leadId }).find((r) => r.endedAt && Date.now() - r.endedAt < cooldownMs);
  if (previous) return { ok: false, error: `Re-entry cooldown — last run ended ${Math.round((Date.now() - (previous.endedAt ?? 0)) / 3600000)} h ago.` };

  if (workflow.entry.requireConsent) {
    const anyConsent = (["call", "sms", "email"] as const).some((c) => consentOf(leadId, c) === "granted");
    if (!anyConsent) return { ok: false, error: "No channel consent on record — entry condition failed." };
  }
  if (workflow.entry.audienceTags.length) {
    const flags = new Set(getCrm().leads.find((l) => l.id === leadId)?.flags ?? []);
    if (!workflow.entry.audienceTags.some((t) => flags.has(t))) return { ok: false, error: "Lead does not match the audience filter." };
  }

  const graph = workflow.publishedGraph ?? workflow.graph;
  const trigger =
    (triggerKey ? graph.nodes.find((n) => n.key === triggerKey) : undefined) ??
    triggersOf(graph).find((t) => (source === "manual" ? t.kind === "trigger_manual" : true)) ??
    triggersOf(graph)[0];
  if (!trigger) return { ok: false, error: "Workflow has no trigger node." };

  const edges = outgoing(graph, trigger.key);
  if (!edges.length) return { ok: false, error: "Trigger is not connected to anything." };

  const run: WorkflowRun = {
    id: uid("run"),
    workflowId,
    workflowVersion: workflow.version,
    leadId,
    status: "active",
    tokens: edges.map((e) => ({ nodeKey: e.to, attempt: 1 })),
    variables: { __lane: lead.laneId, intent: "", "call.outcome": "", "attempts.call": 0 },
    enrolledBy: source,
    startedAt: Date.now(),
    updatedAt: Date.now(),
    endedAt: null,
    exitReason: null,
    goalReached: false,
    pauseReason: null,
    pausedUntil: null,
    idempotency: [],
    maxDurationDays: graph.guards.find((g) => g.event === "max_duration")?.days ?? 30,
  };
  upsertWorkflowRun(run);
  pushEvent(run.id, leadId, "enrolled", `Enrolled in “${workflow.name}” (${source.replace("_", " ")})`);
  return { ok: true, runId: run.id };
}

// ─── Events (§16 inbound event bus) ─────────────────────────────────────────

/** Resolves waiting tokens when the outside world reports back (provider webhooks, reps, humans). */
export function workflowEvent(ev: WfInboundEvent): void {
  const runs = workflowRunsOf({ leadId: ev.leadId }).filter((r) => r.status === "waiting" || r.status === "active");
  for (const run of runs) {
    const workflow = workflowById(run.workflowId);
    if (!workflow) continue;
    const graph = workflow.publishedGraph ?? workflow.graph;
    const nodes = nodeMap(graph);
    let current = run;

    if (ev.type === "message.replied") {
      const text = String(ev.payload?.text ?? "");
      const intent = String(ev.payload?.intent ?? "") || classifyReply(text);
      current = { ...current, variables: { ...current.variables, intent } };
      pushEvent(current.id, ev.leadId, "message_replied", `Reply classified as “${intent}”${text ? `: ${text.slice(0, 80)}` : ""}`);
      // §9 — STOP/DND guard is non-removable: opt-out wins over any branch in the graph.
      if ((intent === "stop" || intent === "complaint") && guardAction(graph, "stop_dnd")) {
        const lead = leadById(ev.leadId);
        if (lead) {
          suppress({ channel: "sms", value: lead.phone || lead.email, identifierType: lead.phone ? "phone" : "email", reason: intent === "complaint" ? "complaint" : "opt_out", leadId: lead.id });
          setDoNotContact(lead.id, true, "sms", { reason: `Opt-out via ${ev.type}`, actor: "Workflow guard" });
        }
        endRun(current, "exited", `Opt-out received (${intent}) — Global Guard exit + suppression`);
        continue;
      }
    }
    if (ev.type === "call.outcome") {
      current = { ...current, variables: { ...current.variables, "call.outcome": String(ev.payload?.outcome ?? "") } };
      pushEvent(current.id, ev.leadId, "call_outcome", `Call outcome: ${String(ev.payload?.outcome ?? "unknown")}`);
    }
    if (ev.type === "human.takeover" && guardAction(graph, "human_takeover")) {
      upsertWorkflowRun({ ...current, status: "paused", pauseReason: "Human takeover", pausedUntil: Date.now() + 24 * 3600 * 1000 });
      pushEvent(current.id, ev.leadId, "paused", "Paused — human takeover");
      continue;
    }
    if (ev.type === "goal.reached") {
      endRun(current, "completed", "Goal reached (booking/payment recorded)", true);
      continue;
    }

    let progressed = false;
    for (const token of [...current.tokens]) {
      if (token.waitingFor !== "event" || !token.events?.includes(ev.type)) continue;
      const node = nodes.get(token.nodeKey);
      if (!node) continue;
      const outcomePort =
        ev.type === "call.outcome"
          ? resolveOutcomePort(node, String(ev.payload?.outcome ?? ""))
          : ev.type === "message.replied"
            ? resolveOutcomePort(node, "replied")
            : ev.type === "message.failed"
              ? resolveOutcomePort(node, "failed")
              : resolveOutcomePort(node, "delivered");

      recordExecution(current, node, token.attempt, "completed", outcomePort, `Event ${ev.type} → ${outcomePort}`, 0, "allowed", Date.now());
      const tokens = current.tokens.filter((t) => t !== token);
      const next = followOutcomeTokens(graph, current, node, outcomePort);
      if (!next) {
        unhandledOutcome(workflow, { ...current, tokens, idempotency: [...current.idempotency, `${current.id}:${node.key}:${token.attempt}`] }, node, outcomePort);
        continue;
      }
      current = {
        ...current,
        tokens: [...tokens, ...next],
        idempotency: [...current.idempotency, `${current.id}:${node.key}:${token.attempt}`],
      };
      progressed = true;
    }
    if (progressed) {
      upsertWorkflowRun(current);
      const wf = workflowById(current.workflowId);
      if (wf) advanceRun(wf, current, Date.now());
    }
  }
}

function resolveOutcomePort(node: WfNode, wanted: string): string {
  const outs = outputsOf(node);
  if (outs.some((p) => p.id === wanted)) return wanted;
  if (outs.some((p) => p.id === OTHERWISE_PORT)) return OTHERWISE_PORT;
  return outs[0]?.id ?? wanted;
}

/** Manual outcome logging from the runs UI (rep disposition / provider webhook stand-in). */
export function resolveTokenOutcome(runId: string, nodeKey: string, port: string, detail = "Logged manually"): void {
  const run = workflowRunById(runId);
  const workflow = run ? workflowById(run.workflowId) : null;
  if (!run || !workflow) return;
  const graph = workflow.publishedGraph ?? workflow.graph;
  const node = nodeMap(graph).get(nodeKey);
  if (!node) return;
  workflowEvent({
    type: node.kind.startsWith("channel_call") ? "call.outcome" : "message.replied",
    leadId: run.leadId,
    payload: node.kind.startsWith("channel_call") ? { outcome: port, detail } : { intent: port === "replied" ? "positive" : port, text: detail },
  });
}

// ─── Run controls ───────────────────────────────────────────────────────────

export function pauseRun(runId: string, reason: string, forMs = 24 * 3600 * 1000): void {
  const run = workflowRunById(runId);
  if (!run) return;
  upsertWorkflowRun({ ...run, status: "paused", pauseReason: reason, pausedUntil: Date.now() + forMs });
  pushEvent(runId, run.leadId, "paused", `Paused — ${reason}`);
}

export function resumeRun(runId: string): void {
  const run = workflowRunById(runId);
  if (!run) return;
  upsertWorkflowRun({ ...run, status: "active", pauseReason: null, pausedUntil: null });
  pushEvent(runId, run.leadId, "resumed", "Resumed by user");
}

export function exitRun(runId: string, reason: string): void {
  const run = workflowRunById(runId);
  if (!run) return;
  endRun(run, "exited", reason);
}

// ─── Stats (§13 overlay) ────────────────────────────────────────────────────

export function workflowStats(workflowId: string): {
  activeRuns: number;
  completed: number;
  exited: number;
  failed: number;
  nodeCounts: Record<string, { entered: number; completed: number; blocked: number }>;
  costTotal: number;
} {
  const runs = getCrm().workflowRuns.filter((r) => r.workflowId === workflowId);
  const execs = nodeExecutionsFor(workflowId);
  const nodeCounts: Record<string, { entered: number; completed: number; blocked: number }> = {};
  let costTotal = 0;
  for (const e of execs) {
    costTotal += e.cost;
    const slot = (nodeCounts[e.nodeKey] = nodeCounts[e.nodeKey] ?? { entered: 0, completed: 0, blocked: 0 });
    slot.entered += 1;
    if (e.status === "completed") slot.completed += 1;
    if (e.status === "blocked") slot.blocked += 1;
  }
  return {
    activeRuns: runs.filter((r) => r.status === "active" || r.status === "waiting" || r.status === "paused").length,
    completed: runs.filter((r) => r.status === "completed").length,
    exited: runs.filter((r) => r.status === "exited").length,
    failed: runs.filter((r) => r.status === "failed").length,
    nodeCounts,
    costTotal: Math.round(costTotal * 100) / 100,
  };
}

// ─── Workflow CRUD helpers (§16) ────────────────────────────────────────────

export function createBlankWorkflow(pipelineId: string, name: string): Workflow {
  const now = Date.now();
  const workflow: Workflow = {
    id: uid("wf"),
    pipelineId,
    name: name || "Untitled workflow",
    description: "",
    category: "custom",
    status: "draft",
    version: 0,
    graph: emptyGraph(),
    publishedGraph: null,
    entry: { requireConsent: true, cooldownDays: 30, audienceTags: [] },
    settings: { dailyMessageCap: 1, weeklyMessageCap: 4, priority: 5 },
    createdAt: now,
    updatedAt: now,
    publishedAt: null,
  };
  upsertWorkflow(workflow);
  return workflow;
}

/** §5.1 — stage names resolve against the target pipeline's lanes. */
export function resolveStageName(pipelineId: string, name: string): string {
  const lanes = getCrm().lanes.filter((l) => l.pipelineId === pipelineId);
  const exact = lanes.find((l) => l.name.toLowerCase() === name.toLowerCase());
  if (exact) return exact.id;
  const kindByName: Record<string, string> = { Hot: "open", Cold: "open", Contacted: "open", "Call Later": "scheduled", "Not Interested": "parked", Won: "won", Lost: "lost" };
  const kind = kindByName[name];
  const byKind = kind ? lanes.find((l) => l.stageKind === kind) : undefined;
  return byKind?.id ?? lanes[0]?.id ?? "";
}

export function installRecipe(pipelineId: string, recipeKey: string, name?: string): { ok: boolean; error?: string; workflowId?: string } {
  const recipe = recipeByKey(recipeKey);
  if (!recipe) return { ok: false, error: `Unknown recipe “${recipeKey}”.` };
  const graph = buildRecipeGraph(recipeKey, (stage) => resolveStageName(pipelineId, stage));
  if (!graph) return { ok: false, error: "Recipe could not be built." };
  const now = Date.now();
  const workflow: Workflow = {
    id: uid("wf"),
    pipelineId,
    name: name || recipe.name,
    description: recipe.description,
    category: recipe.category,
    status: "draft",
    version: 0,
    graph,
    publishedGraph: null,
    entry: { requireConsent: true, cooldownDays: 30, audienceTags: [] },
    settings: { dailyMessageCap: 1, weeklyMessageCap: 4, priority: 5 },
    createdAt: now,
    updatedAt: now,
    publishedAt: null,
  };
  upsertWorkflow(workflow);
  return { ok: true, workflowId: workflow.id };
}

export function publishWorkflow(workflowId: string): { ok: boolean; error?: string } {
  const workflow = workflowById(workflowId);
  if (!workflow) return { ok: false, error: "Workflow not found." };
  const issues = validateGraph(workflow.graph).filter((i) => i.severity === "error");
  if (issues.length) return { ok: false, error: `Fix ${issues.length} validation error(s) first: ${issues[0].message}` };
  if (!triggersOf(workflow.graph).length) return { ok: false, error: "Add a trigger before publishing." };
  upsertWorkflow({
    ...workflow,
    status: "live",
    version: workflow.version + 1,
    publishedGraph: JSON.parse(JSON.stringify(workflow.graph)),
    publishedAt: Date.now(),
  });
  return { ok: true };
}

export function duplicateWorkflow(workflowId: string): { ok: boolean; workflowId?: string; error?: string } {
  const workflow = workflowById(workflowId);
  if (!workflow) return { ok: false, error: "Workflow not found." };
  const now = Date.now();
  const copy: Workflow = {
    ...JSON.parse(JSON.stringify(workflow)),
    id: uid("wf"),
    name: `${workflow.name} (copy)`,
    status: "draft",
    version: 0,
    publishedGraph: null,
    createdAt: now,
    updatedAt: now,
    publishedAt: null,
  };
  upsertWorkflow(copy);
  return { ok: true, workflowId: copy.id };
}

/** §14 — kill switch: halt every pending run of a workflow within one tick. */
export function pauseAllRuns(workflowId: string, reason: string): number {
  let n = 0;
  for (const run of workflowRunsOf({ workflowId })) {
    if (run.status === "active" || run.status === "waiting") {
      pauseRun(run.id, reason);
      n += 1;
    }
  }
  if (n) pushAlert({ kind: "kill_switch", severity: "critical", title: "Workflow paused", detail: `${n} run(s) paused — ${reason}`, pipelineId: workflowById(workflowId)?.pipelineId });
  return n;
}

export { WF_RECIPES };
export type { ExecResult };
export const _internal = { executeNode, advanceRun, isChannel };
