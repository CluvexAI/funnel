// Domain model for Pipelines + AI Sales Agent + CRM workspace.
// Mirrors the schema in adoll-pipeline-implementation-plan-v2.1-crm-ai-agent.md
// (§7 data model, §19.9 CRM additions) as client-side collections.

export type Channel = "sms" | "call" | "email";
export type PresetKey = "standard" | "sales_temperature" | "task" | "blank";
export type PipelineType = "opportunity" | "task";
export type StageKind = "open" | "scheduled" | "won" | "lost" | "parked";
export type AgentGoal = "book_meeting" | "sell" | "verify_only";
export type AutonomyLevel = 0 | 1 | 2;
export type VerificationStatus = "unverified" | "verified" | "invalid" | "wrong_person";

// ─── AI agent configuration plan (cluvex-ai-agent-configuration-implementation-plan) ─

export type AgentLifecycle = "not_configured" | "draft" | "ready" | "live" | "paused" | "error";

export type ChannelConnectionStatus =
  | "not_connected"
  | "connecting"
  | "pending_verification"
  | "verified"
  | "active"
  | "degraded"
  | "failed";

/** §9.3 — single machine-readable stop reason shown in the lead drawer. */
export type StopReasonCode =
  | "no_agent_configured"
  | "agent_draft"
  | "agent_paused_pipeline"
  | "agent_paused_org"
  | "human_takeover"
  | "do_not_contact"
  | "suppressed"
  | "no_consent_sms"
  | "no_consent_call"
  | "no_consent_email"
  | "quiet_hours"
  | "invalid_contact"
  | "budget_exhausted"
  | "rate_limited"
  | "awaiting_approval"
  | "handoff_needed"
  | "stop_condition_met"
  | "cadence_complete"
  | "terminal_stage"
  | "provider_error";

export type ReadinessSeverity = "blocker" | "warning" | "info";
export type ReadinessStatus = "pass" | "fail" | "pending";

/** §6 readiness check result — `fix` deep-links to the tab that resolves it. */
export interface ReadinessCheck {
  id: "R1" | "R2" | "R3" | "R4" | "R5" | "R6" | "R7" | "R8" | "R9" | "R10" | "R11" | "R12" | "R13" | "R14" | "R15" | "R16";
  severity: ReadinessSeverity;
  status: ReadinessStatus;
  message: string;
  detail?: string;
  fix?: "setup" | "knowledge" | "channels" | "rules" | "stages" | "autonomy" | "test" | "overview";
}

/** §10 / CFG-2 — immutable published snapshot of config + playbook. */
export interface AgentConfigVersion {
  id: string;
  agentConfigId: string;
  version: number;
  status: "published" | "archived";
  snapshot: {
    config: AgentConfig;
    playbook: PlaybookStep[];
  };
  summary: string;
  createdBy: string;
  createdAt: number;
}

/** CFG-15 — audit trail for config changes. */
export interface AgentConfigAuditEntry {
  id: string;
  agentConfigId: string;
  userId: string;
  userName: string;
  action: "create" | "update" | "publish" | "rollback" | "enable" | "disable" | "pause" | "resume";
  version?: number;
  changes: string[];
  at: number;
}

/** §8.1 — saved simulator conversation replayed on publish. */
export interface AgentGoldenConversation {
  id: string;
  agentConfigId: string;
  name: string;
  persona: string;
  transcript: { role: "lead" | "agent"; body: string; decision?: PolicyDecision; reason?: string }[];
  createdAt: number;
}

export type CallOutcome =
  | "verified"
  | "no_answer"
  | "voicemail"
  | "invalid_number"
  | "wrong_person"
  | "callback_requested"
  | "declined"
  | "do_not_contact"
  | "needs_human";

export type Disposition =
  | "connected_interested"
  | "connected_not_interested"
  | "call_later"
  | "no_answer"
  | "busy"
  | "voicemail_left"
  | "wrong_number"
  | "invalid_number"
  | "do_not_contact";

export const CALL_OUTCOMES: CallOutcome[] = [
  "verified",
  "no_answer",
  "voicemail",
  "invalid_number",
  "wrong_person",
  "callback_requested",
  "declined",
  "do_not_contact",
  "needs_human",
];

export const DISPOSITIONS: { key: Disposition; label: string }[] = [
  { key: "connected_interested", label: "Connected – interested" },
  { key: "connected_not_interested", label: "Connected – not interested" },
  { key: "call_later", label: "Call later" },
  { key: "no_answer", label: "No answer" },
  { key: "busy", label: "Busy" },
  { key: "voicemail_left", label: "Voicemail left" },
  { key: "wrong_number", label: "Wrong number" },
  { key: "invalid_number", label: "Invalid number" },
  { key: "do_not_contact", label: "Do not contact" },
];

// ─── Pipeline & stages ───────────────────────────────────────────────────────

export interface Pipeline {
  id: string;
  name: string;
  color: string;
  createdAt: number;
  preset: PresetKey;
  type: PipelineType;
}

export interface OnEnterAction {
  action: "notify" | "create_task" | "pause_agent" | "stop_agent" | "resume_agent";
  title?: string;
}

export interface Lane {
  id: string;
  pipelineId: string;
  name: string;
  color: string;
  sortOrder: number;
  stageKind: StageKind;
  requireReason: boolean;
  requireDatetime: boolean;
  requireAmount: boolean;
  wipLimit: number | null;
  onEnter: OnEnterAction[];
}

export interface PresetDef {
  key: PresetKey;
  name: string;
  desc: string;
  stages: {
    name: string;
    color: string;
    stageKind: StageKind;
    requireReason?: boolean;
    requireDatetime?: boolean;
    requireAmount?: boolean;
  }[];
}

export const STAGE_PRESETS: PresetDef[] = [
  {
    key: "standard",
    name: "Standard",
    desc: "New → Contacted → Qualified",
    stages: [
      { name: "New", color: "#6366F1", stageKind: "open" },
      { name: "Contacted", color: "#0EA5E9", stageKind: "open" },
      { name: "Qualified", color: "#22C55E", stageKind: "open" },
    ],
  },
  {
    key: "sales_temperature",
    name: "Sales temperature",
    desc: "New → Cold → Warm → Hot → Call Later → Not Interested → Won → Lost",
    stages: [
      { name: "New", color: "#6366F1", stageKind: "open" },
      { name: "Cold", color: "#38BDF8", stageKind: "open" },
      { name: "Warm", color: "#F59E0B", stageKind: "open" },
      { name: "Hot", color: "#F43F5E", stageKind: "open" },
      { name: "Call Later", color: "#8B5CF6", stageKind: "scheduled", requireDatetime: true },
      { name: "Not Interested", color: "#64748B", stageKind: "parked", requireReason: true },
      { name: "Won", color: "#10B981", stageKind: "won", requireAmount: true },
      { name: "Lost", color: "#71717A", stageKind: "lost", requireReason: true },
    ],
  },
  {
    key: "task",
    name: "Task board",
    desc: "To Do → Doing → Done",
    stages: [
      { name: "To Do", color: "#6366F1", stageKind: "open" },
      { name: "Doing", color: "#F59E0B", stageKind: "open" },
      { name: "Done", color: "#10B981", stageKind: "won" },
    ],
  },
  {
    key: "blank",
    name: "Blank",
    desc: "Single “New” stage",
    stages: [{ name: "New", color: "#6366F1", stageKind: "open" }],
  },
];

// ─── Leads ───────────────────────────────────────────────────────────────────

export interface SnapshotField {
  question: string;
  fieldType: string;
  answer: string;
  order: number;
}

export interface SourceMeta {
  pageTitle?: string;
  referrer?: string;
  device?: string;
  url?: string;
  utm?: Record<string, string>;
}

export type ConsentStatus = "granted" | "withdrawn";

export interface ConsentRecord {
  id: string;
  leadId: string;
  channel: Channel | "whatsapp";
  status: ConsentStatus;
  source: "page_form" | "import" | "manual" | "api" | "verbal";
  sourcePageId?: string;
  consentText?: string;
  at: number;
  actor: "lead" | "user";
  /** §9.4 grant dialog — how consent was obtained (signed form, recorded call, …). */
  method?: "form" | "verbal" | "written" | "import" | "other";
  evidenceNote?: string;
  evidenceUrl?: string;
  attested?: boolean;
  grantedBy?: string;
}

export type SuppressionReason = "opt_out" | "bounce" | "complaint" | "dnd" | "manual" | "dnc";

export interface SuppressionEntry {
  id: string;
  channel: Channel;
  value: string;
  identifierType: "phone" | "email";
  reason: SuppressionReason;
  at: number;
  leadId?: string;
}

export type AgentRunStatus = "idle" | "scheduled" | "held" | "awaiting_approval" | "stopped" | "done";

export interface CrmLead {
  id: string;
  pipelineId: string;
  laneId: string;
  /** fractional order inside the lane (§19.3) */
  position: number;
  version: number;
  name: string;
  email: string;
  phone: string;
  createdAt: number;
  updatedAt: number;
  updatedBy?: string;
  sourcePageId: string | null;
  sourceMeta: SourceMeta | null;
  formSnapshot: SnapshotField[];
  verificationStatus: VerificationStatus;
  verifiedAt?: number;
  doNotContact: boolean;
  agentState: string;
  agentPaused: boolean;
  pauseUntil?: number;
  agentStepIndex: number;
  agentNextRunAt: number | null;
  agentRunStatus: AgentRunStatus;
  agentStoppedReason?: string;
  lostReason?: string;
  wonAt?: number;
  wonAmount?: number;
  timezone?: string;
  ownerId: string | null;
  callAttempts: number;
  lastContactedAt?: number;
  nextTaskDueAt?: number;
  flags: string[];
  tagIds: string[];
}

// ─── CRM activity ────────────────────────────────────────────────────────────

export type ActorType = "user" | "agent" | "automation" | "import";

export interface StageHistoryEntry {
  id: string;
  leadId: string;
  fromLaneId: string;
  toLaneId: string;
  movedByType: ActorType;
  movedById?: string;
  movedByName?: string;
  reason?: string;
  note?: string;
  amount?: number;
  at: number;
}

export interface LeadNote {
  id: string;
  leadId: string;
  authorId: string;
  authorName: string;
  body: string;
  pinned: boolean;
  createdAt: number;
  editedAt?: number;
}

export type TaskStatus = "open" | "done" | "snoozed" | "cancelled";

export interface LeadTask {
  id: string;
  leadId: string;
  type: "callback" | "follow_up" | "custom";
  title: string;
  note?: string;
  dueAt: number;
  assigneeId: string | null;
  assigneeName: string;
  status: TaskStatus;
  reminderBeforeMinutes: number | null;
  snoozedUntil?: number;
  createdBy: string;
  createdAt: number;
  completedAt?: number;
}

export interface LeadCall {
  id: string;
  leadId: string;
  userId: string;
  userName: string;
  method: "tel_link" | "bridge" | "softphone" | "ai_agent";
  numberDialed: string;
  startedAt: number;
  endedAt?: number;
  durationS?: number;
  disposition?: Disposition;
  outcome?: CallOutcome;
  notes?: string;
  byAgent: boolean;
  recordingConsent?: boolean;
  precheck?: {
    dnd: boolean;
    consent: boolean;
    quietHoursOk: boolean;
    localTime: string;
    overrideReason?: string;
  };
}

export interface LeadTag {
  id: string;
  name: string;
  color: string;
}

export interface LeadFieldEdit {
  id: string;
  leadId: string;
  fieldKey: string;
  oldValue: string;
  newValue: string;
  editedBy: string;
  at: number;
}

export interface LeadFilters {
  query?: string;
  laneId?: string;
  ownerId?: string;
  verification?: VerificationStatus | "any";
  agentState?: "paused" | "active" | "stopped" | "any";
  dnd?: boolean;
  hasTaskDue?: boolean;
  tagId?: string;
}

export interface SavedView {
  id: string;
  pipelineId: string;
  name: string;
  filters: LeadFilters;
  shared: boolean;
  createdAt: number;
}

export interface CallScript {
  pipelineId: string;
  title: string;
  body: string;
  updatedAt: number;
}

export type DispositionMap = Record<Disposition, string | null>;

export interface AppUser {
  id: string;
  name: string;
  role: "owner" | "admin" | "manager" | "rep" | "viewer";
}

// ─── AI Agent ────────────────────────────────────────────────────────────────

export type StageMapKey =
  | "verified_interested"
  | "verified_not_now"
  | "no_answer"
  | "callback_requested"
  | "invalid"
  | "declined"
  | "do_not_contact"
  | "needs_human"
  | "reply_interested"
  | "call_later"
  | "not_interested"
  | "hot"
  | "won"
  | "lost";

export interface BusinessProfile {
  businessName: string;
  offerSummary: string;
  tone: "friendly" | "professional" | "concise";
  language: string;
  signature: string;
  links: string;
  faq: { q: string; a: string }[];
}

export interface AgentConfig {
  id: string;
  pipelineId: string;
  enabled: boolean;
  paused: boolean;
  pauseReason?: string;
  testMode: boolean;
  goal: AgentGoal;
  autonomyLevel: AutonomyLevel;
  approvalsRequiredUntil: number;
  approvalsUsed: number;
  playbookTemplate: "webinar" | "direct_sale" | "verify_only" | "custom";
  speed: "real" | "fast";
  businessProfile: BusinessProfile;
  channels: {
    sms: { enabled: boolean; senderId: string };
    voice: { enabled: boolean; number: string };
    email: { enabled: boolean; from: string };
  };
  quietHours: { enabled: boolean; start: string; end: string };
  maxTouches: number;
  dailyCaps: { sms: number; call: number; email: number };
  dayStamp: string;
  dayCounts: { sms: number; call: number; email: number };
  maxDiscountPct: number;
  priceFloor: number;
  allowedOffers: { name: string; price: number }[];
  monthlyBudget: number;
  handoffAboveAmount: number;
  stageMap: Partial<Record<StageMapKey, string>>;
  testSent: boolean;
  createdAt: number;
  updatedAt: number;

  // ── agent-configuration plan additions ─────────────────────────────────────
  /** §7.4 per-channel connection lifecycle (simulated provider state). */
  channelStatus: {
    sms: ChannelConnectionStatus;
    voice: ChannelConnectionStatus;
    email: ChannelConnectionStatus;
  };
  /** R5 — SMS sender/templates approved (simulated DLT A2P registration). */
  smsTemplatesApproved: boolean;
  /** R6 — email auth records present (simulated SPF/DKIM/DMARC check). */
  emailAuth: { spf: boolean; dkim: boolean; dmarc: boolean };
  /** §7.3 — locked voice disclosure template (start with variant, not an edit). */
  disclosureText: string;
  /** R6 — footer address required on every commercial email. */
  emailFooter: { address: string; unsubscribe: boolean };
  /** R15 — tool integrations the playbook depends on. */
  tools: { calendar: boolean; payment: boolean };
  /** §10 / CFG-2 — draft vs published version tracking. */
  publishedVersion: number;
  draftDirty: boolean;
  /** §4.5 launch state. */
  launchedAt: number | null;
  /** R13 — first-launch test checklist (simulator · owner test · dry run). */
  tests: { simulator: boolean; ownerSend: boolean; dryRun: boolean };
  /** §17 banned claims guard (CFG-5). */
  bannedClaims: string[];
  /** R16 — pilot daily lead cap (CFG-12 default 20). */
  dailyLeadCap: number;
  /** CFG-12 — run only on leads created after launch (no backfill) unless opted in. */
  newLeadsOnly: boolean;
  /** CFG-13 — backfill explicitly opted in at launch. */
  backfillEnabled: boolean;
  /** R14 — deal handoff recipient shown in drawer CTAs. */
  handoffTo: string;
}

export type PlaybookChannel = Channel | "wait" | "task";

export interface PlaybookStep {
  id: string;
  agentConfigId: string;
  order: number;
  channel: PlaybookChannel;
  label: string;
  delaySeconds: number;
  body: string;
  condition: "always" | "verified" | "unverified" | "no_reply";
  enabled: boolean;
}

export interface MessageTemplate {
  id: string;
  channel: Channel;
  name: string;
  body: string;
  variables: string[];
  approved: boolean;
}

export type PolicyDecision = "allowed" | "needs_approval" | "blocked";

export type AgentActionType =
  | "send_sms"
  | "place_call"
  | "send_email"
  | "schedule_followup"
  | "move_lane"
  | "create_payment_link"
  | "book_meeting"
  | "handoff"
  | "stop"
  | "task"
  | "inbound_reply";

export type AgentActionStatus =
  | "queued"
  | "pending_approval"
  | "sent"
  | "delivered"
  | "failed"
  | "cancelled"
  | "blocked";

export interface AgentAction {
  id: string;
  leadId: string;
  agentConfigId: string;
  actionType: AgentActionType;
  channel?: Channel;
  direction: "outbound" | "inbound";
  payload: {
    to?: string;
    body?: string;
    subject?: string;
    offerName?: string;
    discountPct?: number;
    laneId?: string;
    laneReason?: string;
    dueAt?: number;
    amount?: number;
    summary?: string;
    outcome?: CallOutcome;
    trigger?: string;
    sandbox?: boolean;
  };
  idempotencyKey: string;
  policyDecision: PolicyDecision;
  policyReason?: string;
  status: AgentActionStatus;
  approvedBy?: string;
  approvedAt?: number;
  executedAt?: number;
  cost: number;
  stepIndex?: number;
  at: number;
}

export interface Approval {
  id: string;
  agentActionId: string;
  leadId: string;
  status: "pending" | "approved" | "rejected" | "edited";
  editedPayload?: AgentAction["payload"];
  reason?: string;
  decidedAt?: number;
  decidedBy?: string;
  createdAt: number;
}

export interface AgentRun {
  id: string;
  leadId: string;
  agentConfigId: string;
  triggerEvent: string;
  stateBefore: string;
  stateAfter: string;
  model: string;
  promptVersion: string;
  cost: number;
  traceId: string;
  at: number;
}

export interface UsageLedgerEntry {
  id: string;
  agentActionId: string;
  leadId: string;
  units: number;
  unitType: "sms_segment" | "call_minute" | "email" | "llm_token";
  cost: number;
  at: number;
}

export interface KnowledgeSource {
  id: string;
  agentConfigId: string;
  type: "file" | "url" | "text" | "faq";
  title: string;
  status: "ready" | "indexing" | "failed";
  updatedAt: number;
}

// ─── Root store ──────────────────────────────────────────────────────────────

export interface CrmDb {
  version: 1;
  pipelines: Pipeline[];
  lanes: Lane[];
  leads: CrmLead[];
  stageHistory: StageHistoryEntry[];
  notes: LeadNote[];
  tasks: LeadTask[];
  calls: LeadCall[];
  tags: LeadTag[];
  savedViews: SavedView[];
  callScripts: CallScript[];
  dispositionMaps: { pipelineId: string; map: DispositionMap }[];
  consentRecords: ConsentRecord[];
  suppression: SuppressionEntry[];
  fieldEdits: LeadFieldEdit[];
  agentConfigs: AgentConfig[];
  agentConfigVersions: AgentConfigVersion[];
  agentConfigAudit: AgentConfigAuditEntry[];
  agentGolden: AgentGoldenConversation[];
  playbookSteps: PlaybookStep[];
  templates: MessageTemplate[];
  approvals: Approval[];
  actions: AgentAction[];
  runs: AgentRun[];
  ledger: UsageLedgerEntry[];
  knowledge: KnowledgeSource[];
  users: AppUser[];
  currentUserId: string;
}

export const DEFAULT_OWNER: AppUser = { id: "u-owner", name: "Tanmoy", role: "owner" };

export const CHANNEL_LABEL: Record<Channel, string> = { sms: "SMS", call: "Call", email: "Email" };

export const AGENT_DOT: Record<string, string> = {
  on: "#10B981",
  paused: "#F59E0B",
  setup: "#F43F5E",
  off: "#6B7280",
};

/** §4.2 lifecycle badges. */
export const LIFECYCLE_META: Record<AgentLifecycle, { label: string; badge: string; hint: string }> = {
  not_configured: { label: "Not configured", badge: "badge-neutral", hint: "No AI agent set up for this pipeline yet." },
  draft: { label: "Draft", badge: "badge", hint: "Configuration has unpublished changes." },
  ready: { label: "Ready", badge: "badge-warning", hint: "Published and ready to go live — no blockers." },
  live: { label: "Live", badge: "badge-success", hint: "Agent is live and processing leads." },
  paused: { label: "Paused", badge: "badge-warning", hint: "Agent is paused — no outbound touches." },
  error: { label: "Needs attention", badge: "badge-danger", hint: "A channel or budget is degraded." },
};
