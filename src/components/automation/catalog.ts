// Automation — node catalog (plan §4.5, §6): kinds, outcome ports, inspector
// fields, accents and defaults. Drives the palette, the inspector, graph
// validation and the coverage checker; nothing here touches state.

import type { WfNode, WfNodeCategory, WfNodeConfig, WfNodeKind, WfOutcomeGroup, WfPortTone, WfSentiment } from "./types";

// WfPortTone and friends are declared here to keep the port vocabulary in one place.
export type { WfPortTone } from "./types";

export interface WfPortDef {
  id: string;
  label: string;
  tone: WfPortTone;
  /** Must be connected (or its group / Otherwise / "Stop here") before publish (§6.2, PS-10). */
  mandatory?: boolean;
  /** §3 — handle kind; omitted = `primary` (or `otherwise` for the fallback handle). */
  kind?: "primary" | "detail" | "group" | "otherwise";
  /** §4.2 — reachability group of a detail outcome / of the group handle itself. */
  group?: WfOutcomeGroup;
  /** §4.3 — sentiment shown inside the Connected group. */
  sentiment?: WfSentiment;
}

/** §5.1 — the two headline handles on channel nodes. */
export const GROUP_CONNECTED = "group:connected";
export const GROUP_NOT_CONNECTED = "group:not_connected";

export interface WfFieldDef {
  key: string;
  label: string;
  type: "text" | "textarea" | "number" | "select" | "toggle" | "duration" | "time" | "percent" | "variable";
  options?: { value: string; label: string }[];
  optionsFrom?: "lanes" | "users" | "tags";
  placeholder?: string;
  help?: string;
}

export interface WfNodeDef {
  kind: WfNodeKind;
  label: string;
  category: WfNodeCategory;
  icon: string;
  /** §4.5 node accent by category. */
  accent: string;
  blurb: string;
  outputs: WfPortDef[];
  fields: WfFieldDef[];
  channel?: "call" | "sms" | "whatsapp" | "email";
  /** Nodes without outputs are terminals (stop / goal). */
  terminal?: boolean;
  defaults: WfNodeConfig;
}

/** Catch-all fallback port id — connecting it covers unconnected mandatory ports (§6.2). */
export const OTHERWISE_PORT = "otherwise";

const T = {
  positive: "positive",
  negative: "negative",
  neutral: "neutral",
  timeout: "timeout",
  blocked: "blocked",
  error: "error",
} as const satisfies Record<WfPortTone, WfPortTone>;

/** §5.1 — headline group handles, labelled per channel (§19.1 defaults). */
const groupHandles = (connected: string, notConnected: string): WfPortDef[] => [
  { id: GROUP_CONNECTED, label: connected, tone: T.positive, kind: "group", group: "connected" },
  { id: GROUP_NOT_CONNECTED, label: notConnected, tone: T.negative, kind: "group", group: "not_connected", mandatory: true },
];

const msgTemplateField: WfFieldDef = {
  key: "template",
  label: "Message template",
  type: "textarea",
  help: "Variables like {{lead.first_name}}, {{business_name}}, {{callback_at}} are substituted at send time.",
};

/** §6.2 call outcome ports (shared by the AI call and the manual call task).
 *  Mandatory set: every real-world scenario that must never silently drop a lead.
 *  §4.2/§4.3 — Connected is reachability, not sentiment: "Not interested" sits in
 *  the Connected group with a negative-sentiment icon. */
const callPorts = (manual: boolean): WfPortDef[] => [
  ...groupHandles("Connected", "Not connected"),
  { id: "connected_interested", label: "Connected · interested", tone: T.positive, mandatory: true, kind: "detail", group: "connected", sentiment: "positive" },
  { id: "connected_not_interested", label: "Connected · not interested", tone: T.negative, mandatory: true, kind: "detail", group: "connected", sentiment: "negative" },
  { id: "call_later", label: "Call later", tone: T.neutral, mandatory: true, kind: "detail", group: "connected", sentiment: "timing" },
  { id: "send_info", label: "Send info", tone: T.neutral, kind: "detail", group: "connected", sentiment: "info" },
  { id: "needs_human", label: "Needs human", tone: T.neutral, kind: "detail", group: "connected", sentiment: "human" },
  { id: "no_answer", label: "No answer", tone: T.timeout, mandatory: true, kind: "detail", group: "not_connected" },
  { id: "busy", label: "Busy", tone: T.timeout, kind: "detail", group: "not_connected" },
  { id: "unreachable", label: "Unreachable", tone: T.timeout, kind: "detail", group: "not_connected" },
  { id: "voicemail", label: "Voicemail", tone: T.timeout, kind: "detail", group: "not_connected" },
  { id: "wrong_number", label: "Wrong number", tone: T.negative, kind: "detail", group: "not_connected" },
  { id: "invalid_number", label: "Invalid number", tone: T.negative, kind: "detail", group: "not_connected" },
  { id: "hung_up_early", label: "Hung up early", tone: T.timeout, kind: "detail", group: "not_connected" },
  { id: "do_not_contact", label: "Do not contact", tone: T.negative, mandatory: true, kind: "detail" },
  { id: "blocked", label: "Blocked by policy", tone: T.blocked, mandatory: true, kind: "detail" },
  ...(manual
    ? ([
        { id: "task_overdue", label: "Task overdue", tone: T.timeout, kind: "detail" },
        { id: "task_skipped", label: "Task skipped", tone: T.neutral, kind: "detail" },
      ] as WfPortDef[])
    : [{ id: "failed", label: "Failed", tone: T.error, kind: "detail" } as WfPortDef]),
  { id: OTHERWISE_PORT, label: "Otherwise", tone: T.neutral, kind: "otherwise" },
];

const messageFields = (channel: string): WfFieldDef[] => [
  msgTemplateField,
  {
    key: "continueOnDelivery",
    label: "Continue on delivery",
    type: "toggle",
    help: "Off = the run waits here for a reply (with the reply window) before taking another port.",
  },
  { key: "replyWindowHours", label: "Reply window (hours)", type: "number", help: "No reply in this window → the no_response port." },
  ...(channel === "whatsapp"
    ? ([
        {
          key: "templateOnly",
          label: "Approved template only",
          type: "toggle",
          help: "Outside the 24-hour customer-service window only approved templates may be sent (§6.2).",
        },
      ] as WfFieldDef[])
    : []),
];

export const WF_NODES: Record<WfNodeKind, WfNodeDef> = {
  // ── Triggers ───────────────────────────────────────────────────────────────
  trigger_lead_created: {
    kind: "trigger_lead_created",
    label: "Lead created",
    category: "trigger",
    icon: "◉",
    accent: "#10B981",
    blurb: "Starts when a lead enters the target pipeline.",
    outputs: [{ id: "start", label: "Start", tone: T.positive }],
    fields: [],
    defaults: {},
  },
  trigger_stage_enter: {
    kind: "trigger_stage_enter",
    label: "Enters stage",
    category: "trigger",
    icon: "⇥",
    accent: "#10B981",
    blurb: "Starts when a lead is dragged into a stage (§5.2 binding).",
    outputs: [{ id: "start", label: "Start", tone: T.positive }],
    fields: [{ key: "laneId", label: "Stage", type: "select", optionsFrom: "lanes" }],
    defaults: { laneId: "" },
  },
  trigger_stage_leave: {
    kind: "trigger_stage_leave",
    label: "Leaves stage",
    category: "trigger",
    icon: "⇤",
    accent: "#10B981",
    blurb: "Starts when a lead leaves a stage.",
    outputs: [{ id: "start", label: "Start", tone: T.positive }],
    fields: [{ key: "laneId", label: "Stage", type: "select", optionsFrom: "lanes" }],
    defaults: { laneId: "" },
  },
  trigger_reply: {
    kind: "trigger_reply",
    label: "Inbound reply",
    category: "trigger",
    icon: "↩",
    accent: "#10B981",
    blurb: "Starts when the lead replies on any channel.",
    outputs: [{ id: "start", label: "Start", tone: T.positive }],
    fields: [{ key: "intent", label: "Reply intent (optional)", type: "text", placeholder: "positive | question | call_later …" }],
    defaults: { intent: "" },
  },
  trigger_manual: {
    kind: "trigger_manual",
    label: "Manual / bulk enroll",
    category: "trigger",
    icon: "▷",
    accent: "#10B981",
    blurb: "Started by a user, recipe button or the API.",
    outputs: [{ id: "start", label: "Start", tone: T.positive }],
    fields: [{ key: "note", label: "Note", type: "text" }],
    defaults: { note: "" },
  },
  trigger_inactivity: {
    kind: "trigger_inactivity",
    label: "Inactivity",
    category: "trigger",
    icon: "⏱",
    accent: "#10B981",
    blurb: "Starts when a lead has had no contact for N days (§7.4).",
    outputs: [{ id: "start", label: "Start", tone: T.positive }],
    fields: [{ key: "days", label: "Idle days", type: "number" }],
    defaults: { days: 14 },
  },

  // ── Channels (§6.2) ────────────────────────────────────────────────────────
  channel_call_ai: {
    kind: "channel_call_ai",
    label: "AI call",
    category: "channel",
    icon: "📞",
    accent: "#8B5CF6",
    blurb: "AI voice call using the Voice AI configuration; outcomes drive the branches.",
    outputs: callPorts(false),
    fields: [
      { key: "goal", label: "Call goal", type: "textarea", help: "What this call should achieve; the voice agent prompt is guided by it." },
      { key: "callingWindow", label: "Respect calling window", type: "toggle" },
      { key: "voicemail", label: "Voicemail behaviour", type: "select", options: [{ value: "hangup", label: "Hang up" }, { value: "message", label: "Leave approved message" }] },
      { key: "retryOnFailure", label: "Retry on technical failure", type: "toggle" },
    ],
    channel: "call",
    defaults: { goal: "Verify the lead and book a short meeting.", callingWindow: true, voicemail: "message", retryOnFailure: true },
  },
  channel_call_task: {
    kind: "channel_call_task",
    label: "Call task (manual)",
    category: "channel",
    icon: "☎",
    accent: "#8B5CF6",
    blurb: "Creates a call task for the owner/team; branches follow the logged disposition.",
    outputs: callPorts(true),
    fields: [
      { key: "assignee", label: "Assignee", type: "select", optionsFrom: "users", help: "Owner of the lead, or a specific user." },
      { key: "dueHours", label: "Due in (hours)", type: "number" },
      { key: "script", label: "Call script", type: "textarea" },
      { key: "skipIfContactedToday", label: "Skip if already contacted today", type: "toggle" },
    ],
    channel: "call",
    defaults: { assignee: "owner", dueHours: 2, script: "", skipIfContactedToday: true },
  },
  channel_sms: {
    kind: "channel_sms",
    label: "SMS",
    category: "channel",
    icon: "💬",
    accent: "#38BDF8",
    blurb: "Sends an SMS through the Policy Gate; replies are classified into intents.",
    outputs: [
      ...groupHandles("Delivered", "Not delivered"),
      { id: "delivered", label: "Delivered", tone: T.positive, mandatory: true, kind: "detail", group: "connected" },
      { id: "replied", label: "Replied", tone: T.positive, mandatory: true, kind: "detail", group: "connected", sentiment: "positive" },
      { id: "clicked", label: "Clicked link", tone: T.positive, kind: "detail", group: "connected", sentiment: "positive" },
      { id: "no_response", label: "No response", tone: T.timeout, mandatory: true, kind: "detail", group: "not_connected" },
      { id: "failed", label: "Failed", tone: T.negative, mandatory: true, kind: "detail", group: "not_connected" },
      { id: "blocked", label: "Blocked by policy", tone: T.blocked, mandatory: true, kind: "detail" },
      { id: OTHERWISE_PORT, label: "Otherwise", tone: T.neutral, kind: "otherwise" },
    ],
    fields: messageFields("sms"),
    channel: "sms",
    defaults: { template: "", continueOnDelivery: true, replyWindowHours: 48 },
  },
  channel_whatsapp: {
    kind: "channel_whatsapp",
    label: "WhatsApp",
    category: "channel",
    icon: "🟢",
    accent: "#22C55E",
    blurb: "WhatsApp message with 24-hour window rules and template fallback (§6.2).",
    outputs: [
      ...groupHandles("Delivered / engaged", "Not delivered"),
      { id: "delivered", label: "Delivered", tone: T.positive, mandatory: true, kind: "detail", group: "connected" },
      { id: "read", label: "Read", tone: T.positive, kind: "detail", group: "connected", sentiment: "positive" },
      { id: "button_clicked", label: "Button clicked", tone: T.positive, kind: "detail", group: "connected", sentiment: "positive" },
      { id: "replied", label: "Replied", tone: T.positive, mandatory: true, kind: "detail", group: "connected", sentiment: "positive" },
      { id: "no_response", label: "No response", tone: T.timeout, mandatory: true, kind: "detail", group: "not_connected" },
      { id: "failed", label: "Failed (not on WA / template)", tone: T.negative, mandatory: true, kind: "detail", group: "not_connected" },
      { id: "window_closed", label: "24h window closed", tone: T.timeout, mandatory: true, kind: "detail", group: "not_connected" },
      { id: "blocked", label: "Blocked by policy", tone: T.blocked, mandatory: true, kind: "detail" },
      { id: OTHERWISE_PORT, label: "Otherwise", tone: T.neutral, kind: "otherwise" },
    ],
    fields: messageFields("whatsapp"),
    channel: "whatsapp",
    defaults: { template: "", continueOnDelivery: true, replyWindowHours: 48, templateOnly: true },
  },
  channel_email: {
    kind: "channel_email",
    label: "Email",
    category: "channel",
    icon: "✉",
    accent: "#F59E0B",
    blurb: "Email with delivery, bounce, reply and complaint outcomes (§6.2).",
    outputs: [
      ...groupHandles("Delivered", "Not delivered"),
      { id: "delivered", label: "Delivered", tone: T.positive, mandatory: true, kind: "detail", group: "connected" },
      { id: "opened", label: "Opened", tone: T.positive, kind: "detail", group: "connected", sentiment: "info" },
      { id: "clicked", label: "Clicked link", tone: T.positive, kind: "detail", group: "connected", sentiment: "positive" },
      { id: "replied", label: "Replied", tone: T.positive, mandatory: true, kind: "detail", group: "connected", sentiment: "positive" },
      { id: "bounced_hard", label: "Hard bounce", tone: T.negative, mandatory: true, kind: "detail", group: "not_connected" },
      { id: "bounced_soft", label: "Soft bounce", tone: T.negative, kind: "detail", group: "not_connected" },
      { id: "no_response", label: "No response", tone: T.timeout, mandatory: true, kind: "detail", group: "not_connected" },
      { id: "unsubscribed", label: "Unsubscribed", tone: T.negative, mandatory: true, kind: "detail" },
      { id: "complaint", label: "Spam complaint", tone: T.negative, mandatory: true, kind: "detail" },
      { id: "blocked", label: "Blocked by policy", tone: T.blocked, mandatory: true, kind: "detail" },
      { id: OTHERWISE_PORT, label: "Otherwise", tone: T.neutral, kind: "otherwise" },
    ],
    fields: [
      msgTemplateField,
      { key: "continueOnDelivery", label: "Continue on delivery", type: "toggle" },
      { key: "replyWindowHours", label: "Reply window (hours)", type: "number" },
      { key: "tracking", label: "Open/click tracking", type: "toggle" },
    ],
    channel: "email",
    defaults: { template: "", continueOnDelivery: true, replyWindowHours: 72, tracking: true },
  },

  // ── Waits (§6.3) ───────────────────────────────────────────────────────────
  wait_duration: {
    kind: "wait_duration",
    label: "Wait duration",
    category: "wait",
    icon: "⏳",
    accent: "#71717A",
    blurb: "Pauses the run for a duration (lead-local quiet hours respected at send).",
    outputs: [{ id: "done", label: "Done", tone: T.neutral }],
    fields: [{ key: "durationMs", label: "Duration", type: "duration" }],
    defaults: { durationMs: 24 * 3600 * 1000 },
  },
  wait_until: {
    kind: "wait_until",
    label: "Wait until time",
    category: "wait",
    icon: "🕰",
    accent: "#71717A",
    blurb: "Waits until a local time of day (lead time zone), e.g. callbacks (§7.2).",
    outputs: [
      { id: "done", label: "Done", tone: T.neutral },
      { id: "timeout", label: "Timeout", tone: T.timeout },
    ],
    fields: [
      { key: "atLocalTime", label: "Local time (HH:MM)", type: "time" },
      { key: "useVariable", label: "Use {{callback_at}} instead", type: "toggle" },
      { key: "maxWaitHours", label: "Give up after (hours)", type: "number" },
    ],
    defaults: { atLocalTime: "10:00", useVariable: false, maxWaitHours: 72 },
  },
  wait_for_event: {
    kind: "wait_for_event",
    label: "Wait for event",
    category: "wait",
    icon: "🔔",
    accent: "#71717A",
    blurb: "Waits for a reply, call outcome or booking with a timeout port.",
    outputs: [
      { id: "done", label: "Event arrived", tone: T.positive },
      { id: "timeout", label: "Timeout", tone: T.timeout },
    ],
    fields: [
      {
        key: "event",
        label: "Event",
        type: "select",
        options: [
          { value: "message.replied", label: "Lead replies" },
          { value: "call.outcome", label: "Call outcome logged" },
          { value: "goal.reached", label: "Meeting booked / payment" },
        ],
      },
      { key: "timeoutHours", label: "Timeout (hours)", type: "number" },
    ],
    defaults: { event: "message.replied", timeoutHours: 48 },
  },

  // ── Logic (§6.4) ───────────────────────────────────────────────────────────
  condition: {
    kind: "condition",
    label: "Condition",
    category: "logic",
    icon: "◇",
    accent: "#94A3B8",
    blurb: "If/else on any run variable (intent, stage, score, attempts…).",
    outputs: [
      { id: "true", label: "True", tone: T.positive },
      { id: "false", label: "False", tone: T.negative },
    ],
    fields: [
      { key: "left", label: "Variable", type: "variable", placeholder: "{{intent}}" },
      {
        key: "op",
        label: "Operator",
        type: "select",
        options: [
          { value: "equals", label: "equals" },
          { value: "not_equals", label: "does not equal" },
          { value: "contains", label: "contains" },
          { value: "exists", label: "is set" },
          { value: "gt", label: "greater than" },
          { value: "lt", label: "less than" },
        ],
      },
      { key: "right", label: "Value", type: "text" },
    ],
    defaults: { left: "{{intent}}", op: "equals", right: "positive" },
  },
  switch_outcome: {
    kind: "switch_outcome",
    label: "Switch",
    category: "logic",
    icon: "⑂",
    accent: "#94A3B8",
    blurb: "Multi-way branch on a variable (call outcome, intent, language…).",
    outputs: [],
    fields: [
      { key: "variable", label: "Variable", type: "variable", placeholder: "{{call.outcome}}" },
      { key: "cases", label: "Cases (comma separated)", type: "text", help: "One output port per case, plus a default port." },
    ],
    defaults: { variable: "{{intent}}", cases: "positive, call_later, negative" },
  },
  split_ab: {
    kind: "split_ab",
    label: "A/B split",
    category: "logic",
    icon: "⚖",
    accent: "#94A3B8",
    blurb: "Percentage split for experiments (§6.4).",
    outputs: [
      { id: "a", label: "A", tone: T.neutral },
      { id: "b", label: "B", tone: T.neutral },
    ],
    fields: [{ key: "percentA", label: "A share (%)", type: "percent" }],
    defaults: { percentA: 50 },
  },
  merge: {
    kind: "merge",
    label: "Merge",
    category: "logic",
    icon: "⋏",
    accent: "#94A3B8",
    blurb: "Joins parallel branches before a shared step.",
    outputs: [{ id: "done", label: "Done", tone: T.neutral }],
    fields: [],
    defaults: {},
  },

  // ── CRM actions (§6.5) ─────────────────────────────────────────────────────
  crm_move_stage: {
    kind: "crm_move_stage",
    label: "Move stage",
    category: "crm",
    icon: "➜",
    accent: "#F43F5E",
    blurb: "Moves the lead in the pipeline CRM (human moves always win, §5.1).",
    outputs: [{ id: "done", label: "Done", tone: T.positive }],
    fields: [
      { key: "laneId", label: "Target stage", type: "select", optionsFrom: "lanes" },
      { key: "reason", label: "Reason", type: "text" },
    ],
    defaults: { laneId: "", reason: "Workflow" },
  },
  crm_add_tag: {
    kind: "crm_add_tag",
    label: "Add tag",
    category: "crm",
    icon: "🏷",
    accent: "#F43F5E",
    blurb: "Tags the lead (e.g. nurture_completed).",
    outputs: [{ id: "done", label: "Done", tone: T.positive }],
    fields: [{ key: "tag", label: "Tag", type: "text" }],
    defaults: { tag: "" },
  },
  crm_task: {
    kind: "crm_task",
    label: "Create task",
    category: "crm",
    icon: "📋",
    accent: "#F43F5E",
    blurb: "Creates a follow-up or callback task for the team.",
    outputs: [{ id: "done", label: "Done", tone: T.positive }],
    fields: [
      { key: "title", label: "Task title", type: "text" },
      { key: "type", label: "Type", type: "select", options: [{ value: "follow_up", label: "Follow up" }, { value: "callback", label: "Callback" }] },
      { key: "dueHours", label: "Due in (hours)", type: "number" },
    ],
    defaults: { title: "Workflow follow-up", type: "follow_up", dueHours: 24 },
  },
  crm_note: {
    kind: "crm_note",
    label: "Add note",
    category: "crm",
    icon: "📝",
    accent: "#F43F5E",
    blurb: "Writes a note on the lead timeline.",
    outputs: [{ id: "done", label: "Done", tone: T.positive }],
    fields: [{ key: "text", label: "Note", type: "textarea" }],
    defaults: { text: "" },
  },
  crm_set_dnc: {
    kind: "crm_set_dnc",
    label: "Mark do-not-contact",
    category: "crm",
    icon: "⛔",
    accent: "#F43F5E",
    blurb: "Marks the lead do-not-contact and suppresses (opt-out handling).",
    outputs: [{ id: "done", label: "Done", tone: T.positive }],
    fields: [
      {
        key: "scope",
        label: "Scope",
        type: "select",
        options: [{ value: "all", label: "All channels" }, { value: "channel", label: "Current channel only" }],
      },
    ],
    defaults: { scope: "all" },
  },
  crm_assign_owner: {
    kind: "crm_assign_owner",
    label: "Assign owner",
    category: "crm",
    icon: "👤",
    accent: "#F43F5E",
    blurb: "Assigns the lead to an owner (round-robin or fixed).",
    outputs: [{ id: "done", label: "Done", tone: T.positive }],
    fields: [{ key: "assignee", label: "Owner", type: "select", optionsFrom: "users" }],
    defaults: { assignee: "round_robin" },
  },

  // ── Flow control (§6.4) ────────────────────────────────────────────────────
  goal_reached: {
    kind: "goal_reached",
    label: "Goal reached",
    category: "flow",
    icon: "🎯",
    accent: "#6366F1",
    blurb: "Ends the run successfully (booking, payment, verified).",
    outputs: [],
    fields: [{ key: "reason", label: "Goal", type: "text" }],
    defaults: { reason: "Goal reached" },
    terminal: true,
  },
  stop: {
    kind: "stop",
    label: "Stop",
    category: "flow",
    icon: "■",
    accent: "#6366F1",
    blurb: "Ends the run with a reason (e.g. nurture completed).",
    outputs: [],
    fields: [{ key: "reason", label: "Reason", type: "text" }],
    defaults: { reason: "Completed" },
    terminal: true,
  },
};

// ─── Helpers ────────────────────────────────────────────────────────────────

export function nodeDef(kind: WfNodeKind): WfNodeDef {
  return WF_NODES[kind];
}

export function isChannel(kind: WfNodeKind): boolean {
  return WF_NODES[kind].category === "channel";
}

export function channelOf(kind: WfNodeKind): "call" | "sms" | "whatsapp" | "email" | null {
  return WF_NODES[kind].channel ?? null;
}

/** Dynamic outputs for switch nodes (one port per configured case + default). */
export function outputsOf(node: WfNode): WfPortDef[] {
  const def = nodeDef(node.kind);
  if (node.kind !== "switch_outcome") return def.outputs;
  const cases = String(node.config.cases ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return [
    ...cases.map((c) => ({ id: c, label: c.replace(/_/g, " "), tone: T.neutral as WfPortTone })),
    { id: "default", label: "Default", tone: T.neutral as WfPortTone },
  ];
}

export function portTone(node: WfNode, portId: string): WfPortTone {
  // §4.4 — per-node re-classification wins over the catalog default.
  return node.portOverrides?.[portId]?.polarity ?? outputsOf(node).find((p) => p.id === portId)?.tone ?? T.neutral;
}

/** Mandatory outcome ports that need coverage: their own string, their group
 *  string, the Otherwise string or an explicit "Stop here" (§6.2, PS-10). */
export function mandatoryPorts(node: WfNode): string[] {
  return outputsOf(node)
    .filter((p) => p.mandatory && p.id !== OTHERWISE_PORT)
    .map((p) => p.id);
}

/** §4.2 — reachability group of an outcome, honoring per-node overrides (§8.4). */
export function outcomeGroupOf(node: WfNode, portId: string): WfOutcomeGroup | null {
  const override = node.portOverrides?.[portId]?.group;
  if (override) return override;
  return outputsOf(node).find((p) => p.id === portId)?.group ?? null;
}

/** §4.3 — sentiment badge for detail strings inside the Connected group. */
export function sentimentOf(node: WfNode, portId: string): WfSentiment | null {
  return outputsOf(node).find((p) => p.id === portId)?.sentiment ?? null;
}

export function groupHandleOf(group: WfOutcomeGroup): string {
  return group === "connected" ? GROUP_CONNECTED : GROUP_NOT_CONNECTED;
}

/** Detail handles belonging to a group (after overrides). */
export function detailPortsOf(node: WfNode, group: WfOutcomeGroup): WfPortDef[] {
  return outputsOf(node).filter((p) => p.kind === "detail" && outcomeGroupOf(node, p.id) === group);
}

/** §4.4 — headline labels, renamable per node. */
export function groupLabelsOf(node: WfNode): { connected: string; not_connected: string } {
  const defaults = {
    connected: outputsOf(node).find((p) => p.id === GROUP_CONNECTED)?.label ?? "Connected",
    not_connected: outputsOf(node).find((p) => p.id === GROUP_NOT_CONNECTED)?.label ?? "Not connected",
  };
  return {
    connected: node.labels?.group_connected || defaults.connected,
    not_connected: node.labels?.group_not_connected || defaults.not_connected,
  };
}

/** §19.6 — outcomes explicitly parked as "Stop here". */
export function stopHereSet(node: WfNode): Set<string> {
  return new Set(node.stopHere ?? []);
}

export const SENTIMENT_ICON: Record<WfSentiment, string> = {
  positive: "👍",
  negative: "👎",
  timing: "⏰",
  info: "ℹ",
  human: "🙋",
};

/** §5.3 — rule-based "suggested next steps" per handle/polarity. */
const SUGGESTED_NEXT: Record<string, WfNodeKind[]> = {
  [GROUP_CONNECTED]: ["crm_move_stage", "crm_task", "channel_whatsapp", "crm_add_tag", "goal_reached"],
  [GROUP_NOT_CONNECTED]: ["wait_duration", "channel_sms", "channel_call_ai", "crm_task"],
  connected_interested: ["crm_move_stage", "crm_task", "channel_whatsapp", "goal_reached"],
  call_later: ["channel_sms", "wait_until", "crm_task"],
  connected_not_interested: ["crm_note", "crm_add_tag", "crm_move_stage", "stop"],
  send_info: ["channel_whatsapp", "channel_email", "wait_duration"],
  needs_human: ["crm_task", "stop"],
  do_not_contact: ["crm_set_dnc", "stop"],
  no_answer: ["wait_duration", "channel_sms", "channel_call_ai", "crm_task"],
  busy: ["wait_duration", "channel_call_ai"],
  unreachable: ["channel_sms", "wait_duration"],
  voicemail: ["channel_sms", "wait_duration"],
  wrong_number: ["crm_task", "stop"],
  invalid_number: ["crm_add_tag", "crm_task", "stop"],
  hung_up_early: ["wait_duration", "channel_sms"],
  failed: ["channel_whatsapp", "channel_email", "crm_task"],
  no_response: ["channel_email", "crm_task", "crm_move_stage"],
  bounced_hard: ["crm_add_tag", "channel_sms", "stop"],
  window_closed: ["channel_sms", "channel_email"],
  blocked: ["wait_until", "channel_email", "crm_task"],
  otherwise: ["crm_task", "wait_duration", "stop"],
  start: ["channel_sms", "channel_call_ai", "channel_email", "crm_task", "wait_duration"],
};

export function suggestedNextSteps(node: WfNode, portId: string): WfNodeKind[] {
  const explicit = SUGGESTED_NEXT[portId];
  if (explicit) return explicit;
  const tone = portTone(node, portId);
  if (tone === "timeout") return SUGGESTED_NEXT.no_response;
  if (tone === "blocked") return SUGGESTED_NEXT.blocked;
  if (tone === "error") return SUGGESTED_NEXT.failed;
  if (tone === "negative") return SUGGESTED_NEXT[GROUP_NOT_CONNECTED];
  if (tone === "positive") return SUGGESTED_NEXT[GROUP_CONNECTED];
  return SUGGESTED_NEXT.otherwise;
}

let nodeSeq = 0;
export function makeNode(kind: WfNodeKind, x: number, y: number, label?: string): WfNode {
  nodeSeq += 1;
  return {
    key: `${kind}_${Date.now().toString(36)}${nodeSeq.toString(36)}`,
    kind,
    label: label ?? nodeDef(kind).label,
    x,
    y,
    config: { ...nodeDef(kind).defaults },
  };
}

/** Estimated per-touch cost in ₹ used by the estimator (§12.4 style). */
export const WF_COST_PER_TOUCH: Record<string, number> = {
  call: 18, // ≈ 1–2 billable minutes of AI call
  sms: 0.12,
  whatsapp: 0.25,
  email: 0.05,
};

export const WF_VARIABLES = [
  "{{lead.first_name}}",
  "{{lead.name}}",
  "{{lead.phone}}",
  "{{lead.language}}",
  "{{business_name}}",
  "{{offer}}",
  "{{callback_at}}",
  "{{call.outcome}}",
  "{{intent}}",
  "{{attempts.call}}",
  "{{stage.name}}",
];
