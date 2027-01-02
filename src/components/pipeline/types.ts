// Domain model for Pipelines + AI Sales Agent + CRM workspace.
// Mirrors the schema in adoll-pipeline-implementation-plan-v2.1-crm-ai-agent.md
// (§7 data model, §19.9 CRM additions) as client-side collections.

export type Channel = "sms" | "call" | "email";
export type PresetKey = "standard" | "sales_temperature" | "task" | "blank" | "audit_outreach";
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
  id: "R1" | "R2" | "R3" | "R4" | "R5" | "R6" | "R7" | "R8" | "R9" | "R10" | "R11" | "R12" | "R13" | "R14" | "R15" | "R16" | "R17";
  severity: ReadinessSeverity;
  status: ReadinessStatus;
  message: string;
  detail?: string;
  fix?: "setup" | "knowledge" | "channels" | "rules" | "stages" | "autonomy" | "test" | "overview" | "voice";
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
  action: "create" | "update" | "publish" | "rollback" | "discard" | "enable" | "disable" | "pause" | "resume";
  version?: number;
  changes: string[];
  at: number;
}

/** §9.1 / §15 — organisation-wide agent kill switch (surfaces `agent_paused_org`). */
export interface OrgAgentPause {
  by: string;
  at: number;
  reason: string;
}

export type AgentAlertKind =
  | "consent_anomaly"
  | "channel_degraded"
  | "budget"
  | "error_spike"
  | "opt_out_spike"
  | "approval_backlog"
  | "config_published"
  | "kill_switch"
  | "guardrail_override"
  | "test_failed";

/** §14 — in-app health alerts (channel lapsed, budget, spikes, anomalies). */
export interface AgentAlert {
  id: string;
  kind: AgentAlertKind;
  severity: "info" | "warning" | "critical";
  title: string;
  detail: string;
  pipelineId?: string;
  at: number;
  read: boolean;
}

/** §8.1 — saved simulator conversation replayed on publish. */
export interface AgentGoldenConversation {
  id: string;
  agentConfigId: string;
  name: string;
  persona: string;
  transcript: {
    role: "lead" | "agent";
    body: string;
    decision?: PolicyDecision;
    reason?: string;
    /** replay inputs — without them a publish can't reproduce the same decision */
    channel?: Channel;
    simConsent?: "granted" | "withdrawn";
    discountPct?: number;
  }[];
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
  /**
   * "sales" marks the one automatic Sales Pipeline per workspace (filled by audit reports). "funnel" marks the Funnel & Website CRM
   * (filled by funnel and website forms). Their automatic stages cannot be deleted or renamed.
   */
  system?: "sales" | "funnel";
}

/** One per workspace, so a website can point at it before the CRM has created it. */
export const FUNNEL_PIPELINE_ID = "pipe-funnel";
export const FUNNEL_PIPELINE_NAME = "Funnel & Website CRM";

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
  /** One helper line shown under the stage name on the Sales Pipeline board. */
  hint?: string;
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
    hint?: string;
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
    key: "audit_outreach",
    name: "Audit outreach",
    desc: "New Leads → Report Sent → Meeting Booked → Not Interested → Won → Lost",
    stages: [
      { name: "New Leads", color: "#6366F1", stageKind: "open", hint: "Fresh leads land here when you generate an audit report." },
      { name: "Report Sent", color: "#0EA5E9", stageKind: "open", hint: "You've sent the audit report. Follow up to start a conversation." },
      { name: "Meeting Booked", color: "#22C55E", stageKind: "scheduled", requireDatetime: true, hint: "A meeting is scheduled with this lead. Prepare and show up!" },
      { name: "Not Interested", color: "#64748B", stageKind: "parked", requireReason: true, hint: "Lead declined. Archive or revisit later." },
      { name: "Won", color: "#10B981", stageKind: "won", requireAmount: true, hint: "They became a client." },
      { name: "Lost", color: "#71717A", stageKind: "lost", requireReason: true, hint: "Did not work out." },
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
  /** First / last touch (click ids, UTMs, ad macros) captured by the tracking script; shown on the lead in the Admin report. */
  attribution?: import("@/lib/tracking/types").Attribution;
  /** Id of the server-side conversion event for this lead; used to send the Won stage back to the ad platforms. */
  eventId?: string;
  /** The website funnel the form belonged to. */
  funnelId?: string;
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
  /** Where the lead came from. Leads made by the Sales Pipeline automation are "ai_audit" or "lead_finder". */
  origin?: "lead_finder" | "ai_audit" | "form" | "manual";
  /** The Google place id, the business's site and its place: used to recognise the same business again (no duplicates). */
  placeId?: string;
  website?: string;
  city?: string;
  category?: string;
  /** The AI Audit made for this lead (link: /ai-audit/<auditId>) and its overall score. */
  auditId?: string;
  auditScore?: number;
  /** The client portal created for this lead (it converted). */
  portalId?: string;
  /** Funnel & Website CRM: the furthest watch mark (50 or 90) that has already moved this card, so a card moved back by hand stays. */
  watchStage?: number;
  /** Set while the lead is in the trash bin (db.trash). */
  trashedAt?: number;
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

export interface SmsTemplate {
  id: string;
  name: string;
  /** §7.1.3 India — registered DLT template id (empty for global providers). */
  dltId: string;
  body: string;
  status: "pending" | "approved" | "rejected";
  category: "confirmation" | "reminder" | "follow_up";
}

// ─── Voice AI (provider connections, canonical settings, call logs) ─────────

export type VoiceProviderId = "vapi" | "retell" | "bolna" | "custom";

/** §6 — canonical settings a provider can execute; unsupported ones are disabled in the UI. */
export type VoiceCapabilityKey =
  | "priorityProcessing"
  | "backchannel"
  | "denoising"
  | "recording"
  | "voicemail"
  | "endOfTurnWait"
  | "interruption"
  | "pronunciationDictionary"
  | "knowledge"
  | "perLanguageVoices"
  | "fallbackModel"
  | "perCallOverrides"
  | "webhookSignature";

export interface VoiceCapabilities {
  provider: VoiceProviderId;
  supported: Record<VoiceCapabilityKey, boolean>;
  /** Canonical → provider field, shown read-only next to each control (§12.1). */
  mapping: Partial<Record<string, string>>;
  languages: string[];
  stt: { id: string; label: string; note: string; ttftMs?: number }[];
  tts: { id: string; label: string; note: string; ttfBMs?: number }[];
}

export interface VoicePhoneNumber {
  id: string;
  e164: string;
  label: string;
  callerIdVerified: boolean;
  region: string;
  assignedPipelineId: string | null;
}

/** §12.3 — who may listen to call recordings (every playback is written to the audit log). */
export type VoiceAccessRole = "owner" | "manager" | "analyst";

/** §7 — BYO provider connection (secrets are masked; only the last 4 chars are stored). */
export interface VoiceProviderConnection {
  id: string;
  provider: VoiceProviderId;
  name: string;
  keyMasked: string;
  keyLast4: string;
  orgId: string;
  status: "connected" | "degraded" | "failed" | "disconnected";
  statusDetail: string;
  webhookSecret: string;
  webhookEndpoint: string;
  webhookLastTestAt: number | null;
  capabilities: VoiceCapabilities | null;
  numbers: VoicePhoneNumber[];
  dpaAcknowledged: boolean;
  connectedAt: number;
  lastHealthCheckAt: number;
}

export interface VoiceCallTurn {
  idx: number;
  speaker: "agent" | "user";
  text: string;
  atMs: number;
  confidence: number;
  sttMs: number;
  llmTtftMs: number;
  toolMs: number;
  ttsTtfbMs: number;
  totalMs: number;
  interrupted: boolean;
}

export interface VoiceCallTool {
  name: string;
  input: string;
  output: string;
  status: "ok" | "blocked" | "error";
  durationMs: number;
  policyDecision: PolicyDecision;
  reason?: string;
}

export interface VoiceCallCost {
  component: "telephony" | "stt" | "llm" | "tts" | "platform";
  units: number;
  unitType: string;
  unitPrice: number;
  multiplier: number;
  amount: number;
}

/** §14.1 — one row per placed call (test calls and live calls share the log). */
export interface VoiceCallSession {
  id: string;
  pipelineId: string;
  agentConfigId: string;
  configVersion: number;
  leadId: string | null;
  leadName: string;
  provider: VoiceProviderId;
  connectionId: string;
  providerCallId: string;
  toNumber: string;
  language: string;
  startedAt: number;
  endedAt: number;
  durationS: number;
  status: "completed" | "failed";
  outcome: string;
  endReason: "completed" | "customer_hung_up" | "silence_timeout" | "max_duration" | "voicemail" | "error" | "transferred";
  voicemailDetected: boolean;
  recordingUrl: string | null;
  turns: VoiceCallTurn[];
  toolCalls: VoiceCallTool[];
  costs: VoiceCallCost[];
  costTotal: number;
  latency: { waitMs: number; sttMs: number; llmTtftMs: number; toolMs: number; ttsTtfbMs: number; networkMs: number; p50Ms: number; p95Ms: number };
  fallbackModelUsed: boolean;
  policyBlocks: string[];
  disclosurePresent: boolean;
  isTest: boolean;
  triggeredBy: string;
  /** §14.1 — flagged for review in the call log. */
  flagged?: boolean;
  /** §12.4 — provider-reported cost used by the reconciliation job (null until reported). */
  providerCost?: number | null;
  /** §20 — A/B attribution: which experiment and variant this call measured. */
  abExperimentId?: string;
  abVariantId?: string;
}

// ─── Voice A/B experiments (§5.2, §12.2, §18.1, §20) ─────────────────────────

/** Settings an experiment may vary — one variable per experiment, never more. */
export type AbVariableKey = "backgroundDenoising" | "endOfTurnWaitMs" | "maxTokens" | "llmModel";

export type AbPrimaryMetric = "turnLatency" | "sttConfidence";

export interface AbVariant {
  id: "a" | "b";
  label: string;
  /** Canonical settings patch — exactly one variable differs between the two variants. */
  patch: Partial<AgentConfig["voiceSetup"]>;
}

export interface AbExperiment {
  id: string;
  pipelineId: string;
  name: string;
  variable: AbVariableKey;
  /** Metric the verdict is judged on (chosen per variable). */
  primaryMetric: AbPrimaryMetric;
  lowerIsBetter: boolean;
  variants: [AbVariant, AbVariant];
  /** Trials are judged only once each variant reaches this many measured calls. */
  sampleTarget: number;
  /** Significance level for the two-sided Mann-Whitney test. */
  alpha: number;
  /** Minimum relative effect worth acting on — smaller winners are reported as ties. */
  minEffectPct: number;
  status: "running" | "complete";
  createdAt: number;
  completedAt: number | null;
  winner: "a" | "b" | null;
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
  /** CFG-7 — structured offers the agent may quote (name · price · currency · validity). */
  allowedOffers: { name: string; price: number; currency: string; validUntil: string }[];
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
  /** §7.1.1 provider + region profile (region selects the flow: India DLT vs global). */
  smsProvider: "none" | "msg91" | "twilio" | "gupshup" | "other";
  smsRegion: "in" | "global";
  /** §7.1.2 sender ID (header) registration status: pending / approved / rejected. */
  senderIdStatus: "pending" | "approved" | "rejected";
  /** §7.1.3 templates with DLT ids; unapproved ones cannot be used in playbook steps. */
  smsTemplates: SmsTemplate[];
  /** §7.1.4 opt-out keywords + auto-reply; a matching inbound message writes suppression. */
  optOut: { keywords: string[]; autoReply: string };
  /** §7.3.1 email sender identity + reply routing into the unified Inbox. */
  emailSender: { name: string; replyTo: string; inboxRouting: boolean };
  /** §7.3.4 warm-up ramp + bounce/complaint thresholds that auto-pause the channel. */
  emailWarmup: { enabled: boolean; dailyCap: number; bouncePct: number; complaintPct: number };
  /** R6 — email auth records present (simulated SPF/DKIM/DMARC check). */
  emailAuth: { spf: boolean; dkim: boolean; dmarc: boolean };
  /** §7.3 — locked voice disclosure template (start with variant, not an edit). */
  disclosureText: string;
  /** §7.2 — voice number, persona, disclosure/recording and calling window. */
  voiceSetup: {
    /** §7.2.1 ownership verification of the calling number. */
    numberStatus: "pending" | "verified" | "rejected";
    callerId: string;
    localPresence: boolean;
    /** §7.2.2 persona — voice, language, pace, call limits, voicemail behaviour. */
    voiceId: string;
    language: string;
    speed: number;
    maxCallSeconds: number;
    silenceSeconds: number;
    voicemail: "hangup" | "message";
    voicemailMessage: string;
    /** §7.2.3 recording off by default; enabling requires notice + retention. */
    recordingEnabled: boolean;
    recordingNotice: string;
    retentionDays: number;
    /** §7.2.5 calling window (separate from the message quiet hours). */
    callingWindow: { enabled: boolean; start: string; end: string };
    /** §7.2.5 DND scrubbing source (India registry / provider / off). */
    dndScrub: "off" | "provider" | "registry";

    // ── voice-AI configuration plan (canonical settings, §5.1) ──────────────
    /** §7 — provider selection + the live remote agent produced by a two-phase publish. */
    provider: VoiceProviderId;
    connectionId: string;
    phoneNumberId: string;
    providerAgentId: string;
    providerLlmId: string;
    payloadHash: string;
    pushedAt: number | null;
    driftDetail: string;
    /** §8.1 — owner-editable system prompt (locked safety blocks are appended by the adapter). */
    systemPrompt: string;
    promptNote: string;
    /** §8.2 — first message: mode, text (disclosure-locked) and delay before the first word. */
    firstMessageMode: "agent_first" | "wait_user" | "model_generated";
    firstMessage: string;
    /** §8.2 — per-language openings; every enabled language needs one with the disclosure. */
    firstMessageByLanguage: Record<string, string>;
    firstMessageDelayMs: number;
    /** §8.3 — language selection, per-language voice map and the test-call gate. */
    autoDetectLanguage: boolean;
    additionalLanguages: string[];
    voiceMap: Record<string, string>;
    testedLanguages: string[];
    /** §11.1 — transcriber (STT). */
    transcriberProvider: string;
    transcriberModel: string;
    boostKeywords: string[];
    confidence: number;
    profanityFilter: boolean;
    formatNumbers: boolean;
    /** §10 — LLM parameters incl. priority processing (multiplier is a config value). */
    llmProvider: string;
    llmModel: string;
    temperature: number;
    maxTokens: number;
    llmTimeoutS: number;
    streaming: boolean;
    priorityProcessing: boolean;
    priorityMultiplier: number;
    fallbackModel: string;
    /** §11.2 — text-to-speech (voice id / language / speed live above with the persona). */
    ttsProvider: string;
    stability: number;
    volume: number;
    backchannel: boolean;
    backchannelFreq: number;
    ambientSound: boolean;
    pronunciation: { from: string; to: string }[];
    /** §12.1 — conversation timing. */
    endOfTurnWaitMs: number;
    interruptionSensitivity: number;
    interruptionBackoffMs: number;
    ringTimeoutS: number;
    reminderPrompts: number;
    /** §12.2 — background denoising. */
    backgroundDenoising: boolean;
    /** §9 — tools exposed to the provider through the tool gateway. */
    toolSet: string[];
    toolTimeoutMs: number;
    speakWhileWaiting: string;
    toolSandbox: boolean;
    /** §13 — knowledge retrieval mode. */
    kbRetrieval: "tool" | "prompt" | "both";
    kbTopK: number;
    kbCitations: boolean;
    /** §12.3 — recording extras (enabled/notice/retention live above). */
    recordingStorage: "provider" | "ours" | "both";
    redactPii: boolean;
    /** §12.4 — calling-minute caps, concurrency and wallet. */
    monthlyMinutesCap: number;
    dailyMinutesCap: number;
    perLeadCallCap: number;
    concurrency: number;
    walletMinutes: number;
    lowBalancePct: number;
    /** §5.2 — latency profile preset ("custom" once fine-tuned). */
    latencyProfile: "fastest" | "balanced" | "quality" | "custom";
    /** §5.1 voicemail & call end. */
    voicemailDetect: boolean;
    endCallMessage: string;
    /** §5.1 / §9.1 — post-call SMS follow-up; the template must be approved and the send goes through the Policy Gate. */
    postCallSmsEnabled: boolean;
    postCallSmsTemplateId: string;
    /** §12.3 — roles allowed to play recordings; every playback is audited. */
    recordingAccess: VoiceAccessRole[];
    /** §5.1 / §14.2 — log detail, retention and the webhook events we subscribe to. */
    logLevel: "errors" | "standard" | "debug";
    logRetentionDays: number;
    webhookEvents: string[];
    /** §14.3 — alert thresholds (p95 turn latency, tool/call error rate). */
    alertLatencyMs: number;
    alertErrorPct: number;
  };
  /** R6 — footer identity required on every commercial email. */
  emailFooter: { businessName: string; address: string; unsubscribe: boolean };
  /** R15 — tool integrations the playbook depends on. */
  tools: { calendar: boolean; payment: boolean };
  /** §10 / CFG-2 — draft vs published version tracking. */
  publishedVersion: number;
  draftDirty: boolean;
  /** §4.5 launch state. */
  launchedAt: number | null;
  /** R13 — first-launch test checklist (simulator · owner test · dry run). */
  tests: { simulator: boolean; ownerSend: boolean; dryRun: boolean; redTeam: boolean; voiceCall: boolean };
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
  /** §13 — optional two-person approval: publishing needs a second qualified approver. */
  twoPersonApproval: boolean;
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
  /** AC14 — published config version this action was authored under. */
  configVersion?: number;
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
  /** AC14 — pin the published config version that produced this run. */
  configVersion?: number;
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
  /** §13 — extracted text; chunked at query time into short, voice-friendly passages. */
  content: string;
  chunkCount: number;
  status: "ready" | "indexing" | "failed";
  updatedAt: number;
}

// ─── Root store ──────────────────────────────────────────────────────────────

// Automation plan §15 — workflow builder entities (self-contained module).
import type {
  NodeExecution as WfNodeExecution,
  RunEvent as WfRunEvent,
  Workflow as WfWorkflow,
  WorkflowRun as WfWorkflowRun,
} from "../automation/types";

export interface CrmDb {
  version: 1;
  /** When the one-time "file my older audits as leads" pass ran (the Sales Pipeline backfill); absent until it has. */
  salesBackfillAt?: number | null;
  pipelines: Pipeline[];
  lanes: Lane[];
  leads: CrmLead[];
  /** Binned leads. Kept out of `leads`, so no board, count or automation sees them until they are restored. */
  trash: CrmLead[];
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
  /** §9.1 — org-wide pause; when set every pipeline reports `agent_paused_org`. */
  orgAgentPause: OrgAgentPause | null;
  /** §14 — health & anomaly alerts. */
  alerts: AgentAlert[];
  /** voice plan §7 — BYO provider connections (org-wide). */
  voiceConnections: VoiceProviderConnection[];
  /** voice plan §14 — call sessions with transcripts, latency and cost. */
  voiceCalls: VoiceCallSession[];
  /** voice plan §20 — A/B experiments over a single voice setting. */
  voiceAbExperiments: AbExperiment[];
  /** automation plan §15 — visual workflows (Target: Pipeline CRM). */
  workflows: WfWorkflow[];
  workflowRuns: WfWorkflowRun[];
  nodeExecutions: WfNodeExecution[];
  workflowRunEvents: WfRunEvent[];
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
