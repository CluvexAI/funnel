// Automation — visual workflow builder, Target: Pipeline CRM
// (cluvex-automation-workflow-builder-pipeline-crm-implementation-plan.md §3, §5, §15).
//
// These types are the contract between the graph engine (graph.ts), the run
// engine (engine.ts), the recipes (recipes.ts) and the drag-and-drop editor.
// Persistence lives in the CRM store (pipeline/store.ts) alongside the rest of
// the domain; nothing here imports runtime code.

// ─── Workflow & graph (§3, §15 workflows / workflow_versions) ───────────────

export type WfTargetKey = "pipeline_crm";

export type WfNodeCategory = "trigger" | "channel" | "wait" | "logic" | "crm" | "flow";

/** Every node kind the builder offers (§6 node catalog, nurturing subset complete). */
export type WfNodeKind =
  // triggers (§6.1)
  | "trigger_lead_created"
  | "trigger_stage_enter"
  | "trigger_stage_leave"
  | "trigger_reply"
  | "trigger_manual"
  | "trigger_inactivity"
  // channels (§6.2) — outcome ports
  | "channel_call_ai"
  | "channel_call_task"
  | "channel_sms"
  | "channel_whatsapp"
  | "channel_email"
  // waits & timing (§6.3)
  | "wait_duration"
  | "wait_until"
  | "wait_for_event"
  // logic & routing (§6.4)
  | "condition"
  | "switch_outcome"
  | "split_ab"
  | "merge"
  // CRM actions (§6.5)
  | "crm_move_stage"
  | "crm_add_tag"
  | "crm_task"
  | "crm_note"
  | "crm_set_dnc"
  | "crm_assign_owner"
  // flow control (§6.4)
  | "goal_reached"
  | "stop";

export type WfNodeConfig = Record<string, unknown>;

/** Edge semantics per §4.1: positive / negative / neutral / timeout / blocked / error. */
export type WfPortTone = "positive" | "negative" | "neutral" | "timeout" | "blocked" | "error";

/** §3 — which handle kind a string is attached to (graph schema v2). */
export type WfEdgeKind = "primary" | "group" | "detail" | "otherwise";

/** §4.2 — the two headline outcome groups (reachability, not sentiment). */
export type WfOutcomeGroup = "connected" | "not_connected";

/** §4.3 — sentiment of a detail outcome inside the Connected group. */
export type WfSentiment = "positive" | "negative" | "timing" | "info" | "human";

export interface WfNode {
  /** Stable within a graph; edges and runs reference it. */
  key: string;
  kind: WfNodeKind;
  label: string;
  /** Canvas position (grid-snapped). */
  x: number;
  y: number;
  config: WfNodeConfig;
  /** §5.1 — Simple shows the two group strings; Detailed shows every outcome. */
  ui?: { outcomeMode: "simple" | "detailed"; collapsed?: boolean };
  /** §4.4 — per-node re-classification of a detail outcome (group and/or polarity). */
  portOverrides?: Record<string, { group?: WfOutcomeGroup; polarity?: WfPortTone }>;
  /** §4.4 — renamed headline labels ("Answered" / "Didn't answer"). */
  labels?: { group_connected?: string; group_not_connected?: string };
  /** §19.6 — outcomes explicitly parked as "Stop here" (attached to nothing on purpose). */
  stopHere?: string[];
}

export interface WfEdge {
  id: string;
  /** Source node key. */
  from: string;
  /**
   * Source handle id (graph schema v2 `from_handle`): a detail port id (`no_answer`),
   * a group handle (`group:connected`), `otherwise`, or `start` on triggers.
   */
  port: string;
  /** Target node key. */
  to: string;
  /** §4 — polarity styling/logic; derived from the handle when omitted (v1 edges). */
  polarity?: WfPortTone;
  kind?: WfEdgeKind;
  group?: WfOutcomeGroup;
  sentiment?: WfSentiment;
  label?: string;
}

// ─── Global Guards (§9) ──────────────────────────────────────────────────────

export type WfGuardEvent =
  | "stop_dnd"
  | "consent_revoked"
  | "human_takeover"
  | "stage_changed"
  | "terminal_stage"
  | "goal_reached"
  | "max_duration"
  | "budget_exhausted";

export type WfGuardAction = "exit" | "pause" | "skip_channel";

export interface WfGuardRule {
  id: string;
  event: WfGuardEvent;
  action: WfGuardAction;
  enabled: boolean;
  /** Safety-critical guards cannot be removed or disabled (§9). */
  locked?: boolean;
  /** For `max_duration`: run age in days before the guard exits the run. */
  days?: number;
}

export interface WorkflowGraph {
  /** §7 — graph schema version; v1 graphs are upgraded by `migrateGraphV2`. */
  schemaVersion?: 1 | 2;
  nodes: WfNode[];
  edges: WfEdge[];
  guards: WfGuardRule[];
  viewport?: { x: number; y: number; zoom: number };
  /** §5.4 — canvas-level presentation flags. */
  ui?: { lanes?: boolean; collapsedEdges?: string[] };
}

// ─── Workflow (§15 workflows) ────────────────────────────────────────────────

export type WfStatus = "draft" | "live" | "paused" | "archived";

export type WfCategory = "nurture" | "callback" | "speed_to_lead" | "reminder" | "recovery" | "custom";

export interface Workflow {
  id: string;
  /** Target: Pipeline CRM → the pipeline the workflow acts on (§5.1). */
  pipelineId: string;
  name: string;
  description: string;
  category: WfCategory;
  status: WfStatus;
  /** Published version number (runs pin it). */
  version: number;
  /** Draft graph — edited by the builder. */
  graph: WorkflowGraph;
  /** Immutable published graph that runs execute against. */
  publishedGraph: WorkflowGraph | null;
  /** Entry conditions (§6.1). */
  entry: {
    requireConsent: boolean;
    cooldownDays: number;
    audienceTags: string[];
  };
  settings: {
    /** Global frequency caps (§11.1): automated messages per lead per day / week. */
    dailyMessageCap: number;
    weeklyMessageCap: number;
    priority: number;
  };
  createdAt: number;
  updatedAt: number;
  publishedAt: number | null;
}

// ─── Runs & executions (§15 workflow_runs / node_executions / run_events) ─────

export type WfRunStatus = "active" | "waiting" | "paused" | "completed" | "exited" | "failed";

export type WfTokenWait = "timer" | "event" | "outcome";

export interface WfToken {
  nodeKey: string;
  waitingFor?: WfTokenWait;
  /** When a waiting token becomes due (UTC ms). */
  dueAt?: number;
  /** Event types a waiting token resolves on (`message.replied`, `call.outcome`, …). */
  events?: string[];
  attempt: number;
}

export interface WorkflowRun {
  id: string;
  workflowId: string;
  workflowVersion: number;
  leadId: string;
  status: WfRunStatus;
  /** Active node positions (§11.1 parallel tokens). */
  tokens: WfToken[];
  /** Run-scoped variables (§3): `callback_at`, `intent`, counters… */
  variables: Record<string, unknown>;
  enrolledBy: "trigger" | "manual" | "stage_binding" | "recipe";
  startedAt: number;
  updatedAt: number;
  endedAt: number | null;
  exitReason: string | null;
  goalReached: boolean;
  pauseReason: string | null;
  pausedUntil: number | null;
  /** `run:node:attempt` keys already executed — idempotency (§11.1). */
  idempotency: string[];
  /** Absolute ages used by the max-duration guard. */
  maxDurationDays: number;
}

export type WfExecStatus = "scheduled" | "running" | "waiting" | "completed" | "failed" | "skipped" | "expired" | "blocked";

export interface NodeExecution {
  id: string;
  runId: string;
  workflowId: string;
  leadId: string;
  nodeKey: string;
  attempt: number;
  status: WfExecStatus;
  /** Outcome port taken (§6.2), null while waiting. */
  outcomePort: string | null;
  /** §7 — reachability group derived from the port catalog + overrides. */
  outcomeGroup?: WfOutcomeGroup | null;
  /** Human-readable result — also answers "why didn't it send?" (§13). */
  detail: string;
  scheduledFor: number | null;
  startedAt: number;
  finishedAt: number | null;
  channel: "call" | "sms" | "whatsapp" | "email" | null;
  cost: number;
  policyDecision: "allowed" | "needs_approval" | "blocked" | null;
}

export type WfRunEventType =
  | "enrolled"
  | "node_completed"
  | "message_sent"
  | "message_replied"
  | "call_outcome"
  | "stage_changed"
  | "guard_fired"
  | "blocked"
  | "deferred"
  | "paused"
  | "resumed"
  | "exited"
  | "goal_reached";

export interface RunEvent {
  id: string;
  runId: string | null;
  leadId: string;
  type: WfRunEventType;
  message: string;
  at: number;
}

/** Inbound event the engine reacts to (§16 event bus, local emitter). */
export interface WfInboundEvent {
  type: "message.replied" | "message.delivered" | "message.failed" | "call.outcome" | "lead.stage_changed" | "human.takeover" | "goal.reached";
  leadId: string;
  /** e.g. reply text, call outcome enum, lane id. */
  payload?: Record<string, unknown>;
}

// ─── Simulation & coverage (§7, §12) ─────────────────────────────────────────

export interface WfSimStep {
  nodeKey: string;
  nodeLabel: string;
  kind: WfNodeKind;
  /** Port taken out of the node (null for terminals). */
  port: string | null;
  /** Wall-clock offset of this step from run start (ms). */
  atMs: number;
  detail: string;
  /** Side effects the step would produce (never executed). */
  effects: string[];
}

export interface WfSimulation {
  steps: WfSimStep[];
  exited: boolean;
  exitReason: string | null;
  estimatedCost: number;
  /** Messages/calls the scenario would produce. */
  touches: { channel: string; count: number }[];
  /** §9.4 — ids of the strings traversed, in order (drives the animated path). */
  edgeIds: string[];
}

export interface WfCoverageGap {
  scenario: string;
  group: string;
  nodeKey: string | null;
  port: string | null;
  message: string;
}

export interface WfCoverageReport {
  coveragePct: number;
  gaps: WfCoverageGap[];
  deadEnds: string[];
  unreachable: string[];
  errors: number;
  /** §9.3 — coverage is only reliable when the graph has no structural errors. */
  reliable: boolean;
  /** §9.3 — handled/total per polarity family. */
  breakdown: {
    positiveHandled: number;
    positiveTotal: number;
    negativeHandled: number;
    negativeTotal: number;
    systemHandled: number;
    systemTotal: number;
  };
}
