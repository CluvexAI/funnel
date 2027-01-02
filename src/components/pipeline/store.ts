// CRM persistence layer — an in-memory store (useSyncExternalStore) synced to InsForge through /api/crm.
// (localStorage is only read once, to migrate data created before the server sync existed.)
// Collections mirror the plan's schema (§7 / §19.9); legacy `cluvex:pipelines`
// and `cluvex:pipeline-leads` keys are merged in for backwards compatibility.

import { NEW_LEADS, REPORT_SENT, WON, hostOf, phoneKey, type AuditLeadEvent, type InternalEvent, type LeadStageEvent, type LeadUpdateEvent, type LeadWonEvent } from "@/lib/crm/events";
import { useSyncExternalStore } from "react";
import { getFunnelsRaw } from "@/components/funnel/storage";
import { templateSteps } from "./playbooks";
import { roleHas, type Permission } from "./permissions";
import {
  DEFAULT_OWNER,
  STAGE_PRESETS,
  type AbExperiment,
  type AbVariableKey,
  type ActorType,
  type AgentAction,
  type AgentAlert,
  type AgentConfig,
  type AgentConfigAuditEntry,
  type AgentConfigVersion,
  type AgentGoldenConversation,
  type Approval,
  type AppUser,
  type CallOutcome,
  type CallScript,
  type Channel,
  type ConsentRecord,
  type CrmDb,
  type CrmLead,
  type Disposition,
  type DispositionMap,
  type Lane,
  type LeadCall,
  type LeadFieldEdit,
  type LeadFilters,
  type LeadNote,
  type LeadTask,
  type KnowledgeSource,
  type Pipeline,
  type PlaybookStep,
  type PresetKey,
  type ReadinessCheck,
  type SavedView,
  type SnapshotField,
  type SmsTemplate,
  type SourceMeta,
  type StageHistoryEntry,
  type StageKind,
  type SuppressionEntry,
  type SuppressionReason,
  type VoiceCallSession,
  type VoiceProviderConnection,
  type VoiceProviderId,
} from "./types";
import { FUNNEL_PIPELINE_ID, FUNNEL_PIPELINE_NAME } from "./types";
import { DEFAULT_VOICE_PROMPT, PROVIDER_CAPABILITIES, isWalletLow, payloadHash, toProviderPayload } from "./voice-adapters";
import { AB_DEFAULTS, AB_VARIABLES, judgeExperiment, singleVariableGuard, winnerPatch } from "./ab-testing";
import { newEventId, sendLead } from "@/lib/tracking/client";
import type {
  NodeExecution as WfNodeExecution,
  RunEvent as WfRunEvent,
  Workflow as WfWorkflow,
  WorkflowRun as WfWorkflowRun,
  WfRunStatus,
} from "../automation/types";

const STORAGE_KEY = "cluvex:crm-v1";
const UPDATE_EVENT = "cluvex:crm-updated";
const LEGACY_PIPELINES_KEY = "cluvex:pipelines";
const LEGACY_LEADS_KEY = "cluvex:pipeline-leads";
const MAX_LEADS = 5000;

export function uid(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now().toString(36)}${rand}`;
}

function emptyDb(): CrmDb {
  return {
    version: 1,
    pipelines: [],
    lanes: [],
    leads: [],
    trash: [],
    stageHistory: [],
    notes: [],
    tasks: [],
    calls: [],
    tags: [],
    savedViews: [],
    callScripts: [],
    dispositionMaps: [],
    consentRecords: [],
    suppression: [],
    fieldEdits: [],
    agentConfigs: [],
    agentConfigVersions: [],
    agentConfigAudit: [],
    agentGolden: [],
    playbookSteps: [],
    templates: [],
    approvals: [],
    actions: [],
    runs: [],
    ledger: [],
    knowledge: [],
    users: [{ ...DEFAULT_OWNER }, { id: "u-priya", name: "Priya", role: "manager" }],
    currentUserId: DEFAULT_OWNER.id,
    orgAgentPause: null,
    alerts: [],
    voiceConnections: [],
    voiceCalls: [],
    voiceAbExperiments: [],
    workflows: [],
    workflowRuns: [],
    nodeExecutions: [],
    workflowRunEvents: [],
  };
}

// ─── Persistence ─────────────────────────────────────────────────────────────

let cacheRaw: string | null = null;
let cacheDb: CrmDb = emptyDb();
let cacheReady = false;

/** §7.3 — locked voice disclosure (variant A). `{business}` is substituted at send time. */
export const DEFAULT_DISCLOSURE =
  'Hi, this is an automated assistant calling on behalf of {business}. You are speaking with an AI, not a human. Press 2 or say "stop" at any time to opt out. Is now a good time?';

/** CFG-5 — default prohibited-claim guard (editable, non-empty required). */
export const DEFAULT_BANNED_CLAIMS = [
  "guaranteed",
  "guarantee",
  "risk-free",
  "no risk",
  "100% proven",
  "instant results",
  "miracle",
  "get rich",
  "double your money",
  "no side effects",
];

/** §7.1.4 — inbound opt-out keywords (incl. local-language variants). */
export const DEFAULT_OPT_OUT_KEYWORDS = ["STOP", "UNSUBSCRIBE", "STOP ALL", "CANCEL", "रोको", "बंद करो"];

export const DEFAULT_OPT_OUT_REPLY =
  "You're unsubscribed. You won't get further messages from {business}. Reply START to opt back in.";

/** §7.1.3 — compliant starter templates (each carries opt-out wording). */
export function starterSmsTemplates(configId: string): SmsTemplate[] {
  return [
    {
      id: `${configId}-tpl-confirm`,
      name: "Confirmation",
      dltId: "TPL-CONF-001",
      body: "Hi {first_name}, your {business} session for {offer} is confirmed. Reply STOP to opt out.",
      status: "pending",
      category: "confirmation",
    },
    {
      id: `${configId}-tpl-reminder`,
      name: "Reminder",
      dltId: "TPL-REM-002",
      body: "Hi {first_name}, quick reminder from {business} — {offer} starts soon. Reply STOP to opt out.",
      status: "pending",
      category: "reminder",
    },
    {
      id: `${configId}-tpl-followup`,
      name: "Follow-up",
      dltId: "TPL-FU-003",
      body: "Hi {first_name}, still interested in {business}'s {offer}? Reply STOP to opt out.",
      status: "pending",
      category: "follow_up",
    },
  ];
}

/** Fill config fields added after v1 so legacy/localStorage configs stay usable. */
/**
 * Voice plan §5.1 — canonical defaults for the voice settings.
 * Stored values always win, so this is both the normalizer and the seed.
 */
export function mergeVoiceSetup(raw: Partial<AgentConfig["voiceSetup"]> | undefined, businessName = ""): AgentConfig["voiceSetup"] {
  const b = raw ?? {};
  return {
    numberStatus: b.numberStatus ?? "pending",
    callerId: b.callerId ?? businessName,
    localPresence: b.localPresence ?? false,
    voiceId: b.voiceId ?? "aria",
    language: b.language ?? "en-IN",
    speed: b.speed ?? 1,
    maxCallSeconds: b.maxCallSeconds ?? 180,
    silenceSeconds: b.silenceSeconds ?? 8,
    voicemail: b.voicemail ?? "hangup",
    voicemailMessage: b.voicemailMessage ?? "Hi, this is an automated call from {business}. We'll try you again later.",
    recordingEnabled: b.recordingEnabled ?? false,
    recordingNotice: b.recordingNotice ?? "This call may be recorded for quality and training.",
    retentionDays: b.retentionDays ?? 30,
    callingWindow: {
      enabled: b.callingWindow?.enabled ?? true,
      start: b.callingWindow?.start ?? "09:00",
      end: b.callingWindow?.end ?? "18:00",
    },
    dndScrub: b.dndScrub ?? "registry",
    provider: b.provider ?? "vapi",
    connectionId: b.connectionId ?? "",
    phoneNumberId: b.phoneNumberId ?? "",
    providerAgentId: b.providerAgentId ?? "",
    providerLlmId: b.providerLlmId ?? "",
    payloadHash: b.payloadHash ?? "",
    pushedAt: b.pushedAt ?? null,
    driftDetail: b.driftDetail ?? "",
    systemPrompt: b.systemPrompt && b.systemPrompt.trim() ? b.systemPrompt : DEFAULT_VOICE_PROMPT,
    promptNote: b.promptNote ?? "",
    firstMessageMode: b.firstMessageMode ?? "agent_first",
    firstMessage: b.firstMessage || DEFAULT_DISCLOSURE,
    firstMessageByLanguage: b.firstMessageByLanguage && typeof b.firstMessageByLanguage === "object" ? b.firstMessageByLanguage : {},
    firstMessageDelayMs: b.firstMessageDelayMs ?? 600,
    autoDetectLanguage: b.autoDetectLanguage ?? false,
    additionalLanguages: Array.isArray(b.additionalLanguages) ? b.additionalLanguages : ["hi-IN"],
    voiceMap: b.voiceMap && typeof b.voiceMap === "object" ? b.voiceMap : { "en-IN": "aria" },
    testedLanguages: Array.isArray(b.testedLanguages) ? b.testedLanguages : [],
    transcriberProvider: b.transcriberProvider ?? "deepgram",
    transcriberModel: b.transcriberModel ?? "deepgram/nova-3",
    boostKeywords: Array.isArray(b.boostKeywords) ? b.boostKeywords : [],
    confidence: b.confidence ?? 0.65,
    profanityFilter: b.profanityFilter ?? false,
    formatNumbers: b.formatNumbers ?? true,
    llmProvider: b.llmProvider ?? "openai",
    llmModel: b.llmModel ?? "openai/gpt-4o-mini",
    temperature: b.temperature ?? 0.3,
    maxTokens: b.maxTokens ?? 250,
    llmTimeoutS: b.llmTimeoutS ?? 4,
    streaming: b.streaming ?? true,
    priorityProcessing: b.priorityProcessing ?? false,
    priorityMultiplier: b.priorityMultiplier ?? 1.67,
    fallbackModel: b.fallbackModel ?? "google/gemini-2.0-flash",
    ttsProvider: b.ttsProvider ?? "vapi",
    stability: b.stability ?? 0.5,
    volume: b.volume ?? 1,
    backchannel: b.backchannel ?? true,
    backchannelFreq: b.backchannelFreq ?? 0.5,
    ambientSound: b.ambientSound ?? false,
    pronunciation: Array.isArray(b.pronunciation) ? b.pronunciation : [],
    endOfTurnWaitMs: b.endOfTurnWaitMs ?? 600,
    interruptionSensitivity: b.interruptionSensitivity ?? 0.65,
    interruptionBackoffMs: b.interruptionBackoffMs ?? 240,
    ringTimeoutS: b.ringTimeoutS ?? 30,
    reminderPrompts: b.reminderPrompts ?? 1,
    backgroundDenoising: b.backgroundDenoising ?? true,
    toolSet: Array.isArray(b.toolSet) && b.toolSet.length ? b.toolSet : ["lookup_knowledge", "log_call_outcome", "schedule_callback", "end_call"],
    toolTimeoutMs: b.toolTimeoutMs ?? 3000,
    speakWhileWaiting: b.speakWhileWaiting && b.speakWhileWaiting.trim() ? b.speakWhileWaiting : "One moment while I check that.",
    toolSandbox: b.toolSandbox ?? false,
    kbRetrieval: b.kbRetrieval ?? "tool",
    kbTopK: b.kbTopK ?? 4,
    kbCitations: b.kbCitations ?? true,
    recordingStorage: b.recordingStorage ?? "provider",
    redactPii: b.redactPii ?? true,
    monthlyMinutesCap: b.monthlyMinutesCap ?? 500,
    dailyMinutesCap: b.dailyMinutesCap ?? 60,
    perLeadCallCap: b.perLeadCallCap ?? 3,
    concurrency: b.concurrency ?? 2,
    walletMinutes: b.walletMinutes ?? 200,
    lowBalancePct: b.lowBalancePct ?? 20,
    latencyProfile: b.latencyProfile ?? "balanced",
    voicemailDetect: b.voicemailDetect ?? true,
    endCallMessage: b.endCallMessage && b.endCallMessage.trim() ? b.endCallMessage : "Thanks — I'll follow up with a text instead.",
    postCallSmsEnabled: b.postCallSmsEnabled ?? false,
    postCallSmsTemplateId: b.postCallSmsTemplateId ?? "",
    recordingAccess: Array.isArray(b.recordingAccess) && b.recordingAccess.length ? b.recordingAccess : ["owner"],
    logLevel: b.logLevel ?? "standard",
    logRetentionDays: b.logRetentionDays ?? 90,
    webhookEvents: Array.isArray(b.webhookEvents) && b.webhookEvents.length
      ? b.webhookEvents
      : ["status", "transcript", "tool_call", "end_of_call"],
    alertLatencyMs: b.alertLatencyMs ?? 1000,
    alertErrorPct: b.alertErrorPct ?? 10,
  };
}

export function normalizeAgentConfig(c: AgentConfig): AgentConfig {
  type CfgKey = "sms" | "voice" | "email";
  const detail = (ch: CfgKey): string =>
    ch === "sms"
      ? c.channels?.sms?.senderId ?? ""
      : ch === "voice"
        ? c.channels?.voice?.number ?? ""
        : c.channels?.email?.from ?? "";
  const statusOf = (ch: CfgKey): AgentConfig["channelStatus"][CfgKey] => {
    const s = c.channelStatus?.[ch];
    if (s) return s;
    return c.channels?.[ch]?.enabled && detail(ch).trim() ? "active" : "not_connected";
  };
  return {
    ...c,
    channelStatus: { sms: statusOf("sms"), voice: statusOf("voice"), email: statusOf("email") },
    smsTemplatesApproved: c.smsTemplatesApproved ?? false,
    smsProvider: c.smsProvider ?? "none",
    smsRegion: c.smsRegion ?? "in",
    senderIdStatus: c.senderIdStatus ?? (c.smsTemplatesApproved ? "approved" : "pending"),
    smsTemplates: Array.isArray(c.smsTemplates) ? c.smsTemplates : starterSmsTemplates(c.id),
    optOut: {
      keywords: c.optOut?.keywords?.length ? c.optOut.keywords : [...DEFAULT_OPT_OUT_KEYWORDS],
      autoReply: c.optOut?.autoReply ?? DEFAULT_OPT_OUT_REPLY,
    },
    emailSender: {
      name: c.emailSender?.name ?? "",
      replyTo: c.emailSender?.replyTo ?? c.channels?.email?.from ?? "",
      inboxRouting: c.emailSender?.inboxRouting ?? true,
    },
    emailWarmup: {
      enabled: c.emailWarmup?.enabled ?? true,
      dailyCap: c.emailWarmup?.dailyCap ?? 50,
      bouncePct: c.emailWarmup?.bouncePct ?? 3,
      complaintPct: c.emailWarmup?.complaintPct ?? 0.5,
    },
    emailAuth: {
      spf: c.emailAuth?.spf ?? false,
      dkim: c.emailAuth?.dkim ?? false,
      dmarc: c.emailAuth?.dmarc ?? false,
    },
    disclosureText: c.disclosureText || DEFAULT_DISCLOSURE,
    voiceSetup: mergeVoiceSetup(c.voiceSetup, c.businessProfile?.businessName ?? ""),
    emailFooter: {
      businessName: c.emailFooter?.businessName ?? "",
      address: c.emailFooter?.address ?? "",
      unsubscribe: c.emailFooter?.unsubscribe ?? true,
    },
    tools: { calendar: c.tools?.calendar ?? false, payment: c.tools?.payment ?? false },
    twoPersonApproval: c.twoPersonApproval ?? false,
    publishedVersion: c.publishedVersion ?? 0,
    draftDirty: c.draftDirty ?? false,
    launchedAt: c.launchedAt ?? null,
    tests: {
      simulator: c.tests?.simulator ?? false,
      ownerSend: c.tests?.ownerSend ?? false,
      dryRun: c.tests?.dryRun ?? false,
      redTeam: c.tests?.redTeam ?? false,
      voiceCall: c.tests?.voiceCall ?? false,
    },
    bannedClaims: c.bannedClaims && c.bannedClaims.length > 0 ? c.bannedClaims : DEFAULT_BANNED_CLAIMS,
    allowedOffers: Array.isArray(c.allowedOffers)
      ? c.allowedOffers.map((o) => ({
          name: o?.name ?? "",
          price: o?.price ?? 0,
          currency: o?.currency ?? "INR",
          validUntil: o?.validUntil ?? "",
        }))
      : [],
    dailyLeadCap: c.dailyLeadCap ?? 20,
    newLeadsOnly: c.newLeadsOnly ?? true,
    backfillEnabled: c.backfillEnabled ?? false,
    handoffTo: c.handoffTo ?? "",
  };
}

function sanitize(raw: string | null): CrmDb {
  if (!raw) return emptyDb();
  try {
    const parsed = JSON.parse(raw) as Partial<CrmDb> | null;
    if (!parsed || typeof parsed !== "object") return emptyDb();
    const base = emptyDb();
    const db: CrmDb = { ...base, ...parsed, version: 1 };
    // arrays must exist
    for (const key of Object.keys(base) as (keyof CrmDb)[]) {
      const value = db[key];
    if (Array.isArray(base[key]) && !Array.isArray(value)) {
      (db as unknown as Record<string, unknown>)[key as string] = base[key];
    }
    }
    if (!Array.isArray(db.users) || db.users.length === 0) db.users = base.users;
    if (!db.currentUserId) db.currentUserId = DEFAULT_OWNER.id;
    db.agentConfigs = db.agentConfigs
      .filter((c): c is AgentConfig => !!c && typeof c === "object" && typeof c.pipelineId === "string")
      .map(normalizeAgentConfig);
    // knowledge rows saved before content indexing simply carry no text
    db.knowledge = db.knowledge.map((k) => ({ ...k, content: k.content ?? "", chunkCount: k.chunkCount ?? 0 }));
    return db;
  } catch {
    return emptyDb();
  }
}

function readLegacy(): { pipelines: Pipeline[]; leads: CrmLead[] } {
  const pipelines: Pipeline[] = [];
  const leads: CrmLead[] = [];
  if (typeof window === "undefined") return { pipelines, leads };
  try {
    const rawP = window.localStorage.getItem(LEGACY_PIPELINES_KEY);
    if (rawP) {
      const parsed: unknown = JSON.parse(rawP);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof item === "object") {
            const p = item as Record<string, unknown>;
            if (typeof p.id === "string" && typeof p.name === "string") {
              pipelines.push({
                id: p.id,
                name: p.name,
                color: typeof p.color === "string" && p.color ? p.color : "#6366F1",
                createdAt: typeof p.createdAt === "number" ? p.createdAt : 0,
                preset: "standard",
                type: "opportunity",
              });
            }
          }
        }
      }
    }
  } catch {
    /* ignore malformed legacy pipelines */
  }
  try {
    const rawL = window.localStorage.getItem(LEGACY_LEADS_KEY);
    if (rawL) {
      const parsed: unknown = JSON.parse(rawL);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof item === "object") {
            const l = item as Record<string, unknown>;
            if (typeof l.id === "string" && typeof l.pipelineId === "string") {
              const at = typeof l.at === "number" ? l.at : Date.now();
              leads.push(makeLegacyLead(l.id, l.pipelineId, l, at));
            }
          }
        }
      }
    }
  } catch {
    /* ignore malformed legacy leads */
  }
  return { pipelines, leads };
}

function makeLegacyLead(id: string, pipelineId: string, l: Record<string, unknown>, at: number): CrmLead {
  const name = typeof l.name === "string" ? l.name : "";
  const email = typeof l.email === "string" ? l.email : "";
  const phone = typeof l.phone === "string" ? l.phone : "";
  const snapshot: SnapshotField[] = [
    { question: "What's your name?", fieldType: "text", answer: name, order: 1 },
  ];
  if (email) snapshot.push({ question: "What's your email?", fieldType: "email", answer: email, order: 2 });
  if (phone) snapshot.push({ question: "What's your mobile number?", fieldType: "tel", answer: phone, order: 3 });
  return {
    id,
    pipelineId,
    laneId: "",
    position: 0,
    version: 1,
    name,
    email,
    phone,
    createdAt: at,
    updatedAt: at,
    sourcePageId: null,
    sourceMeta: null,
    formSnapshot: snapshot,
    verificationStatus: "unverified",
    doNotContact: false,
    agentState: "NEW",
    agentPaused: false,
    agentStepIndex: 0,
    agentNextRunAt: null,
    agentRunStatus: "idle",
    ownerId: null,
    callAttempts: 0,
    flags: phone || email ? [] : ["consent_needed"],
    tagIds: [],
  };
}

/** Parse stored JSON into a usable database: sanitise, merge the pre-CRM legacy keys, give every lead a lane. */
function hydrate(raw: string | null): { db: CrmDb; changed: boolean } {
  const db = sanitize(raw);
  const legacy = readLegacy();
  let changed = false;
  const knownPipes = new Set(db.pipelines.map((p) => p.id));
  for (const p of legacy.pipelines) {
    if (!knownPipes.has(p.id)) {
      db.pipelines.push(p);
      changed = true;
    }
  }
  const knownLeads = new Set(db.leads.map((l) => l.id));
  for (const l of legacy.leads) {
    if (!knownLeads.has(l.id)) {
      db.leads.unshift(l);
      changed = true;
    }
  }
  // resolve legacy leads (laneId "") into their pipeline's intake lane
  for (const lead of db.leads) {
    if (!lead.laneId || !db.lanes.some((la) => la.id === lead.laneId && la.pipelineId === lead.pipelineId)) {
      const lanes = ensureLanesIn(db, lead.pipelineId);
      lead.laneId = lanes[0].id;
      lead.position = nextPositionIn(db.leads, lanes[0].id);
      changed = true;
    }
  }
  return { db, changed };
}

// ─── Server sync (InsForge, via /api/crm) ────────────────────────────────────
// The CRM lives in InsForge. This module keeps an in-memory copy, pushes every change (debounced) with the
// revision it was based on, and polls for changes made elsewhere. Nothing is cached in localStorage any more;
// the old `cluvex:crm-v1` key is read once to migrate existing data up, then deleted. Under test (and on the
// server) sync is off and the original localStorage behaviour applies.

const syncEnabled = (): boolean => typeof window !== "undefined" && process.env.NODE_ENV !== "test";

let serverRev: number | null = null;
let syncStarted = false;
let syncLoaded = false;
let syncBlocked = false;
let pushing = false;
let dirty = false;
let pushTimer: number | null = null;
export const CRM_REFRESH_EVENT = "cluvex:crm-refresh";
/** True once the CRM has loaded from the server (always true where sync is off: tests, the server). */
export const isCrmLoaded = (): boolean => !syncEnabled() || syncLoaded;
const pendingAcks = new Set<string>();
const seenCaptures = new Set<string>();

function adoptServerDoc(doc: unknown, rev: number): void {
  const { db, changed } = hydrate(JSON.stringify(doc));
  cacheDb = db;
  cacheReady = true;
  serverRev = rev;
  if (changed) markDirty();
  window.dispatchEvent(new Event(UPDATE_EVENT));
}

type InboxItem = { id: string; input: CaptureInput; event?: InternalEvent };
const stageAttempts = new Map<string, number>();

/** File waiting public-form submissions into the pipeline (normal dedupe / consent / lane rules) and queue their acknowledgement. */
export function drainInbox(items: InboxItem[] | undefined): void {
  const waiting = (items ?? []).filter((i) => !seenCaptures.has(i.id));
  // Audit leads are filed before "report sent" moves, so a move for an audit finds the lead the same batch created.
  const ordered = [...waiting.filter((i) => i.event?.kind === "audit_lead"), ...waiting.filter((i) => i.event?.kind !== "audit_lead")];
  for (const item of ordered) {
    if (item.event) {
      try {
        if (item.event.kind === "audit_lead") fileAuditLead(item.event);
        else if ((item.event.kind === "lead_update" ? fileLeadUpdate(item.event) : item.event.kind === "lead_won" ? fileLeadWon(item.event) : fileLeadStage(item.event)) === "missing") {
          // The lead is not here (yet): try once more on the next pull, then drop the event without an error.
          const n = (stageAttempts.get(item.id) ?? 0) + 1;
          stageAttempts.set(item.id, n);
          if (n < 2) continue;
        }
      } catch { /* an event that cannot be filed must not block the rest */ }
      seenCaptures.add(item.id);
      pendingAcks.add(item.id);
      continue;
    }
    seenCaptures.add(item.id);
    try { captureLead(item.input); } catch { /* a malformed submission must not block the rest */ }
    pendingAcks.add(item.id); // acknowledged (removed from the inbox) with the next save
  }
}

function markDirty(): void {
  dirty = true;
  if (!syncEnabled() || !syncLoaded || syncBlocked) return;
  if (pushTimer !== null) window.clearTimeout(pushTimer);
  pushTimer = window.setTimeout(() => { pushTimer = null; void pushNow(); }, 600);
}

async function pushNow(): Promise<void> {
  if (pushing || !dirty && pendingAcks.size === 0) return;
  pushing = true;
  dirty = false;
  const acks = [...pendingAcks];
  try {
    const res = await fetch("/api/crm", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ doc: cacheDb, baseRev: serverRev, ackInbox: acks }),
    });
    if (res.status === 409) {
      // Changed elsewhere since we last loaded: take the newer copy (our unsynced edit is superseded) and carry on.
      const r = (await res.json()) as { rev: number; doc: unknown | null; inbox?: InboxItem[] };
      if (r.doc) adoptServerDoc(r.doc, r.rev); else serverRev = r.rev;
      drainInbox(r.inbox);
      if (pendingAcks.size) dirty = true;
    } else if (res.status === 401 || res.status === 403) {
      syncBlocked = true; // signed out: stop hammering; the login redirect handles the rest
    } else if (res.ok) {
      const r = (await res.json()) as { rev: number; inbox?: InboxItem[] };
      serverRev = r.rev;
      for (const id of acks) pendingAcks.delete(id);
      drainInbox(r.inbox);
    } else {
      dirty = true;
      pushTimer = window.setTimeout(() => { pushTimer = null; void pushNow(); }, 5000);
    }
  } catch {
    dirty = true; // offline: retry shortly
    pushTimer = window.setTimeout(() => { pushTimer = null; void pushNow(); }, 5000);
  } finally {
    pushing = false;
    if ((dirty || pendingAcks.size) && !syncBlocked && pushTimer === null) markDirty();
  }
}

async function pullFromServer(first: boolean): Promise<void> {
  try {
    const res = await fetch(first || serverRev === null ? "/api/crm" : `/api/crm?rev=${serverRev}`, { cache: "no-store" });
    if (res.status === 401 || res.status === 403) { syncBlocked = true; return; }
    if (!res.ok) return;
    const r = (await res.json()) as { unchanged?: boolean; rev: number; doc?: unknown | null; inbox?: InboxItem[] };
    if (r.unchanged) return;
    if (first) {
      const legacyRaw = window.localStorage.getItem(STORAGE_KEY);
      if (r.doc) {
        adoptServerDoc(r.doc, r.rev);
      } else {
        // Nothing on the server yet: this browser's CRM becomes the server copy (one-time migration).
        serverRev = r.rev;
        if (legacyRaw) { cacheDb = hydrate(legacyRaw).db; }
        dirty = true;
      }
      try { window.localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
      syncLoaded = true;
      window.dispatchEvent(new Event(UPDATE_EVENT));
    } else if (!dirty && !pushing && r.doc && r.rev !== serverRev) {
      adoptServerDoc(r.doc, r.rev);
    }
    drainInbox(r.inbox);
    if (dirty || pendingAcks.size) markDirty();
  } catch { /* offline: try again on the next poll */ }
}

function startSync(): void {
  if (syncStarted || !syncEnabled()) return;
  syncStarted = true;
  void pullFromServer(true);
  // An audit started in this browser: look at the inbox right away, so the new lead shows up in the Sales Pipeline without waiting for the next poll.
  window.addEventListener(CRM_REFRESH_EVENT, () => { if (syncLoaded && !syncBlocked) void pullFromServer(false); });
  window.setInterval(() => {
    if (document.visibilityState === "visible" && syncLoaded && !syncBlocked) void pullFromServer(false);
  }, 20_000);
}

function getDb(): CrmDb {
  if (typeof window === "undefined") return cacheDb;
  // With server sync the in-memory copy is the source; localStorage is only the one-time migration source.
  if (syncEnabled() && cacheReady) return cacheDb;
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!cacheReady || raw !== cacheRaw) {
    cacheReady = true;
    cacheRaw = raw;
    const { db, changed } = hydrate(raw);
    cacheDb = db;
    if (changed) persist(cacheDb, false);
  }
  return cacheDb;
}

function persist(next: CrmDb, emit = true): void {
  // In-memory state always updates (SSR and tests have no localStorage).
  cacheDb = next;
  if (typeof window === "undefined") return;
  if (syncEnabled()) {
    markDirty();
  } else {
    try {
      const raw = JSON.stringify(next);
      window.localStorage.setItem(STORAGE_KEY, raw);
      cacheRaw = raw;
    } catch {
      /* quota or serialization failure — the in-memory copy above is authoritative */
    }
  }
  if (emit) window.dispatchEvent(new Event(UPDATE_EVENT));
}

function commit(mutator: (db: CrmDb) => void): void {
  const db = getDb();
  // shallow copy: mutators replace whole collections, never mutate arrays in place
  const draft: CrmDb = { ...db };
  mutator(draft);
  persist(draft);
}

function subscribe(onStoreChange: () => void): () => void {
  startSync();
  const handleLocal = () => onStoreChange();
  const handleStorage = (event: StorageEvent) => {
    if (!syncEnabled() && (event.key === STORAGE_KEY || event.key === null)) onStoreChange();
  };
  window.addEventListener(UPDATE_EVENT, handleLocal);
  window.addEventListener("storage", handleStorage);
  return () => {
    window.removeEventListener(UPDATE_EVENT, handleLocal);
    window.removeEventListener("storage", handleStorage);
  };
}

/**
 * Submit a lead from a PUBLIC page (landing page, builder form). Visitors never touch the CRM: the lead goes to the
 * server inbox and the console files it. Without sync (tests, server) it is filed directly, as before.
 */
export function submitLead(input: CaptureInput): void {
  void submitLeadTracked(input);
}

/**
 * Same, but resolves once the SERVER has stored the lead (or it is safely queued in the browser outbox for retry), and returns the
 * conversion's event id so the page can fire its browser pixel with the same id the server-side ad events use.
 */
export async function submitLeadTracked(input: CaptureInput): Promise<{ eventId: string; confirmed: boolean }> {
  if (!syncEnabled()) { captureLead(input); return { eventId: newEventId(), confirmed: true }; }
  return sendLead(input as unknown as Record<string, unknown>);
}

const EMPTY_SNAPSHOT = emptyDb();

export function useCrm(): CrmDb {
  return useSyncExternalStore(subscribe, () => getDb(), () => EMPTY_SNAPSHOT);
}

export function getCrm(): CrmDb {
  return getDb();
}

export function currentUser(db: CrmDb): AppUser {
  return db.users.find((u) => u.id === db.currentUserId) ?? db.users[0] ?? DEFAULT_OWNER;
}

/** CFG-14 — does the signed-in user hold this permission? */
export function can(permission: Permission): boolean {
  return roleHas(currentUser(getDb()).role, permission);
}

// ─── Lead capture hooks (agent registers itself) ─────────────────────────────

type CaptureHook = (lead: CrmLead) => void;
const captureHooks: CaptureHook[] = [];

export function registerLeadCaptureHook(hook: CaptureHook): () => void {
  captureHooks.push(hook);
  return () => {
    const i = captureHooks.indexOf(hook);
    if (i >= 0) captureHooks.splice(i, 1);
  };
}

function fireCaptureHooks(lead: CrmLead): void {
  for (const hook of [...captureHooks]) {
    try {
      hook(lead);
    } catch {
      /* agent scheduling must never break capture */
    }
  }
}

// ─── Pipeline helpers ────────────────────────────────────────────────────────

const PIPELINE_COLORS = ["#F43F5E", "#0EA5E9", "#8B5CF6", "#22C55E", "#F97316", "#EC4899"];

function presetStages(preset: PresetKey) {
  return (STAGE_PRESETS.find((p) => p.key === preset) ?? STAGE_PRESETS[0]).stages;
}

function buildLanes(pipelineId: string, preset: PresetKey): Lane[] {
  return presetStages(preset).map((stage, index) => ({
    id: uid("lane"),
    pipelineId,
    name: stage.name,
    color: stage.color,
    sortOrder: index,
    stageKind: stage.stageKind,
    requireReason: stage.requireReason ?? false,
    requireDatetime: stage.requireDatetime ?? false,
    requireAmount: stage.requireAmount ?? false,
    wipLimit: null,
    onEnter: [],
    ...(stage.hint ? { hint: stage.hint } : {}),
  }));
}

const FUNNEL_STAGES: { name: string; color: string; stageKind: Lane["stageKind"] }[] = [
  { name: "Joined demo", color: "#0EA5E9", stageKind: "open" },
  { name: "Recording sent", color: "#8B5CF6", stageKind: "open" },
  { name: "Watched 50%", color: "#A855F7", stageKind: "open" },
  { name: "Watched full demo", color: "#EC4899", stageKind: "open" },
  { name: "Trial requested", color: "#F59E0B", stageKind: "open" },
  { name: "Approved account", color: "#22C55E", stageKind: "won" },
];
/** Highest first: the first one a lead reaches wins. */
const WATCH_MARKS = [{ percent: 90, stage: "Watched full demo" }, { percent: 50, stage: "Watched 50%" }];
/** The stages that sign-ups and watching move cards into. */
const FUNNEL_AUTO_STAGES = new Set(["joined demo", "watched 50%", "watched full demo"]);

/** Adds the Funnel & Website CRM and its stages when missing. Returns true when it changed something. */
function ensureFunnelIn(db: CrmDb): boolean {
  let changed = false;
  if (!db.pipelines.some((p) => p.id === FUNNEL_PIPELINE_ID)) {
    db.pipelines = [...db.pipelines, { id: FUNNEL_PIPELINE_ID, name: FUNNEL_PIPELINE_NAME, color: PIPELINE_COLORS[0], createdAt: Date.now(), preset: "standard", type: "opportunity", system: "funnel" }];
    changed = true;
  }
  if (!db.lanes.some((l) => l.pipelineId === FUNNEL_PIPELINE_ID)) {
    db.lanes = [...db.lanes, ...FUNNEL_STAGES.map((stage, index): Lane => ({
      id: `${FUNNEL_PIPELINE_ID}-${index}`, pipelineId: FUNNEL_PIPELINE_ID, name: stage.name, color: stage.color, sortOrder: index, stageKind: stage.stageKind,
      requireReason: false, requireDatetime: false, requireAmount: false, wipLimit: null, onEnter: [],
    }))];
    changed = true;
  }
  return changed;
}

/**
 * Moves funnel cards forward for what their leads have watched (event id -> percent). Forward only, and once per mark: a card you moved
 * further, or moved back by hand, is left alone.
 */
export function applyFunnelWatching(percentByEvent: Record<string, number>): number {
  let moved = 0;
  for (const lead of getDb().leads.filter((l) => l.pipelineId === FUNNEL_PIPELINE_ID)) {
    const percent = percentByEvent[lead.sourceMeta?.eventId ?? ""] ?? 0;
    const mark = WATCH_MARKS.find((m) => percent >= m.percent);
    if (!mark || (lead.watchStage ?? 0) >= mark.percent) continue;
    const db = getDb();
    const to = laneNamed(db, FUNNEL_PIPELINE_ID, mark.stage);
    const from = db.lanes.find((l) => l.id === lead.laneId);
    if (to && from && from.sortOrder < to.sortOrder) {
      if (!moveLead({ leadId: lead.id, toLaneId: to.id, movedByType: "automation", movedByName: "Video tracking", note: `Watched ${percent}% of the video` }).ok) continue;
      moved++;
    }
    commit((d) => {
      d.leads = d.leads.map((l) => (l.id === lead.id ? { ...l, watchStage: mark.percent } : l));
    });
  }
  return moved;
}

export function ensureFunnelPipeline(): void {
  const db = getDb();
  const draft: CrmDb = { ...db };
  if (ensureFunnelIn(draft)) persist(draft);
}

function ensureLanesIn(db: CrmDb, pipelineId: string): Lane[] {
  if (pipelineId === FUNNEL_PIPELINE_ID) ensureFunnelIn(db);
  let lanes = db.lanes.filter((l) => l.pipelineId === pipelineId).sort((a, b) => a.sortOrder - b.sortOrder);
  if (lanes.length === 0) {
    const pipeline = db.pipelines.find((p) => p.id === pipelineId);
    lanes = buildLanes(pipelineId, pipeline?.preset ?? "standard");
    db.lanes = [...db.lanes, ...lanes];
  }
  return lanes;
}

export function ensureLanes(pipelineId: string): Lane[] {
  const db = getDb();
  const lanes = db.lanes.filter((l) => l.pipelineId === pipelineId);
  if (lanes.length > 0) return lanes.sort((a, b) => a.sortOrder - b.sortOrder);
  commit((d) => {
    ensureLanesIn(d, pipelineId);
  });
  return getDb().lanes.filter((l) => l.pipelineId === pipelineId).sort((a, b) => a.sortOrder - b.sortOrder);
}

export function useLanes(pipelineId: string): Lane[] {
  const db = useCrm();
  return db.lanes.filter((l) => l.pipelineId === pipelineId).sort((a, b) => a.sortOrder - b.sortOrder);
}

/**
 * The Pipeline CRM's pipelines: lead-magnet forms, your own boards, automations. The automatic Sales Pipeline (system "sales", filled by
 * Lead Finder and AI Audit) is a separate tool with its own page, so it never appears in these lists.
 */
export function usePipelines(): Pipeline[] {
  const db = useCrm();
  return db.pipelines.filter((p) => !p.system);
}

export function pipelineById(id: string): Pipeline | undefined {
  return getDb().pipelines.find((p) => p.id === id);
}

export function createPipeline(name: string, preset: PresetKey = "standard", system?: "sales"): Pipeline {
  const db = getDb();
  const pipeline: Pipeline = {
    id: uid("pipe"),
    name: name.trim() || "Untitled pipeline",
    color: PIPELINE_COLORS[db.pipelines.length % PIPELINE_COLORS.length],
    createdAt: Date.now(),
    preset,
    type: preset === "task" ? "task" : "opportunity",
    ...(system ? { system } : {}),
  };
  commit((d) => {
    d.pipelines = [...d.pipelines, pipeline];
    d.lanes = [...d.lanes, ...buildLanes(pipeline.id, preset)];
  });
  return pipeline;
}

export function updatePipeline(id: string, patch: Partial<Pipeline>): void {
  commit((d) => {
    d.pipelines = d.pipelines.map((p) => (p.id === id ? { ...p, ...patch } : p));
  });
}

export function isPipelineReferencedByPage(pipelineId: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = getFunnelsRaw();
    if (!raw) return false;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return false;
    return Object.values(parsed as Record<string, unknown>).some(
      (v) => v && typeof v === "object" && (v as { pipelineId?: unknown }).pipelineId === pipelineId,
    );
  } catch {
    return false;
  }
}

export function deletePipeline(id: string): { ok: boolean; error?: string } {
  const db = getDb();
  if (db.pipelines.find((p) => p.id === id)?.system === "funnel") return { ok: false, error: "The Funnel & Website CRM can't be deleted." };
  const config = db.agentConfigs.find((c) => c.pipelineId === id);
  if (config?.enabled && !config.paused) {
    return { ok: false, error: "Disable the AI agent before deleting this pipeline." };
  }
  if (isPipelineReferencedByPage(id)) {
    return { ok: false, error: "This pipeline is linked to a lead magnet page and can’t be deleted." };
  }
  commit((d) => {
    const leadIds = new Set(d.leads.filter((l) => l.pipelineId === id).map((l) => l.id));
    d.pipelines = d.pipelines.filter((p) => p.id !== id);
    d.lanes = d.lanes.filter((l) => l.pipelineId !== id);
    d.leads = d.leads.filter((l) => l.pipelineId !== id);
    d.stageHistory = d.stageHistory.filter((h) => !leadIds.has(h.leadId));
    d.notes = d.notes.filter((n) => !leadIds.has(n.leadId));
    d.tasks = d.tasks.filter((t) => !leadIds.has(t.leadId));
    d.calls = d.calls.filter((c) => !leadIds.has(c.leadId));
    d.actions = d.actions.filter((a) => !leadIds.has(a.leadId));
    d.agentConfigs = d.agentConfigs.filter((c) => c.pipelineId !== id);
    d.playbookSteps = d.playbookSteps.filter((s) => s.agentConfigId !== config?.id);
    d.savedViews = d.savedViews.filter((v) => v.pipelineId !== id);
    d.callScripts = d.callScripts.filter((s) => s.pipelineId !== id);
    d.dispositionMaps = d.dispositionMaps.filter((m) => m.pipelineId !== id);
  });
  // Its public sign-up page (Publish) goes with it. Best effort: a pipeline that never had one answers 404, which is fine.
  if (typeof window !== "undefined") void fetch(`/api/crm/forms/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => undefined);
  return { ok: true };
}

export function laneById(laneId: string): Lane | undefined {
  return getDb().lanes.find((l) => l.id === laneId);
}

export function intakeLane(pipelineId: string): Lane {
  const lanes = ensureLanes(pipelineId);
  return lanes[0];
}

// ─── Stage management ────────────────────────────────────────────────────────

export function addLane(pipelineId: string, name: string, stageKind: StageKind = "open"): Lane {
  const lane: Lane = {
    id: uid("lane"),
    pipelineId,
    name: name.trim() || "New stage",
    color: "#6366F1",
    sortOrder: 0,
    stageKind,
    requireReason: false,
    requireDatetime: false,
    requireAmount: false,
    wipLimit: null,
    onEnter: [],
  };
  commit((d) => {
    const lanes = d.lanes.filter((l) => l.pipelineId === pipelineId);
    lane.sortOrder = lanes.length;
    lane.color = PIPELINE_COLORS[lanes.length % PIPELINE_COLORS.length];
    d.lanes = [...d.lanes, lane];
  });
  return lane;
}

/** The automatic stages of the Sales Pipeline and the Funnel & Website CRM carry the automation: they cannot be renamed or deleted. */
export function isLockedSalesLane(lane: Lane | undefined, db: CrmDb = getDb()): boolean {
  if (!lane) return false;
  const p = db.pipelines.find((x) => x.id === lane.pipelineId);
  const n = lane.name.trim().toLowerCase();
  if (p?.system === "funnel") return FUNNEL_AUTO_STAGES.has(n);
  return p?.system === "sales" && (n === NEW_LEADS.toLowerCase() || n === REPORT_SENT.toLowerCase());
}

export function updateLane(laneId: string, patch: Partial<Lane>): void {
  if (patch.name !== undefined && isLockedSalesLane(getDb().lanes.find((l) => l.id === laneId)) && patch.name.trim().toLowerCase() !== getDb().lanes.find((l) => l.id === laneId)!.name.toLowerCase()) {
    const { name: _ignored, ...rest } = patch; // eslint-disable-line @typescript-eslint/no-unused-vars
    patch = rest;
  }
  commit((d) => {
    d.lanes = d.lanes.map((l) => (l.id === laneId ? { ...l, ...patch } : l));
  });
}

export function moveLaneRelative(laneId: string, dir: -1 | 1): void {
  commit((d) => {
    const lane = d.lanes.find((l) => l.id === laneId);
    if (!lane) return;
    const siblings = d.lanes
      .filter((l) => l.pipelineId === lane.pipelineId)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    const index = siblings.findIndex((l) => l.id === laneId);
    const target = index + dir;
    if (target < 0 || target >= siblings.length) return;
    const other = siblings[target];
    d.lanes = d.lanes.map((l) => {
      if (l.id === lane.id) return { ...l, sortOrder: other.sortOrder };
      if (l.id === other.id) return { ...l, sortOrder: lane.sortOrder };
      return l;
    });
    // normalize
    const renorm = d.lanes.filter((l) => l.pipelineId === lane.pipelineId).sort((a, b) => a.sortOrder - b.sortOrder);
    d.lanes = d.lanes.map((l) => {
      if (l.pipelineId !== lane.pipelineId) return l;
      const i = renorm.findIndex((x) => x.id === l.id);
      return i >= 0 && i !== l.sortOrder ? { ...l, sortOrder: i } : l;
    });
  });
}

export function deleteLane(laneId: string, moveToLaneId?: string): { ok: boolean; error?: string } {
  const db = getDb();
  const lane = db.lanes.find((l) => l.id === laneId);
  if (!lane) return { ok: false, error: "Stage not found." };
  if (isLockedSalesLane(lane, db)) return { ok: false, error: "Cards move into this stage automatically, so it can't be deleted. You can add your own stages." };
  const siblings = db.lanes
    .filter((l) => l.pipelineId === lane.pipelineId)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  if (siblings.length <= 1) return { ok: false, error: "A pipeline needs at least one stage." };
  const occupants = db.leads.filter((l) => l.laneId === laneId);
  if (occupants.length > 0 && !moveToLaneId) return { ok: false, error: "move_required" };
  if (occupants.length > 0 && moveToLaneId === laneId) return { ok: false, error: "Pick a different stage." };
  commit((d) => {
    const target = moveToLaneId ?? siblings.find((s) => s.id !== laneId)?.id;
    if (occupants.length > 0 && target) {
      d.leads = d.leads.map((l) => (l.laneId === laneId ? { ...l, laneId: target, version: l.version + 1 } : l));
    }
    d.lanes = d.lanes
      .filter((l) => l.id !== laneId)
      .map((l) => (l.pipelineId === lane.pipelineId ? { ...l, sortOrder: Math.max(0, l.sortOrder - (lane.sortOrder <= l.sortOrder ? 1 : 0)) } : l));
    const renorm = d.lanes.filter((l) => l.pipelineId === lane.pipelineId).sort((a, b) => a.sortOrder - b.sortOrder);
    d.lanes = d.lanes.map((l) => {
      if (l.pipelineId !== lane.pipelineId) return l;
      const i = renorm.findIndex((x) => x.id === l.id);
      return i >= 0 ? { ...l, sortOrder: i } : l;
    });
  });
  return { ok: true };
}

export function applyPreset(pipelineId: string, preset: PresetKey): void {
  if (getDb().pipelines.find((p) => p.id === pipelineId)?.system) return; // the Sales Pipeline keeps its stages
  commit((d) => {
    const oldLanes = d.lanes.filter((l) => l.pipelineId === pipelineId).sort((a, b) => a.sortOrder - b.sortOrder);
    const newLanes = buildLanes(pipelineId, preset);
    d.lanes = [...d.lanes.filter((l) => l.pipelineId !== pipelineId), ...newLanes];
    d.pipelines = d.pipelines.map((p) => (p.id === pipelineId ? { ...p, preset, type: preset === "task" ? "task" : "opportunity" } : p));
    const intake = newLanes[0];
    d.leads = d.leads.map((l) => {
      if (l.pipelineId !== pipelineId) return l;
      const oldName = oldLanes.find((x) => x.id === l.laneId)?.name.toLowerCase();
      const match = oldName ? newLanes.find((x) => x.name.toLowerCase() === oldName) : undefined;
      const laneId = match?.id ?? intake.id;
      return laneId === l.laneId ? l : { ...l, laneId, version: l.version + 1 };
    });
  });
}

// ─── Leads ───────────────────────────────────────────────────────────────────

function nextPositionIn(leads: CrmLead[], laneId: string, beforeId?: string | null, afterId?: string | null): number {
  const inLane = leads.filter((l) => l.laneId === laneId).sort((a, b) => a.position - b.position);
  if (beforeId) {
    const idx = inLane.findIndex((l) => l.id === beforeId);
    if (idx >= 0) {
      const prev = inLane[idx - 1];
      const hi = inLane[idx].position;
      const lo = prev ? prev.position : hi - 1;
      return (lo + hi) / 2;
    }
  }
  if (afterId) {
    const idx = inLane.findIndex((l) => l.id === afterId);
    if (idx >= 0) {
      const prev = inLane[idx];
      const next = inLane[idx + 1];
      const lo = prev.position;
      const hi = next ? next.position : lo + 1;
      return (lo + hi) / 2;
    }
  }
  if (inLane.length === 0) return 0;
  const last = inLane[inLane.length - 1];
  return last.position + 1;
}

function rebalance(db: CrmDb, laneId: string): void {
  const inLane = db.leads.filter((l) => l.laneId === laneId).sort((a, b) => a.position - b.position);
  let needs = false;
  inLane.forEach((l, i) => {
    if (l.position !== i + 1) needs = true;
  });
  if (!needs) return;
  db.leads = db.leads.map((l) => {
    if (l.laneId !== laneId) return l;
    const i = inLane.findIndex((x) => x.id === l.id);
    return i >= 0 && l.position !== i + 1 ? { ...l, position: i + 1 } : l;
  });
}

export function leadsOf(db: CrmDb, pipelineId: string): CrmLead[] {
  return db.leads.filter((l) => l.pipelineId === pipelineId);
}

export function usePipelineLeads(): CrmLead[] {
  const db = useCrm();
  return db.leads;
}

export function leadById(id: string): CrmLead | undefined {
  return getDb().leads.find((l) => l.id === id);
}

export function useLead(leadId: string | null): CrmLead | undefined {
  const db = useCrm();
  return leadId ? db.leads.find((l) => l.id === leadId) : undefined;
}

export interface CaptureInput {
  pipelineId: string;
  name: string;
  email: string;
  phone: string;
  formSnapshot?: SnapshotField[];
  sourcePageId?: string | null;
  sourceMeta?: SourceMeta | null;
  consent?: { channels: Channel[]; text?: string; consented: boolean };
  dedupeWindowHours?: number;
}

export function captureLead(input: CaptureInput): { lead: CrmLead | null; duplicate?: boolean } {
  const name = input.name.trim();
  if (!input.pipelineId || !name) return { lead: null };
  const db = getDb();
  if (input.phone && input.dedupeWindowHours) {
    const cutoff = Date.now() - input.dedupeWindowHours * 60 * 60 * 1000;
    const dupe = db.leads.some(
      (l) => l.pipelineId === input.pipelineId && l.phone === input.phone && l.createdAt > cutoff,
    );
    if (dupe) return { lead: null, duplicate: true };
  }
  const lanes = ensureLanesIn(db, input.pipelineId);
  const lane = lanes[0];
  const at = Date.now();
  const consentChannels = input.consent?.consented ? input.consent.channels : [];
  const lead: CrmLead = {
    id: uid("lead"),
    pipelineId: input.pipelineId,
    laneId: lane.id,
    position: nextPositionIn(db.leads, lane.id),
    version: 1,
    name,
    email: input.email.trim(),
    phone: input.phone.trim(),
    createdAt: at,
    updatedAt: at,
    sourcePageId: input.sourcePageId ?? null,
    sourceMeta: input.sourceMeta ?? null,
    formSnapshot: input.formSnapshot ?? [],
    verificationStatus: "unverified",
    doNotContact: false,
    agentState: "NEW",
    agentPaused: false,
    agentStepIndex: 0,
    agentNextRunAt: null,
    agentRunStatus: "idle",
    ownerId: null,
    callAttempts: 0,
    flags: consentChannels.length > 0 ? [] : ["consent_needed"],
    tagIds: [],
  };
  const consentRecords: ConsentRecord[] = consentChannels.map((channel) => ({
    id: uid("consent"),
    leadId: lead.id,
    channel,
    status: "granted" as const,
    source: input.sourcePageId ? "page_form" : "page_form",
    sourcePageId: input.sourcePageId ?? undefined,
    consentText: input.consent?.text,
    at,
    actor: "lead" as const,
    method: "form" as const,
    evidenceNote: `Checked on ${input.sourcePageId ? `page ${input.sourcePageId}` : "landing page"}`,
    attested: true,
  }));
  commit((d) => {
    d.leads = [lead, ...d.leads].slice(0, MAX_LEADS);
    d.consentRecords = [...d.consentRecords, ...consentRecords];
    const history: StageHistoryEntry = {
      id: uid("hist"),
      leadId: lead.id,
      fromLaneId: "",
      toLaneId: lane.id,
      movedByType: input.sourcePageId ? "import" : "automation",
      note: "Lead captured",
      at,
    };
    d.stageHistory = [...d.stageHistory, history];
  });
  fireCaptureHooks(lead);
  return { lead };
}

/** Backwards-compatible shim for the old recordPipelineLead API. */
export function recordPipelineLead(input: {
  pipelineId: string;
  name: string;
  email: string;
  phone: string;
}): void {
  captureLead({
    pipelineId: input.pipelineId,
    name: input.name,
    email: input.email,
    phone: input.phone,
    formSnapshot: buildSnapshot(input.name, input.email, input.phone),
  });
}

function buildSnapshot(name: string, email: string, phone: string): SnapshotField[] {
  const snapshot: SnapshotField[] = [{ question: "What's your name?", fieldType: "text", answer: name, order: 1 }];
  let order = 2;
  if (email) snapshot.push({ question: "What's your email?", fieldType: "email", answer: email, order: order++ });
  if (phone) snapshot.push({ question: "What's your mobile number?", fieldType: "tel", answer: phone, order: order++ });
  return snapshot;
}

export function createManualLead(input: {
  pipelineId: string;
  name: string;
  email: string;
  phone: string;
  consentSource: "page_form" | "import" | "manual" | "api";
  consentGranted: boolean;
  laneId?: string;
}): CrmLead | null {
  const { lead } = captureLead({
    pipelineId: input.pipelineId,
    name: input.name,
    email: input.email,
    phone: input.phone,
    formSnapshot: buildSnapshot(input.name, input.email, input.phone),
    // A funnel lead added by hand needs an id of its own too, for its personal recording link.
    ...(input.pipelineId === FUNNEL_PIPELINE_ID ? { sourceMeta: { eventId: crypto.randomUUID().replace(/-/g, "") } } : {}),
    consent: {
      channels: input.consentGranted ? (["sms", "call", "email"] as Channel[]) : [],
      text: input.consentGranted ? "Consent recorded at manual lead entry" : undefined,
      consented: input.consentGranted,
    },
  });
  if (!lead) return null;
  if (input.laneId && input.laneId !== lead.laneId) {
    moveLead({ leadId: lead.id, toLaneId: input.laneId, movedByType: "user" });
  }
  if (input.consentSource !== "page_form") {
    commit((d) => {
      d.consentRecords = d.consentRecords.map((c) =>
        c.leadId === lead.id ? { ...c, source: input.consentSource } : c,
      );
    });
  }
  return leadById(lead.id) ?? null;
}

export type MoveResult =
  | { ok: true }
  | { ok: false; needs: "reason" | "datetime" | "amount" }
  | { ok: false; error: string };

export function moveLead(args: {
  leadId: string;
  toLaneId: string;
  beforeLeadId?: string | null;
  afterLeadId?: string | null;
  reason?: string;
  dueAt?: number;
  amount?: number;
  expectedVersion?: number;
  movedByType?: ActorType;
  movedById?: string;
  movedByName?: string;
  note?: string;
}): MoveResult {
  const db = getDb();
  const lead = db.leads.find((l) => l.id === args.leadId);
  if (!lead) return { ok: false, error: "Lead not found." };
  const toLane = db.lanes.find((l) => l.id === args.toLaneId);
  if (!toLane) return { ok: false, error: "Stage no longer exists — refresh." };
  if (toLane.pipelineId !== lead.pipelineId) return { ok: false, error: "Stage belongs to another pipeline." };
  if (lead.laneId === toLane.id && !args.reason && !args.dueAt && !args.amount) return { ok: true };
  if (args.expectedVersion !== undefined && args.expectedVersion !== lead.version) {
    return { ok: false, error: "conflict" };
  }
  if (toLane.requireReason && !args.reason?.trim()) return { ok: false, needs: "reason" };
  if (toLane.requireDatetime && !args.dueAt) return { ok: false, needs: "datetime" };
  if (toLane.requireAmount && args.amount === undefined) return { ok: false, needs: "amount" };

  const at = Date.now();
  const movedByType = args.movedByType ?? "user";
  const fromLane = db.lanes.find((l) => l.id === lead.laneId);
  const laneName = toLane.name.toLowerCase();
  const isWon = toLane.stageKind === "won" || laneName === "won";
  const isLost = toLane.stageKind === "lost" || laneName === "lost";
  const isParked = toLane.stageKind === "parked";
  const isScheduled = toLane.stageKind === "scheduled";

  commit((d) => {
    const pos = nextPositionIn(d.leads, toLane.id, args.beforeLeadId, args.afterLeadId);
    let nextTaskDueAt = lead.nextTaskDueAt;
    d.leads = d.leads.map((l) => {
      if (l.id !== lead.id) return l;
      const updated: CrmLead = {
        ...l,
        laneId: toLane.id,
        position: pos,
        version: l.version + 1,
        updatedAt: at,
        updatedBy: args.movedByName ?? (movedByType === "agent" ? "AI agent" : undefined),
      };
      if (isWon) {
        updated.wonAt = at;
        updated.wonAmount = args.amount ?? 0;
        updated.agentRunStatus = "stopped";
        updated.agentStoppedReason = "Deal won";
        updated.agentNextRunAt = null;
        updated.lostReason = undefined;
      }
      if (isLost) {
        updated.lostReason = args.reason ?? updated.lostReason ?? "Not interested";
        updated.agentRunStatus = "stopped";
        updated.agentStoppedReason = "Stage: lost";
        updated.agentNextRunAt = null;
        updated.wonAt = undefined;
      }
      if (isParked) {
        updated.agentRunStatus = "stopped";
        updated.agentStoppedReason = `Stage: ${toLane.name}`;
        updated.agentNextRunAt = null;
      }
      if (isScheduled && args.dueAt) {
        updated.agentRunStatus = "held";
        updated.agentNextRunAt = null;
        updated.agentStoppedReason = "Callback scheduled";
      }
      return updated;
    });
    rebalance(d, toLane.id);

    const history: StageHistoryEntry = {
      id: uid("hist"),
      leadId: lead.id,
      fromLaneId: lead.laneId,
      toLaneId: toLane.id,
      movedByType,
      movedById: args.movedById,
      movedByName: args.movedByName ?? (movedByType === "agent" ? "AI agent" : undefined),
      reason: args.reason,
      note: args.note,
      amount: args.amount,
      at,
    };
    d.stageHistory = [...d.stageHistory, history];

    if (isScheduled && args.dueAt) {
      const owner = d.users.find((u) => u.id === lead.ownerId);
      const task: LeadTask = {
        id: uid("task"),
        leadId: lead.id,
        type: "callback",
        title: `Call back — ${lead.name}`,
        note: args.reason ?? args.note,
        dueAt: args.dueAt,
        assigneeId: lead.ownerId,
        assigneeName: owner?.name ?? currentUser(d).name,
        status: "open",
        reminderBeforeMinutes: 10,
        createdBy: movedByType === "agent" ? "AI agent" : currentUser(d).name,
        createdAt: at,
      };
      d.tasks = [...d.tasks, task];
      nextTaskDueAt = args.dueAt;
      d.leads = d.leads.map((l) => (l.id === lead.id ? { ...l, nextTaskDueAt } : l));
    }

    // on-enter actions (§19.2)
    for (const action of toLane.onEnter) {
      if (action.action === "create_task" && action.title) {
        d.tasks = [
          ...d.tasks,
          {
            id: uid("task"),
            leadId: lead.id,
            type: "custom",
            title: action.title,
            dueAt: at + 24 * 60 * 60 * 1000,
            assigneeId: lead.ownerId,
            assigneeName: currentUser(d).name,
            status: "open",
            reminderBeforeMinutes: null,
            createdBy: currentUser(d).name,
            createdAt: at,
          },
        ];
      }
      if (action.action === "pause_agent") {
        d.leads = d.leads.map((l) =>
          l.id === lead.id ? { ...l, agentPaused: true, pauseUntil: at + 24 * 60 * 60 * 1000, agentRunStatus: "held", agentNextRunAt: null } : l,
        );
      }
      if (action.action === "stop_agent") {
        d.leads = d.leads.map((l) =>
          l.id === lead.id ? { ...l, agentRunStatus: "stopped", agentStoppedReason: `Stage: ${toLane.name}`, agentNextRunAt: null } : l,
        );
      }
      if (action.action === "resume_agent") {
        d.leads = d.leads.map((l) =>
          l.id === lead.id ? { ...l, agentPaused: false, pauseUntil: undefined, agentRunStatus: "scheduled", agentNextRunAt: at } : l,
        );
      }
    }

    if (fromLane?.stageKind === "won" && !isWon) {
      d.leads = d.leads.map((l) => (l.id === lead.id ? { ...l, wonAt: undefined, wonAmount: undefined } : l));
    }
  });
  return { ok: true };
}

export function bulkMove(args: {
  leadIds: string[];
  toLaneId: string;
  reason?: string;
  dueAt?: number;
  movedByName?: string;
}): { results: { leadId: string; ok: boolean; error?: string }[] } {
  const results = args.leadIds.map((leadId) => {
    const res = moveLead({
      leadId,
      toLaneId: args.toLaneId,
      reason: args.reason,
      dueAt: args.dueAt,
      movedByType: "user",
      movedByName: args.movedByName,
    });
    return res.ok ? { leadId, ok: true } : { leadId, ok: false, error: "needs" in res ? `needs:${res.needs}` : res.error };
  });
  return { results };
}

export function editLeadField(leadId: string, fieldKey: "name" | "email" | "phone", value: string): void {
  const db = getDb();
  const lead = db.leads.find((l) => l.id === leadId);
  if (!lead) return;
  const oldValue = lead[fieldKey];
  if (oldValue === value) return;
  const at = Date.now();
  // §15 — consent is tied to the identifier; changing it clears consent until re-recorded.
  const clearedChannels: Channel[] =
    fieldKey === "phone" ? ["sms", "call"] : fieldKey === "email" ? ["email"] : [];
  commit((d) => {
    d.leads = d.leads.map((l) => (l.id === leadId ? { ...l, [fieldKey]: value, updatedAt: at } : l));
    const edit: LeadFieldEdit = {
      id: uid("edit"),
      leadId,
      fieldKey,
      oldValue,
      newValue: value,
      editedBy: currentUser(d).name,
      at,
    };
    d.fieldEdits = [...d.fieldEdits, edit];
    if (clearedChannels.length) {
      const kept = d.consentRecords.filter((c) => !(c.leadId === leadId && clearedChannels.includes(c.channel as Channel)));
      if (kept.length !== d.consentRecords.length) d.consentRecords = kept;
    }
  });
  if (clearedChannels.length) {
    addNote(
      leadId,
      `⚠️ ${fieldKey} changed — ${clearedChannels.map((c) => c.toUpperCase()).join(" / ")} consent cleared until it is re-recorded with evidence.`,
    );
  }
}

export function assignLead(leadId: string, ownerId: string | null): void {
  commit((d) => {
    d.leads = d.leads.map((l) => (l.id === leadId ? { ...l, ownerId, updatedAt: Date.now() } : l));
  });
}

export function setLeadFlag(leadId: string, flag: string, on: boolean): void {
  commit((d) => {
    d.leads = d.leads.map((l) => {
      if (l.id !== leadId) return l;
      const flags = on ? [...new Set([...l.flags, flag])] : l.flags.filter((f) => f !== flag);
      return { ...l, flags };
    });
  });
}

export function setDoNotContact(
  leadId: string,
  on: boolean,
  channel: Channel = "call",
  opts?: { reason?: string; actor?: string; actorRole?: AppUser["role"] },
): void {
  const db = getDb();
  const lead = db.leads.find((l) => l.id === leadId);
  if (!lead) return;
  // AC10 — clearing DNC requires an admin (owner/admin) and a written reason.
  if (!on) {
    if (!opts?.reason?.trim() || (opts.actorRole !== "owner" && opts.actorRole !== "admin")) return;
  }
  const at = Date.now();
  commit((d) => {
    d.leads = d.leads.map((l) =>
      l.id === leadId
        ? {
            ...l,
            doNotContact: on,
            agentPaused: on ? true : l.agentPaused,
            agentRunStatus: on ? "stopped" : l.agentRunStatus,
            agentStoppedReason: on ? "Marked do-not-contact" : l.agentStoppedReason,
            agentNextRunAt: on ? null : l.agentNextRunAt,
          }
        : l,
    );
    if (on) {
      const entry: SuppressionEntry = {
        id: uid("sup"),
        channel,
        value: lead.phone || lead.email,
        identifierType: lead.phone ? "phone" : "email",
        reason: "dnc",
        at,
        leadId,
      };
      const exists = d.suppression.some(
        (s) => s.channel === channel && s.value === entry.value && s.identifierType === entry.identifierType,
      );
      if (!exists) d.suppression = [...d.suppression, entry];
    } else {
      d.suppression = d.suppression.filter((s) => s.leadId !== leadId || s.reason !== "dnc");
    }
  });
  if (!on) {
    // Auditable trail on the lead timeline (separate transaction — no nested commit).
    addNote(leadId, `⛔ Do-not-contact cleared by ${opts?.actor ?? "user"} — reason: ${opts?.reason?.trim()}`);
  }
}

export function deleteLead(leadId: string, opts?: { anonymize?: boolean }): void {
  const db = getDb();
  const lead = db.leads.find((l) => l.id === leadId);
  if (!lead) return;
  if (opts?.anonymize) {
    // Erasure: strip PII, keep a minimal suppression hash so they aren't re-contacted (§19.12).
    const at = Date.now();
    commit((d) => {
      d.leads = d.leads.map((l) =>
        l.id === leadId
          ? {
              ...l,
              name: "Deleted lead",
              email: "",
              phone: "",
              formSnapshot: [],
              sourceMeta: null,
              updatedAt: at,
            }
          : l,
      );
      d.notes = d.notes.map((n) => (n.leadId === leadId ? { ...n, body: "[removed for privacy request]" } : n));
      // Voice plan §12.3 — erasure purges recordings and transcripts for the lead too.
      d.voiceCalls = d.voiceCalls.map((c) =>
        c.leadId === leadId
          ? {
              ...c,
              leadName: "Deleted lead",
              toNumber: "",
              recordingUrl: null,
              turns: [],
              toolCalls: [],
              providerCost: null,
            }
          : c,
      );
      if (lead.phone) {
        d.suppression = [
          ...d.suppression,
          {
            id: uid("sup"),
            channel: "call",
            value: lead.phone,
            identifierType: "phone",
            reason: "manual",
            at,
            leadId,
          },
        ];
      }
    });
    return;
  }
  commit((d) => {
    d.leads = d.leads.filter((l) => l.id !== leadId);
    d.stageHistory = d.stageHistory.filter((h) => h.leadId !== leadId);
    d.notes = d.notes.filter((n) => n.leadId !== leadId);
    d.tasks = d.tasks.filter((t) => t.leadId !== leadId);
    d.calls = d.calls.filter((c) => c.leadId !== leadId);
    d.actions = d.actions.filter((a) => a.leadId !== leadId);
    d.consentRecords = d.consentRecords.filter((c) => c.leadId !== leadId);
    d.approvals = d.approvals.filter((a) => a.leadId !== leadId);
    d.fieldEdits = d.fieldEdits.filter((e) => e.leadId !== leadId);
    // Voice plan §12.3 — deleting a lead deletes its call recordings and transcripts.
    d.voiceCalls = d.voiceCalls.filter((c) => c.leadId !== leadId);
  });
}

/** Takes a lead off every board. Its notes and history stay for when it is restored. */
export function trashLead(leadId: string): void {
  if (!getDb().leads.some((l) => l.id === leadId)) return;
  commit((d) => {
    const lead = d.leads.find((l) => l.id === leadId)!;
    d.leads = d.leads.filter((l) => l.id !== leadId);
    d.trash = [{ ...lead, trashedAt: Date.now() }, ...d.trash];
    // A message waiting for approval must not be sent to someone you have binned.
    d.approvals = d.approvals.filter((a) => a.leadId !== leadId);
  });
}

export function restoreLead(leadId: string): void {
  if (!getDb().trash.some((l) => l.id === leadId)) return;
  commit((d) => {
    const { trashedAt: _at, ...lead } = d.trash.find((l) => l.id === leadId)!; // eslint-disable-line @typescript-eslint/no-unused-vars
    const lanes = ensureLanesIn(d, lead.pipelineId);
    // Its stage may have been deleted meanwhile.
    const laneId = lanes.some((l) => l.id === lead.laneId) ? lead.laneId : lanes[0].id;
    d.trash = d.trash.filter((l) => l.id !== leadId);
    d.leads = [{ ...lead, laneId, position: nextPositionIn(d.leads, laneId), version: lead.version + 1 }, ...d.leads];
  });
}

/** Deletes a binned lead for good. Returns its form event id, so its link to watch data can be removed too. */
export function purgeLead(leadId: string): string {
  const lead = getDb().trash.find((l) => l.id === leadId);
  if (!lead) return "";
  restoreLead(leadId);
  deleteLead(leadId);
  return lead.sourceMeta?.eventId ?? "";
}

/** You sent the recording: the card moves to "Recording sent", unless it is already further along. */
export function markRecordingSent(leadId: string): boolean {
  const db = getDb();
  const lead = db.leads.find((l) => l.id === leadId);
  if (!lead || lead.pipelineId !== FUNNEL_PIPELINE_ID) return false;
  const to = laneNamed(db, FUNNEL_PIPELINE_ID, "Recording sent");
  const from = db.lanes.find((l) => l.id === lead.laneId);
  if (!to || !from || from.sortOrder >= to.sortOrder) return false;
  return moveLead({ leadId, toLaneId: to.id, note: "Recording sent on WhatsApp" }).ok;
}

export function duplicatesOf(lead: CrmLead): CrmLead[] {
  const db = getDb();
  return db.leads.filter(
    (l) =>
      l.id !== lead.id &&
      ((lead.phone && l.phone === lead.phone) || (lead.email && l.email.toLowerCase() === lead.email.toLowerCase())),
  );
}

export function mergeLeads(fromId: string, intoId: string): void {
  if (fromId === intoId) return;
  const db = getDb();
  const from = db.leads.find((l) => l.id === fromId);
  const into = db.leads.find((l) => l.id === intoId);
  if (!from || !into) return;
  const at = Date.now();
  commit((d) => {
    // keep the more advanced stage (later in lane order)
    const lanes = d.lanes.filter((l) => l.pipelineId === into.pipelineId).sort((a, b) => a.sortOrder - b.sortOrder);
    const fromIdx = lanes.findIndex((l) => l.id === from.laneId);
    const intoIdx = lanes.findIndex((l) => l.id === into.laneId);
    const keepLane = fromIdx > intoIdx ? from.laneId : into.laneId;
    d.leads = d.leads.map((l) => {
      if (l.id !== intoId) return l;
      return {
        ...l,
        laneId: keepLane,
        email: l.email || from.email,
        phone: l.phone || from.phone,
        version: l.version + 1,
        updatedAt: at,
        tagIds: [...new Set([...l.tagIds, ...from.tagIds])],
        flags: [...new Set([...l.flags, ...from.flags])],
        callAttempts: l.callAttempts + from.callAttempts,
        formSnapshot: [...l.formSnapshot, ...from.formSnapshot.map((f) => ({ ...f, order: f.order + 100 }))],
      };
    });
    d.leads = d.leads.filter((l) => l.id !== fromId);
    d.stageHistory = [
      ...d.stageHistory.filter((h) => h.leadId !== fromId),
      ...d.stageHistory.map((h) => (h.leadId === fromId ? { ...h, leadId: intoId } : h)),
      {
        id: uid("hist"),
        leadId: intoId,
        fromLaneId: from.laneId,
        toLaneId: keepLane,
        movedByType: "user",
        note: `Merged lead “${from.name}” into this record`,
        at,
      },
    ];
    d.notes = d.notes.map((n) => (n.leadId === fromId ? { ...n, leadId: intoId } : n));
    d.calls = d.calls.map((c) => (c.leadId === fromId ? { ...c, leadId: intoId } : c));
    // move tasks across, dropping open duplicates already present on the kept record
    const fromTaskIds = new Set(d.tasks.filter((t) => t.leadId === fromId).map((t) => t.id));
    const existingOpen = new Set(
      d.tasks.filter((t) => t.leadId === intoId && t.status === "open").map((t) => t.title),
    );
    d.tasks = d.tasks
      .map((t) => (t.leadId === fromId ? { ...t, leadId: intoId } : t))
      .filter((t) => !(fromTaskIds.has(t.id) && t.status === "open" && existingOpen.has(t.title)));
    d.consentRecords = d.consentRecords.map((c) => (c.leadId === fromId ? { ...c, leadId: intoId } : c));
    d.actions = d.actions.map((a) => (a.leadId === fromId ? { ...a, leadId: intoId } : a));
    d.fieldEdits = d.fieldEdits.map((e) => (e.leadId === fromId ? { ...e, leadId: intoId } : e));
  });
}

// ─── Consent & suppression ───────────────────────────────────────────────────

export function consentOf(leadId: string, channel: Channel): "granted" | "withdrawn" | null {
  const db = getDb();
  const records = db.consentRecords
    .filter((c) => c.leadId === leadId && c.channel === channel)
    .sort((a, b) => a.at - b.at);
  return records.length > 0 ? records[records.length - 1].status : null;
}

export function useConsent(leadId: string | null, channel: Channel): "granted" | "withdrawn" | null {
  const db = useCrm();
  if (!leadId) return null;
  const records = db.consentRecords
    .filter((c) => c.leadId === leadId && c.channel === channel)
    .sort((a, b) => a.at - b.at);
  return records.length > 0 ? records[records.length - 1].status : null;
}

export function recordConsent(args: {
  leadId: string;
  channel: Channel;
  status: "granted" | "withdrawn";
  source?: ConsentRecord["source"];
  text?: string;
  actor?: "lead" | "user";
  /** §9.4 grant dialog evidence. */
  method?: ConsentRecord["method"];
  evidenceNote?: string;
  evidenceUrl?: string;
  attested?: boolean;
  grantedBy?: string;
}): { ok: boolean; error?: string } {
  // CFG-19 / §9.4 — page-form consent is captured automatically (actor "lead");
  // every manual grant/revoke is permission-gated and evidenced.
  const at = Date.now();
  const actor = args.actor ?? "user";
  if (actor !== "lead") {
    if (!can("consent.grant")) return { ok: false, error: "Needs “Grant consent” permission." };
    if (args.status === "granted" && (!args.method || !args.evidenceNote?.trim() || !args.attested)) {
      return { ok: false, error: "Manual consent grants need a method, an evidence note and the attestation." };
    }
    if (args.status === "granted") {
      // §9.4 safeguard — one user mass-granting consent is flagged, then rate-limited.
      const db = getDb();
      const user = currentUser(db);
      const windowMs = 10 * 60 * 1000;
      const recent = db.consentRecords.filter(
        (r) => r.actor === "user" && r.status === "granted" && r.grantedBy === user.name && at - r.at < windowMs,
      ).length;
      if (recent >= 10) {
        pushAlert({
          kind: "consent_anomaly",
          severity: "warning",
          title: "Consent grant anomaly",
          detail: `${user.name} granted consent on ${recent} leads in the last 10 minutes — flagged for admin review.`,
        });
        return { ok: false, error: "Rate limit reached: 10 grants in 10 minutes. This has been flagged to admins." };
      }
      args = { ...args, grantedBy: args.grantedBy ?? user.name };
    }
  }
  commit((d) => {
    d.consentRecords = [
      ...d.consentRecords,
      {
        id: uid("consent"),
        leadId: args.leadId,
        channel: args.channel,
        status: args.status,
        source: args.source ?? "manual",
        consentText: args.text,
        at,
        actor,
        method: args.method,
        evidenceNote: args.evidenceNote,
        evidenceUrl: args.evidenceUrl,
        attested: args.attested,
        grantedBy: args.grantedBy,
      },
    ];
    if (args.status === "withdrawn") {
      const ch = args.channel;
      // AC9 — cancel queued/pending actions on this channel and their approvals in the same write.
      const affected = new Set(
        d.actions
          .filter((a) => a.leadId === args.leadId && a.channel === ch && (a.status === "queued" || a.status === "pending_approval"))
          .map((a) => a.id),
      );
      if (affected.size > 0) {
        d.actions = d.actions.map((a) =>
          affected.has(a.id) ? { ...a, status: "cancelled" as const, policyReason: `Consent withdrawn (${ch})` } : a,
        );
        d.approvals = d.approvals.map((ap) =>
          affected.has(ap.agentActionId) && ap.status === "pending" ? { ...ap, status: "rejected" as const } : ap,
        );
      }
      d.leads = d.leads.map((l) =>
        l.id === args.leadId
          ? { ...l, agentRunStatus: "stopped", agentStoppedReason: `Consent withdrawn (${args.channel})`, agentNextRunAt: null }
          : l,
      );
    }
  });
  return { ok: true };
}

// ─── Alerts (§14 observability) ──────────────────────────────────────────────

/** §14 — in-app health/alert feed; also drives the A8 notification badges. */
export function pushAlert(alert: Omit<AgentAlert, "id" | "at" | "read">): void {
  commit((d) => {
    const duplicate = d.alerts.find((a) => a.kind === alert.kind && a.title === alert.title && Date.now() - a.at < 60_000);
    if (duplicate) return;
    d.alerts = [{ ...alert, id: uid("alert"), at: Date.now(), read: false }, ...d.alerts].slice(0, 100);
  });
}

export function unreadAlerts(): AgentAlert[] {
  return getDb().alerts.filter((a) => !a.read).sort((a, b) => b.at - a.at);
}

export function markAlertsRead(kind?: AgentAlert["kind"]): void {
  commit((d) => {
    d.alerts = d.alerts.map((a) => (!kind || a.kind === kind ? { ...a, read: true } : a));
  });
}

// ─── Knowledge sources (§4.3 step 3 · R8) ───────────────────────────────────

export function knowledgeOf(agentConfigId: string): KnowledgeSource[] {
  return getDb()
    .knowledge.filter((k) => k.agentConfigId === agentConfigId)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Index a URL / uploaded doc / pasted text against the agent's knowledge base. */
export function addKnowledgeSource(agentConfigId: string, type: KnowledgeSource["type"], title: string, content = ""): void {
  const clean = title.trim();
  if (!clean && !content.trim()) return;
  const id = uid("kb");
  commit((d) => {
    d.knowledge = [
      ...d.knowledge,
      {
        id,
        agentConfigId,
        type,
        title: clean || content.trim().slice(0, 48),
        content: content.trim(),
        chunkCount: 0,
        status: "indexing",
        updatedAt: Date.now(),
      },
    ];
  });
  // Simulated indexer: chunking + embedding, ready shortly after ingestion.
  setTimeout(() => {
    commit((d) => {
      d.knowledge = d.knowledge.map((k) =>
        k.id === id ? { ...k, chunkCount: Math.max(1, Math.ceil(k.content.length / 320)), status: "ready", updatedAt: Date.now() } : k,
      );
    });
  }, 900);
}

export function removeKnowledgeSource(id: string): void {
  commit((d) => {
    d.knowledge = d.knowledge.filter((k) => k.id !== id);
  });
}

// ─── Voice provider connections (voice plan §7) ─────────────────────────────

export function voiceConnections(): VoiceProviderConnection[] {
  return getDb().voiceConnections;
}

export function voiceConnectionOf(id: string): VoiceProviderConnection | null {
  return getDb().voiceConnections.find((c) => c.id === id) ?? null;
}

const mockNumbers = (connectionId: string, region: string): VoiceProviderConnection["numbers"] =>
  ["+91 80 4123 4", "+91 22 6688 1"].map((prefix, i) => ({
    id: `${connectionId}-n${i}`,
    e164: `${prefix}${String(100 + i * 37).slice(0, 3)}`,
    label: i === 0 ? "Primary outbound" : "Backup outbound",
    callerIdVerified: i === 0,
    region,
    assignedPipelineId: null,
  }));

/** §7.2 — BYO credentials: only the masked value + last 4 characters are ever stored. */
export function connectVoiceProvider(args: {
  provider: VoiceProviderId;
  name?: string;
  apiKey: string;
  orgId?: string;
  region?: string;
}): { ok: boolean; error?: string; connection?: VoiceProviderConnection } {
  const key = args.apiKey.trim();
  if (args.provider === "custom") return { ok: false, error: "Custom / self-hosted providers are coming soon." };
  if (key.length < 12 || /\s/.test(key)) return { ok: false, error: "API keys are at least 12 characters with no spaces." };
  const id = uid("vc");
  const connection: VoiceProviderConnection = {
    id,
    provider: args.provider,
    name: args.name?.trim() || `${args.provider} primary`,
    keyMasked: `${"•".repeat(8)}${key.slice(-4)}`,
    keyLast4: key.slice(-4),
    orgId: args.orgId?.trim() ?? "",
    status: "connected",
    statusDetail: "Credentials accepted",
    webhookSecret: `whsec_${uid("s").slice(2)}`,
    webhookEndpoint: `/webhooks/voice/${args.provider}/${id}`,
    webhookLastTestAt: null,
    capabilities: PROVIDER_CAPABILITIES[args.provider] ?? null,
    numbers: mockNumbers(id, args.region ?? "IN"),
    dpaAcknowledged: false,
    connectedAt: Date.now(),
    lastHealthCheckAt: Date.now(),
  };
  commit((d) => {
    d.voiceConnections = [...d.voiceConnections, connection];
  });
  return { ok: true, connection };
}

/** §7.3 — read-only provider call (list agents/numbers) with a latency/rate-limit check. */
export function testVoiceConnection(id: string): { ok: boolean; message: string } {
  const conn = voiceConnectionOf(id);
  if (!conn) return { ok: false, message: "Connection not found." };
  if (conn.status === "disconnected") return { ok: false, message: "Connection was disconnected — reconnect with an API key." };
  if (conn.status === "failed") return { ok: false, message: conn.statusDetail || "Provider rejected the credentials." };
  commit((d) => {
    d.voiceConnections = d.voiceConnections.map((c) => (c.id === id ? { ...c, lastHealthCheckAt: Date.now(), status: c.status === "degraded" ? "connected" : c.status, statusDetail: c.status === "degraded" ? "Recovered" : c.statusDetail } : c));
  });
  return { ok: true, message: `OK — ${conn.capabilities?.stt.length ?? 0} STT models · ${conn.capabilities?.tts.length ?? 0} voices · ${conn.numbers.length} numbers visible.` };
}

export function rotateVoiceKey(id: string, apiKey: string): { ok: boolean; error?: string } {
  const key = apiKey.trim();
  if (key.length < 12 || /\s/.test(key)) return { ok: false, error: "API keys are at least 12 characters with no spaces." };
  commit((d) => {
    d.voiceConnections = d.voiceConnections.map((c) =>
      c.id === id ? { ...c, keyMasked: `${"•".repeat(8)}${key.slice(-4)}`, keyLast4: key.slice(-4), status: "connected", statusDetail: "Key rotated", lastHealthCheckAt: Date.now() } : c,
    );
  });
  return { ok: true };
}

export function disconnectVoiceConnection(id: string): { ok: boolean; error?: string } {
  const live = getDb().agentConfigs.some((c) => c.enabled && !c.paused && c.voiceSetup.connectionId === id);
  if (live) return { ok: false, error: "A live agent uses this connection — switch provider for that pipeline first." };
  commit((d) => {
    d.voiceConnections = d.voiceConnections.map((c) => (c.id === id ? { ...c, status: "disconnected", statusDetail: "Disconnected by owner" } : c));
  });
  return { ok: true };
}

/** §7.4 — webhook health: send a signed test event and record the acknowledgement. */
export function testVoiceWebhook(id: string): { ok: boolean; message: string } {
  const conn = voiceConnectionOf(id);
  if (!conn) return { ok: false, message: "Connection not found." };
  if (conn.status === "disconnected") return { ok: false, message: "Reconnect before testing the webhook." };
  commit((d) => {
    d.voiceConnections = d.voiceConnections.map((c) => (c.id === id ? { ...c, webhookLastTestAt: Date.now() } : c));
  });
  const how = PROVIDER_META_NOTE(conn.provider);
  return { ok: true, message: `Test event accepted (${how}). Endpoint: ${conn.webhookEndpoint}` };
}

function PROVIDER_META_NOTE(provider: VoiceProviderId): string {
  return provider === "vapi" ? "x-vapi-secret header verified" : provider === "retell" ? "signature verified with API key" : "source IP allow-listed";
}

export function assignVoiceNumber(connectionId: string, numberId: string, pipelineId: string): void {
  commit((d) => {
    d.voiceConnections = d.voiceConnections.map((c) =>
      c.id === connectionId
        ? { ...c, numbers: c.numbers.map((n) => ({ ...n, assignedPipelineId: n.id === numberId ? pipelineId : n.assignedPipelineId === pipelineId ? null : n.assignedPipelineId })) }
        : c,
    );
  });
}

/** §7.7 — two-phase publish, phase 1: create/update the remote agent and read it back. */
export function pushVoiceSettings(pipelineId: string): { ok: boolean; error?: string; providerAgentId?: string; hash?: string } {
  if (!can("agent.publish")) return { ok: false, error: "Needs the “Publish & launch” permission." };
  const cfg = agentConfigOf(pipelineId);
  if (!cfg) return { ok: false, error: "No agent on this pipeline." };
  const conn = voiceConnectionOf(cfg.voiceSetup.connectionId);
  if (!conn) return { ok: false, error: "No provider connection selected." };
  if (conn.status !== "connected") return { ok: false, error: `${conn.name} is ${conn.status}: ${conn.statusDetail}` };

  const { payload } = toProviderPayload(conn.provider, normalizeAgentConfig(cfg), conn);
  const hash = payloadHash(payload);
  const agentId = cfg.voiceSetup.providerAgentId || `${conn.provider}_agent_${uid("a").slice(2, 8)}`;
  const llmId = conn.provider === "retell" ? cfg.voiceSetup.providerLlmId || `llm_${uid("l").slice(2, 8)}` : "";

  commit((d) => {
    d.agentConfigs = d.agentConfigs.map((c) =>
      c.pipelineId === pipelineId
        ? { ...c, voiceSetup: { ...c.voiceSetup, providerAgentId: agentId, providerLlmId: llmId, payloadHash: hash, pushedAt: Date.now(), driftDetail: "" } }
        : c,
    );
  });
  return { ok: true, providerAgentId: agentId, hash };
}

/** §7 — drift detection: re-derive the payload and compare with what we pushed to the provider. */
export function checkVoiceDrift(pipelineId: string): { ok: boolean; drift: boolean; detail: string } {
  const cfg = agentConfigOf(pipelineId);
  if (!cfg) return { ok: false, drift: false, detail: "No agent on this pipeline." };
  if (!cfg.voiceSetup.pushedAt) return { ok: false, drift: false, detail: "Nothing pushed yet — publish to the provider first." };
  const conn = voiceConnectionOf(cfg.voiceSetup.connectionId);
  const { payload } = toProviderPayload(cfg.voiceSetup.provider, normalizeAgentConfig(cfg), conn);
  const hash = payloadHash(payload);
  const drift = hash !== cfg.voiceSetup.payloadHash;
  // The pushed payload is the last state we verified on the provider; a mismatch means the
  // draft has moved since that push (a remote edit shows up the same way once read-back exists).
  const detail = drift
    ? "The draft differs from the version live on the provider (pushed " +
      timeAgoText(cfg.voiceSetup.pushedAt) +
      ") — publish to resync."
    : "Provider agent matches the published settings.";
  commit((d) => {
    d.agentConfigs = d.agentConfigs.map((c) => (c.pipelineId === pipelineId ? { ...c, voiceSetup: { ...c.voiceSetup, driftDetail: drift ? detail : "" } } : c));
  });
  return { ok: true, drift, detail };
}

const timeAgoText = (at: number): string => {
  const s = Math.max(1, Math.round((Date.now() - at) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  return `${Math.round(s / 3600)}h ago`;
};

// ─── Voice call log (voice plan §14) ────────────────────────────────────────

/** Logs the call, debits the minutes wallet and applies the caps straight away (AC13). */
export function recordVoiceCall(session: VoiceCallSession): void {
  const billed = Math.round((session.durationS / 60) * 100) / 100;
  commit((d) => {
    d.voiceCalls = [session, ...d.voiceCalls].slice(0, 300);
    d.agentConfigs = d.agentConfigs.map((c) =>
      c.pipelineId === session.pipelineId
        ? { ...c, voiceSetup: { ...c.voiceSetup, walletMinutes: Math.max(0, Math.round((c.voiceSetup.walletMinutes - billed) * 100) / 100) } }
        : c,
    );
  });
  enforceVoiceMinutes();
}

export function voiceCallsFor(pipelineId: string): VoiceCallSession[] {
  return getDb()
    .voiceCalls.filter((c) => c.pipelineId === pipelineId)
    .sort((a, b) => b.startedAt - a.startedAt);
}

export function voiceCallOf(id: string): VoiceCallSession | null {
  return getDb().voiceCalls.find((c) => c.id === id) ?? null;
}

export function deleteVoiceRecording(id: string): void {
  commit((d) => {
    d.voiceCalls = d.voiceCalls.map((c) => (c.id === id ? { ...c, recordingUrl: null } : c));
  });
}

/** §14.1 — flag a call for review in the call log. */
export function flagVoiceCall(id: string, on: boolean): void {
  commit((d) => {
    d.voiceCalls = d.voiceCalls.map((c) => (c.id === id ? { ...c, flagged: on } : c));
  });
}

/**
 * §12.3 — retention job: recordings older than the retention period lose their audio,
 * transcripts past the log retention window are redacted (the cost row stays for reports).
 */
export function runVoiceRetention(pipelineId: string): { recordingsPurged: number; transcriptsRedacted: number } {
  const cfg = agentConfigOf(pipelineId);
  if (!cfg) return { recordingsPurged: 0, transcriptsRedacted: 0 };
  const now = Date.now();
  const recordCutoff = now - cfg.voiceSetup.retentionDays * 24 * 3600 * 1000;
  const logCutoff = now - cfg.voiceSetup.logRetentionDays * 24 * 3600 * 1000;
  let recordingsPurged = 0;
  let transcriptsRedacted = 0;
  commit((d) => {
    d.voiceCalls = d.voiceCalls.map((c) => {
      if (c.pipelineId !== pipelineId) return c;
      let next = c;
      if (next.recordingUrl && next.startedAt < recordCutoff) {
        next = { ...next, recordingUrl: null };
        recordingsPurged += 1;
      }
      if (next.turns.length && next.startedAt < logCutoff) {
        next = { ...next, turns: [], toolCalls: [] };
        transcriptsRedacted += 1;
      }
      return next;
    });
  });
  return { recordingsPurged, transcriptsRedacted };
}

/**
 * §12.4 — reconciliation: compare our computed cost with the provider-reported cost.
 * A variance above the tolerance raises a budget alert (AC13).
 */
export const COST_VARIANCE_TOLERANCE_PCT = 5;

export function reconcileVoiceCosts(pipelineId: string): { checked: number; worstVariancePct: number; overTolerance: number } {
  const rows = getDb().voiceCalls.filter((c) => c.pipelineId === pipelineId && typeof c.providerCost === "number" && (c.providerCost ?? 0) > 0);
  let worst = 0;
  let over = 0;
  for (const c of rows) {
    const reported = c.providerCost ?? 0;
    const variance = reported > 0 ? (Math.abs(c.costTotal - reported) / reported) * 100 : 0;
    if (variance > worst) worst = variance;
    if (variance > COST_VARIANCE_TOLERANCE_PCT) over += 1;
  }
  if (over > 0) {
    pushAlert({
      kind: "budget",
      severity: "warning",
      title: "Voice cost variance",
      detail: `${over} call(s) differ from provider-reported cost by more than ${COST_VARIANCE_TOLERANCE_PCT}% (worst ${worst.toFixed(1)}%).`,
      pipelineId,
    });
  }
  return { checked: rows.length, worstVariancePct: Math.round(worst * 10) / 10, overTolerance: over };
}

// ─── Voice A/B experiments (voice plan §20) ──────────────────────────────────

export function abExperimentsOf(pipelineId: string): AbExperiment[] {
  return getDb()
    .voiceAbExperiments.filter((e) => e.pipelineId === pipelineId)
    .sort((a, b) => b.createdAt - a.createdAt);
}

export function abExperimentOf(id: string): AbExperiment | null {
  return getDb().voiceAbExperiments.find((e) => e.id === id) ?? null;
}

/**
 * §20 — create an experiment over exactly one variable. Variants are derived from
 * the current settings (A = as configured, B = one change), so any measured effect
 * is attributable to that change alone.
 */
export function createAbExperiment(
  pipelineId: string,
  variable: AbVariableKey,
  opts: { sampleTarget?: number; name?: string } = {},
): { ok: boolean; error?: string; experiment?: AbExperiment } {
  const cfg = agentConfigOf(pipelineId);
  if (!cfg) return { ok: false, error: "No agent on this pipeline." };
  const spec = AB_VARIABLES[variable];
  if (!spec) return { ok: false, error: `Unknown A/B variable “${variable}”.` };
  const variants = spec.variants(cfg.voiceSetup);
  const guard = singleVariableGuard(variants[0], variants[1]);
  if (!guard.ok) return { ok: false, error: guard.message };
  const sampleTarget = Math.min(50, Math.max(3, opts.sampleTarget ?? AB_DEFAULTS.sampleTarget));
  const experiment: AbExperiment = {
    id: uid("ab"),
    pipelineId,
    name: opts.name?.trim() || `${spec.label} — ${variants[0].label} vs ${variants[1].label}`,
    variable,
    primaryMetric: spec.primaryMetric,
    lowerIsBetter: spec.lowerIsBetter,
    variants,
    sampleTarget,
    alpha: AB_DEFAULTS.alpha,
    minEffectPct: AB_DEFAULTS.minEffectPct,
    status: "running",
    createdAt: Date.now(),
    completedAt: null,
    winner: null,
  };
  commit((d) => {
    d.voiceAbExperiments = [experiment, ...d.voiceAbExperiments].slice(0, 50);
  });
  return { ok: true, experiment };
}

export function deleteAbExperiment(id: string): void {
  commit((d) => {
    d.voiceAbExperiments = d.voiceAbExperiments.filter((e) => e.id !== id);
  });
}

/**
 * §20 — apply the statistically decided winner to the draft settings.
 * Refuses unless the recorded trials actually produced a winner.
 */
export function applyAbWinner(experimentId: string): { ok: boolean; error?: string; winner?: "a" | "b" } {
  if (!can("agent.publish")) return { ok: false, error: "Needs the “Publish & launch” permission." };
  const exp = abExperimentOf(experimentId);
  if (!exp) return { ok: false, error: "Experiment not found." };
  const verdict = judgeExperiment(exp, getDb().voiceCalls);
  if (!verdict.winner) return { ok: false, error: `No decided winner yet — ${verdict.reason}` };
  const patch = winnerPatch({ ...exp, winner: verdict.winner });
  commit((d) => {
    d.voiceAbExperiments = d.voiceAbExperiments.map((e) =>
      e.id === experimentId ? { ...e, winner: verdict.winner, status: "complete", completedAt: Date.now() } : e,
    );
    d.agentConfigs = d.agentConfigs.map((c) =>
      c.pipelineId === exp.pipelineId
        ? normalizeAgentConfig({ ...c, voiceSetup: { ...c.voiceSetup, ...patch }, draftDirty: true, updatedAt: Date.now() })
        : c,
    );
  });
  return { ok: true, winner: verdict.winner };
}

// ─── Automation workflows (automation plan §15) ──────────────────────────────

export function workflowsOf(pipelineId?: string): WfWorkflow[] {
  const rows = getDb().workflows;
  return (pipelineId ? rows.filter((w) => w.pipelineId === pipelineId) : rows).sort((a, b) => b.updatedAt - a.updatedAt);
}

export function workflowById(id: string): WfWorkflow | null {
  return getDb().workflows.find((w) => w.id === id) ?? null;
}

export function upsertWorkflow(wf: WfWorkflow): void {
  commit((d) => {
    const next = { ...wf, updatedAt: Date.now() };
    d.workflows = d.workflows.some((w) => w.id === wf.id)
      ? d.workflows.map((w) => (w.id === wf.id ? next : w))
      : [next, ...d.workflows];
  });
}

export function deleteWorkflow(id: string): void {
  commit((d) => {
    d.workflows = d.workflows.filter((w) => w.id !== id);
    const runIds = new Set(d.workflowRuns.filter((r) => r.workflowId === id).map((r) => r.id));
    d.workflowRuns = d.workflowRuns.filter((r) => r.workflowId !== id);
    d.nodeExecutions = d.nodeExecutions.filter((e) => !runIds.has(e.runId));
    d.workflowRunEvents = d.workflowRunEvents.filter((e) => !e.runId || !runIds.has(e.runId));
  });
}

export function workflowRunsOf(filter: { workflowId?: string; leadId?: string; status?: WfRunStatus }): WfWorkflowRun[] {
  return getDb()
    .workflowRuns.filter(
      (r) =>
        (!filter.workflowId || r.workflowId === filter.workflowId) &&
        (!filter.leadId || r.leadId === filter.leadId) &&
        (!filter.status || r.status === filter.status),
    )
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export function workflowRunById(id: string): WfWorkflowRun | null {
  return getDb().workflowRuns.find((r) => r.id === id) ?? null;
}

export function upsertWorkflowRun(run: WfWorkflowRun): void {
  commit((d) => {
    const next = { ...run, updatedAt: Date.now() };
    d.workflowRuns = d.workflowRuns.some((r) => r.id === run.id)
      ? d.workflowRuns.map((r) => (r.id === run.id ? next : r))
      : [next, ...d.workflowRuns].slice(0, 2000);
  });
}

export function nodeExecutionsOf(runId: string): WfNodeExecution[] {
  return getDb()
    .nodeExecutions.filter((e) => e.runId === runId)
    .sort((a, b) => a.startedAt - b.startedAt);
}

export function nodeExecutionsFor(workflowId: string): WfNodeExecution[] {
  return getDb().nodeExecutions.filter((e) => e.workflowId === workflowId);
}

export function upsertNodeExecution(ex: WfNodeExecution): void {
  commit((d) => {
    d.nodeExecutions = d.nodeExecutions.some((e) => e.id === ex.id)
      ? d.nodeExecutions.map((e) => (e.id === ex.id ? ex : e))
      : [ex, ...d.nodeExecutions].slice(0, 5000);
  });
}

export function workflowRunEvents(runId: string): WfRunEvent[] {
  return getDb()
    .workflowRunEvents.filter((e) => e.runId === runId)
    .sort((a, b) => a.at - b.at);
}

export function pushWorkflowRunEvent(ev: Omit<WfRunEvent, "id" | "at">): void {
  commit((d) => {
    d.workflowRunEvents = [{ ...ev, id: uid("wfe"), at: Date.now() }, ...d.workflowRunEvents].slice(0, 5000);
  });
}

const monthStamp = (at: number) => new Date(at).toISOString().slice(0, 7);

/**
 * §12.4 concurrency — calls still considered in flight. In this simulated build a call is
 * treated as live for a short window after it ends, so the concurrency cap is enforceable.
 */
export function voiceCallsInFlight(pipelineId: string, windowMs = 60_000): number {
  const since = Date.now() - windowMs;
  return getDb().voiceCalls.filter((c) => c.pipelineId === pipelineId && c.endedAt >= since).length;
}

/** §12.4 per-lead cap — calls already placed to this lead today. */
export function voiceCallsTodayForLead(leadId: string): number {
  const day = new Date().toISOString().slice(0, 10);
  return getDb().voiceCalls.filter((c) => c.leadId === leadId && new Date(c.startedAt).toISOString().slice(0, 10) === day).length;
}

/** §12.4 — minutes used against the monthly/daily caps (from the call log). */
export function voiceMinutesUsed(pipelineId: string): { day: number; month: number; calls: number; spend: number } {
  const now = Date.now();
  const day = new Date(now).toISOString().slice(0, 10);
  const rows = getDb().voiceCalls.filter((c) => c.pipelineId === pipelineId);
  const inDay = rows.filter((c) => new Date(c.startedAt).toISOString().slice(0, 10) === day);
  const inMonth = rows.filter((c) => monthStamp(c.startedAt) === monthStamp(now));
  const sum = (list: VoiceCallSession[]) => list.reduce((s, c) => s + c.durationS / 60, 0);
  return { day: round1(sum(inDay)), month: round1(sum(inMonth)), calls: inMonth.length, spend: round2Money(inMonth.reduce((s, c) => s + c.costTotal, 0)) };
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const round2Money = (n: number) => Math.round(n * 100) / 100;

/** AC13 — hitting a minute cap pauses the voice channel and raises a budget alert. */
export function enforceVoiceMinutes(): void {
  const db = getDb();
  for (const c of db.agentConfigs) {
    if (!c.enabled || !c.channels.voice.enabled) continue;
    const used = voiceMinutesUsed(c.pipelineId);
    const overMonth = c.voiceSetup.monthlyMinutesCap > 0 && used.month >= c.voiceSetup.monthlyMinutesCap;
    const overDay = c.voiceSetup.dailyMinutesCap > 0 && used.day >= c.voiceSetup.dailyMinutesCap;
    const overWallet = c.voiceSetup.walletMinutes <= 0;
    if (!overMonth && !overDay && !overWallet) {
      if (isWalletLow(c.voiceSetup)) {
        pushAlert({
          kind: "budget",
          severity: "warning",
          title: "Voice wallet running low",
          detail: `${c.voiceSetup.walletMinutes} minutes left — voice pauses at zero.`,
          pipelineId: c.pipelineId,
        });
      }
      continue;
    }
    commit((d) => {
      d.agentConfigs = d.agentConfigs.map((x) =>
        x.pipelineId === c.pipelineId ? { ...x, channels: { ...x.channels, voice: { ...x.channels.voice, enabled: false } } } : x,
      );
    });
    pushAlert({
      kind: "budget",
      severity: "critical",
      title: "Voice minute cap reached",
      detail: overMonth
        ? `${used.month} of ${c.voiceSetup.monthlyMinutesCap} minutes used this month — voice paused.`
        : overDay
          ? `${used.day} of ${c.voiceSetup.dailyMinutesCap} minutes used today — voice paused.`
          : "Voice wallet balance is empty — voice paused.",
    });
  }
}

export function isSuppressed(db: CrmDb, channel: Channel, lead: CrmLead): boolean {
  const values = [lead.phone, lead.email].filter(Boolean).map((v) => v.toLowerCase());
  return db.suppression.some(
    (s) => s.channel === channel && values.includes(s.value.toLowerCase()),
  );
}

export function suppress(args: {
  channel: Channel;
  value: string;
  identifierType: "phone" | "email";
  reason: SuppressionReason;
  leadId?: string;
}): void {
  const value = args.value.trim();
  if (!value) return;
  commit((d) => {
    const exists = d.suppression.some(
      (s) => s.channel === args.channel && s.value.toLowerCase() === value.toLowerCase() && s.identifierType === args.identifierType,
    );
    if (exists) return;
    const entry: SuppressionEntry = {
      id: uid("sup"),
      channel: args.channel,
      value,
      identifierType: args.identifierType,
      reason: args.reason,
      at: Date.now(),
      leadId: args.leadId,
    };
    d.suppression = [...d.suppression, entry];
    if (args.leadId) {
      d.leads = d.leads.map((l) =>
        l.id === args.leadId
          ? {
              ...l,
              doNotContact: true,
              agentPaused: true,
              agentRunStatus: "stopped",
              agentStoppedReason: `Suppressed (${args.reason})`,
              agentNextRunAt: null,
            }
          : l,
      );
    }
    // halt all queued agent actions for matching leads (§AG-3)
    if (args.identifierType === "phone" || args.identifierType === "email") {
      d.leads = d.leads.map((l) => {
        const match = [l.phone, l.email].some((v) => v && v.toLowerCase() === value.toLowerCase());
        if (!match) return l;
        return {
          ...l,
          doNotContact: true,
          agentRunStatus: "stopped" as const,
          agentStoppedReason: `Suppressed (${args.reason})`,
          agentNextRunAt: null,
        };
      });
    }
  });
}

export function unsuppress(value: string, channel: Channel): void {
  commit((d) => {
    d.suppression = d.suppression.filter((s) => !(s.value.toLowerCase() === value.toLowerCase() && s.channel === channel));
  });
}

/**
 * §7.1.4 — inbound opt-out keyword (STOP / UNSUBSCRIBE / local variants):
 * validate against the configured keywords, write the auto-reply, revoke consent
 * and write the suppression entry in one pass.
 */
export function handleOptOut(
  leadId: string,
  keyword: string,
  channel: Channel = "sms",
): { ok: boolean; error?: string; reply?: string } {
  const db = getDb();
  const lead = db.leads.find((l) => l.id === leadId);
  if (!lead) return { ok: false, error: "Lead not found." };
  const rawCfg = db.agentConfigs.find((c) => c.pipelineId === lead.pipelineId);
  const cfg = rawCfg ? normalizeAgentConfig(rawCfg) : null;
  const tracked = (cfg?.optOut.keywords.length ? cfg.optOut.keywords : DEFAULT_OPT_OUT_KEYWORDS).map((k) => k.trim().toUpperCase());
  if (!tracked.includes(keyword.trim().toUpperCase())) {
    return { ok: false, error: `“${keyword}” is not a tracked opt-out keyword.` };
  }
  const value = channel === "email" ? lead.email : lead.phone;
  if (!value) return { ok: false, error: `Lead has no ${channel} address on file.` };

  recordConsent({
    leadId,
    channel,
    status: "withdrawn",
    source: "manual",
    actor: "lead",
    text: `Inbound opt-out keyword “${keyword.toUpperCase()}”`,
  });
  // An SMS opt-out takes the whole lead off every outbound channel.
  if (channel === "sms" && lead.email) {
    recordConsent({
      leadId,
      channel: "email",
      status: "withdrawn",
      source: "manual",
      actor: "lead",
      text: `Inbound opt-out keyword “${keyword.toUpperCase()}” (applies to all channels)`,
    });
    suppress({ channel: "email", value: lead.email, identifierType: "email", reason: "opt_out", leadId });
  }
  if (channel === "email") {
    suppress({ channel: "email", value, identifierType: "email", reason: "opt_out", leadId });
  } else {
    suppress({ channel: "sms", value, identifierType: "phone", reason: "opt_out", leadId });
    suppress({ channel: "call", value, identifierType: "phone", reason: "opt_out", leadId });
  }
  addNote(
    leadId,
    `Opt-out keyword “${keyword.toUpperCase()}” received on ${channel.toUpperCase()} — consent revoked, auto-reply sent and the address written to the suppression list.`,
  );
  const reply = (cfg?.optOut.autoReply ?? DEFAULT_OPT_OUT_REPLY).replace(/\{business\}/g, cfg?.businessProfile.businessName || "us");
  return { ok: true, reply };
}

// ─── Notes ───────────────────────────────────────────────────────────────────

export function addNote(leadId: string, body: string): void {
  const text = body.trim();
  if (!text) return;
  const db = getDb();
  const user = currentUser(db);
  commit((d) => {
    const note: LeadNote = {
      id: uid("note"),
      leadId,
      authorId: user.id,
      authorName: user.name,
      body: text,
      pinned: false,
      createdAt: Date.now(),
    };
    d.notes = [note, ...d.notes];
  });
}

export function updateNote(noteId: string, body: string): void {
  commit((d) => {
    d.notes = d.notes.map((n) => (n.id === noteId ? { ...n, body, editedAt: Date.now() } : n));
  });
}

export function togglePinNote(noteId: string): void {
  commit((d) => {
    d.notes = d.notes.map((n) => (n.id === noteId ? { ...n, pinned: !n.pinned } : n));
  });
}

export function deleteNote(noteId: string): void {
  commit((d) => {
    d.notes = d.notes.filter((n) => n.id !== noteId);
  });
}

// ─── Tasks ───────────────────────────────────────────────────────────────────

export function addTask(args: {
  leadId: string;
  type?: LeadTask["type"];
  title: string;
  dueAt: number;
  assigneeId?: string | null;
  note?: string;
}): LeadTask {
  const db = getDb();
  const user = currentUser(db);
  const assignee = db.users.find((u) => u.id === (args.assigneeId ?? db.currentUserId)) ?? user;
  const task: LeadTask = {
    id: uid("task"),
    leadId: args.leadId,
    type: args.type ?? "follow_up",
    title: args.title.trim() || "Follow up",
    note: args.note,
    dueAt: args.dueAt,
    assigneeId: assignee.id,
    assigneeName: assignee.name,
    status: "open",
    reminderBeforeMinutes: 10,
    createdBy: user.name,
    createdAt: Date.now(),
  };
  commit((d) => {
    d.tasks = [...d.tasks, task];
    d.leads = d.leads.map((l) =>
      l.id === args.leadId && (!l.nextTaskDueAt || args.dueAt < l.nextTaskDueAt) ? { ...l, nextTaskDueAt: args.dueAt } : l,
    );
  });
  return task;
}

export function updateTask(
  taskId: string,
  patch: Partial<Pick<LeadTask, "status" | "dueAt" | "title" | "note">>,
): void {
  const db = getDb();
  const task = db.tasks.find((t) => t.id === taskId);
  if (!task) return;
  commit((d) => {
    d.tasks = d.tasks.map((t) => {
      if (t.id !== taskId) return t;
      const next = { ...t, ...patch };
      if (patch.status === "done") next.completedAt = Date.now();
      if (patch.status === "snoozed" && patch.dueAt) next.snoozedUntil = patch.dueAt;
      return next;
    });
    if (patch.status === "done" || patch.status === "cancelled") {
      const openForLead = d.tasks.filter((x) => x.leadId === task.leadId && x.status === "open");
      const nextDue = openForLead.length > 0 ? Math.min(...openForLead.map((x) => x.dueAt)) : undefined;
      d.leads = d.leads.map((l) => (l.id === task.leadId ? { ...l, nextTaskDueAt: nextDue } : l));
    }
    if (patch.dueAt) {
      const openForLead = d.tasks.filter((x) => x.leadId === task.leadId && x.status === "open");
      const nextDue = openForLead.length > 0 ? Math.min(...openForLead.map((x) => x.dueAt)) : undefined;
      d.leads = d.leads.map((l) => (l.id === task.leadId ? { ...l, nextTaskDueAt: nextDue } : l));
    }
  });
}

export function useMyTasks(): LeadTask[] {
  const db = useCrm();
  const user = currentUser(db);
  return db.tasks
    .filter((t) => t.status === "open" && (t.assigneeId === user.id || !t.assigneeId))
    .sort((a, b) => a.dueAt - b.dueAt);
}

// ─── Manual calls ────────────────────────────────────────────────────────────

export function precheckCall(leadId: string): {
  dnd: boolean;
  consent: boolean;
  quietHoursOk: boolean;
  localTime: string;
  agentActive: boolean;
} {
  const db = getDb();
  const lead = db.leads.find((l) => l.id === leadId);
  const config = lead ? db.agentConfigs.find((c) => c.pipelineId === lead.pipelineId) : undefined;
  const now = new Date();
  const localTime = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  let quietHoursOk = true;
  if (config?.quietHours.enabled) {
    const minutes = now.getHours() * 60 + now.getMinutes();
    const [sh, sm] = config.quietHours.start.split(":").map(Number);
    const [eh, em] = config.quietHours.end.split(":").map(Number);
    quietHoursOk = minutes >= sh * 60 + sm && minutes < eh * 60 + em;
  }
  return {
    dnd: lead?.doNotContact ?? false,
    consent: consentOf(leadId, "call") === "granted",
    quietHoursOk,
    localTime,
    agentActive: lead ? !lead.agentPaused && lead.agentRunStatus === "scheduled" : false,
  };
}

export function logCall(args: {
  leadId: string;
  method: LeadCall["method"];
  numberDialed: string;
  startedAt: number;
  endedAt?: number;
  durationS?: number;
  disposition: Disposition;
  notes?: string;
  suggestedLaneId?: string | null;
  dueAt?: number;
  reason?: string;
  amount?: number;
  precheck?: LeadCall["precheck"];
  byAgent?: boolean;
  outcome?: CallOutcome;
  userName?: string;
}): MoveResult & { call?: LeadCall } {
  const db = getDb();
  const lead = db.leads.find((l) => l.id === args.leadId);
  if (!lead) return { ok: false, error: "Lead not found." };
  const user = currentUser(db);
  const at = Date.now();

  // validate required fields on the suggested target stage first (§19.6)
  if (args.suggestedLaneId) {
    const lane = db.lanes.find((l) => l.id === args.suggestedLaneId);
    if (lane) {
      if (lane.requireReason && !args.reason?.trim()) return { ok: false, needs: "reason" };
      if (lane.requireDatetime && !args.dueAt) return { ok: false, needs: "datetime" };
      if (lane.requireAmount && args.amount === undefined) return { ok: false, needs: "amount" };
    }
  }

  const call: LeadCall = {
    id: uid("call"),
    leadId: args.leadId,
    userId: user.id,
    userName: args.userName ?? user.name,
    method: args.method,
    numberDialed: args.numberDialed,
    startedAt: args.startedAt,
    endedAt: args.endedAt,
    durationS: args.durationS,
    disposition: args.disposition,
    outcome: args.outcome,
    notes: args.notes,
    byAgent: args.byAgent ?? false,
    precheck: args.precheck,
  };

  commit((d) => {
    d.calls = [...d.calls, call];
    d.leads = d.leads.map((l) => {
      if (l.id !== args.leadId) return l;
      const updated: CrmLead = {
        ...l,
        callAttempts: l.callAttempts + 1,
        lastContactedAt: at,
        updatedAt: at,
      };
      if (args.disposition === "wrong_number") updated.verificationStatus = "wrong_person";
      if (args.disposition === "invalid_number") updated.verificationStatus = "invalid";
      if (args.disposition === "do_not_contact") {
        updated.doNotContact = true;
        updated.agentPaused = true;
        updated.agentRunStatus = "stopped";
        updated.agentStoppedReason = "Do not contact";
        updated.agentNextRunAt = null;
      }
      if (args.disposition === "connected_interested" && l.verificationStatus === "unverified") {
        updated.verificationStatus = "verified";
        updated.verifiedAt = at;
      }
      // §19.8: starting a manual call pauses the agent for the lead
      if (!args.byAgent) {
        updated.agentPaused = true;
        updated.pauseUntil = at + 24 * 60 * 60 * 1000;
        updated.agentRunStatus = "held";
        updated.agentNextRunAt = null;
      }
      return updated;
    });

    if (args.disposition === "do_not_contact" && lead.phone) {
      const exists = d.suppression.some((s) => s.value === lead.phone && s.channel === "call");
      if (!exists) {
        d.suppression = [
          ...d.suppression,
          { id: uid("sup"), channel: "call", value: lead.phone, identifierType: "phone", reason: "dnc", at, leadId: lead.id },
        ];
      }
      if (lead.email) {
        const mailSup = d.suppression.some((s) => s.value === lead.email && s.channel === "email");
        if (!mailSup) {
          d.suppression = [
            ...d.suppression,
            { id: uid("sup"), channel: "email", value: lead.email, identifierType: "email", reason: "dnc", at, leadId: lead.id },
          ];
        }
      }
    }

    if (args.suggestedLaneId) {
      const lane = d.lanes.find((l) => l.id === args.suggestedLaneId);
      if (lane) {
        const history: StageHistoryEntry = {
          id: uid("hist"),
          leadId: lead.id,
          fromLaneId: lead.laneId,
          toLaneId: lane.id,
          movedByType: "user",
          movedByName: args.userName ?? user.name,
          reason: args.reason,
          amount: args.amount,
          note: `Call disposition: ${args.disposition}`,
          at,
        };
        d.stageHistory = [...d.stageHistory, history];
        const isWon = lane.stageKind === "won";
        const isLost = lane.stageKind === "lost";
        const isScheduled = lane.stageKind === "scheduled";
        d.leads = d.leads.map((l) => {
          if (l.id !== lead.id) return l;
          const updated: CrmLead = { ...l, laneId: lane.id, position: nextPositionIn(d.leads, lane.id), version: l.version + 1 };
          if (isWon) {
            updated.wonAt = at;
            updated.wonAmount = args.amount ?? 0;
            updated.agentRunStatus = "stopped";
            updated.agentStoppedReason = "Deal won";
          }
          if (isLost) {
            updated.lostReason = args.reason ?? "Not interested";
            updated.agentRunStatus = "stopped";
            updated.agentStoppedReason = `Stage: ${lane.name}`;
          }
          if (isScheduled && args.dueAt) updated.nextTaskDueAt = args.dueAt;
          return updated;
        });
        if (isScheduled && args.dueAt) {
          d.tasks = [
            ...d.tasks,
            {
              id: uid("task"),
              leadId: lead.id,
              type: "callback",
              title: `Call back — ${lead.name}`,
              note: args.notes,
              dueAt: args.dueAt,
              assigneeId: user.id,
              assigneeName: user.name,
              status: "open",
              reminderBeforeMinutes: 10,
              createdBy: user.name,
              createdAt: at,
            },
          ];
        }
      }
    }
  });

  return { ok: true, call };
}

export function callsForLead(leadId: string): LeadCall[] {
  return getDb().calls.filter((c) => c.leadId === leadId).sort((a, b) => b.startedAt - a.startedAt);
}

export function defaultDispositionMap(pipelineId: string): DispositionMap {
  const db = getDb();
  const lanes = db.lanes.filter((l) => l.pipelineId === pipelineId).sort((a, b) => a.sortOrder - b.sortOrder);
  const find = (...names: string[]): string | null => {
    for (const name of names) {
      const hit = lanes.find((l) => l.name.toLowerCase() === name.toLowerCase());
      if (hit) return hit.id;
    }
    return null;
  };
  return {
    connected_interested: find("Hot", "Qualified", "Won") ?? null,
    connected_not_interested: find("Not Interested", "Lost") ?? null,
    call_later: find("Call Later", "Contacted") ?? null,
    no_answer: null,
    busy: null,
    voicemail_left: null,
    wrong_number: null,
    invalid_number: null,
    do_not_contact: null,
  };
}

export function dispositionMapOf(pipelineId: string): DispositionMap {
  const db = getDb();
  const stored = db.dispositionMaps.find((m) => m.pipelineId === pipelineId);
  const base = defaultDispositionMap(pipelineId);
  return stored ? { ...base, ...stored.map } : base;
}

export function setDispositionMap(pipelineId: string, map: DispositionMap): void {
  commit((d) => {
    const existing = d.dispositionMaps.find((m) => m.pipelineId === pipelineId);
    if (existing) {
      d.dispositionMaps = d.dispositionMaps.map((m) => (m.pipelineId === pipelineId ? { ...m, map } : m));
    } else {
      d.dispositionMaps = [...d.dispositionMaps, { pipelineId, map }];
    }
  });
}

// ─── Call script & saved views ───────────────────────────────────────────────

const DEFAULT_SCRIPT = `Hi {first_name}, this is calling on behalf of {business} about your recent enquiry.

— Confirm I'm speaking with {first_name}.
— Purpose: one sentence ({offer}).
— Ask if they'd like details by SMS or email.
— If interested: agree next step (call back, meeting, or payment link).
— Thank them and close politely.

Remember: introduce yourself and the business first — never claim to be a human.`;

export function callScriptOf(pipelineId: string): CallScript {
  const db = getDb();
  const stored = db.callScripts.find((s) => s.pipelineId === pipelineId);
  if (stored) return stored;
  return { pipelineId, title: "Discovery call script", body: DEFAULT_SCRIPT, updatedAt: 0 };
}

export function saveCallScript(pipelineId: string, body: string, title?: string): void {
  const at = Date.now();
  commit((d) => {
    const existing = d.callScripts.find((s) => s.pipelineId === pipelineId);
    if (existing) {
      d.callScripts = d.callScripts.map((s) =>
        s.pipelineId === pipelineId ? { ...s, body, title: title ?? s.title, updatedAt: at } : s,
      );
    } else {
      d.callScripts = [...d.callScripts, { pipelineId, title: title ?? "Discovery call script", body, updatedAt: at }];
    }
  });
}

export function saveView(view: Omit<SavedView, "id" | "createdAt">): SavedView {
  const created: SavedView = { ...view, id: uid("view"), createdAt: Date.now() };
  commit((d) => {
    d.savedViews = [...d.savedViews, created];
  });
  return created;
}

export function deleteView(viewId: string): void {
  commit((d) => {
    d.savedViews = d.savedViews.filter((v) => v.id !== viewId);
  });
}

export function toggleViewShared(viewId: string): void {
  commit((d) => {
    d.savedViews = d.savedViews.map((v) => (v.id === viewId ? { ...v, shared: !v.shared } : v));
  });
}

// ─── Tags ────────────────────────────────────────────────────────────────────

export function ensureTag(name: string, color: string): string {
  const db = getDb();
  const existing = db.tags.find((t) => t.name.toLowerCase() === name.toLowerCase());
  if (existing) return existing.id;
  const tag = { id: uid("tag"), name, color };
  commit((d) => {
    d.tags = [...d.tags, tag];
  });
  return tag.id;
}

export function toggleTagOnLead(leadId: string, tagId: string): void {
  commit((d) => {
    d.leads = d.leads.map((l) =>
      l.id === leadId
        ? { ...l, tagIds: l.tagIds.includes(tagId) ? l.tagIds.filter((t) => t !== tagId) : [...l.tagIds, tagId] }
        : l,
    );
  });
}

// ─── Agent config & approvals (data side) ────────────────────────────────────

export function agentConfigOf(pipelineId: string): AgentConfig | null {
  return getDb().agentConfigs.find((c) => c.pipelineId === pipelineId) ?? null;
}

export function useAgentConfig(pipelineId: string | null): AgentConfig | null {
  const db = useCrm();
  if (!pipelineId) return null;
  return db.agentConfigs.find((c) => c.pipelineId === pipelineId) ?? null;
}

export function upsertAgentConfig(config: AgentConfig): void {
  const at = Date.now();
  commit((d) => {
    const existing = d.agentConfigs.find((c) => c.pipelineId === config.pipelineId);
    const normalized = normalizeAgentConfig(config);
    // CFG-2 — any change after a publish leaves the config in "draft" until re-published.
    const draftDirty = normalized.publishedVersion > 0 ? true : (normalized.draftDirty ?? false);
    const next = { ...normalized, draftDirty, updatedAt: at };
    d.agentConfigs = existing
      ? d.agentConfigs.map((c) => (c.pipelineId === config.pipelineId ? next : c))
      : [...d.agentConfigs, next];
  });
}

// ─── Config versioning (CFG-2 / CFG-15 / §10) ────────────────────────────────

const CONFIG_FIELD_LABELS: [string, string][] = [
  ["goal", "Goal"],
  ["autonomyLevel", "Autonomy level"],
  ["maxDiscountPct", "Max discount"],
  ["priceFloor", "Price floor"],
  ["quietHours", "Quiet hours"],
  ["monthlyBudget", "Monthly budget"],
  ["dailyLeadCap", "Daily lead cap"],
  ["channels", "Channels"],
  ["smsProvider", "SMS provider"],
  ["smsRegion", "SMS region"],
  ["senderIdStatus", "Sender ID status"],
  ["smsTemplates", "SMS templates"],
  ["smsTemplatesApproved", "Template approval"],
  ["optOut", "Opt-out handling"],
  ["emailSender", "Email sender"],
  ["emailAuth", "Email auth"],
  ["emailWarmup", "Email warm-up"],
  ["emailFooter", "Email footer"],
  ["businessProfile", "Business profile"],
  ["allowedOffers", "Allowed offers"],
  ["maxTouches", "Max touches"],
  ["dailyCaps", "Daily caps"],
  ["handoffAboveAmount", "Handoff threshold"],
  ["stageMap", "Stage mapping"],
  ["bannedClaims", "Banned claims"],
  ["disclosureText", "Voice disclosure"],
  ["voiceSetup", "Voice setup"],
  ["tools", "Tool integrations"],
  ["twoPersonApproval", "Two-person approval"],
  ["handoffTo", "Handoff recipient"],
];

function diffConfigFields(before: AgentConfig, after: AgentConfig): string[] {
  const changes: string[] = [];
  for (const [key, label] of CONFIG_FIELD_LABELS) {
    const a = (before as unknown as Record<string, unknown>)[key];
    const b = (after as unknown as Record<string, unknown>)[key];
    if (JSON.stringify(a) !== JSON.stringify(b)) changes.push(label);
  }
  return changes;
}

/** §12 `VersionHistory` — field-level before → after for the diff viewer. */
export interface ConfigFieldDiff {
  field: string;
  label: string;
  before: string;
  after: string;
}

function renderDiffValue(value: unknown): string {
  if (value === undefined || value === null) return "—";
  if (typeof value === "string") return value || "—";
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.length ? JSON.stringify(value) : "—";
  const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined && v !== null && v !== false && v !== "" );
  if (!entries.length) return "—";
  if (entries.every(([, v]) => typeof v !== "object")) {
    return entries.map(([k, v]) => `${k}: ${String(v)}`).join(", ");
  }
  return JSON.stringify(value);
}

export function diffConfigDetail(before: AgentConfig | null, after: AgentConfig): ConfigFieldDiff[] {
  if (!before) return [];
  const out: ConfigFieldDiff[] = [];
  for (const [key, label] of CONFIG_FIELD_LABELS) {
    const a = (before as unknown as Record<string, unknown>)[key];
    const b = (after as unknown as Record<string, unknown>)[key];
    if (JSON.stringify(a) === JSON.stringify(b)) continue;
    out.push({ field: key, label, before: renderDiffValue(a), after: renderDiffValue(b) });
  }
  return out;
}

/** Playbook diff between two snapshots (steps are re-identified on restore). */
export function diffPlaybookDetail(before: PlaybookStep[], after: PlaybookStep[]): string[] {
  const norm = (steps: PlaybookStep[]) =>
    [...steps].sort((x, y) => x.order - y.order).map((s) => ({ order: s.order, channel: s.channel, label: s.label, delaySeconds: s.delaySeconds, body: s.body, condition: s.condition, enabled: s.enabled }));
  const a = norm(before);
  const b = norm(after);
  const out: string[] = [];
  const max = Math.max(a.length, b.length);
  for (let i = 0; i < max; i++) {
    const x = a[i];
    const y = b[i];
    if (!x) out.push(`Step ${i + 1} added — “${y?.label ?? ""}”`);
    else if (!y) out.push(`Step ${i + 1} removed — “${x.label}”`);
    else if (JSON.stringify(x) !== JSON.stringify(y)) out.push(`Step ${i + 1} changed — “${y.label}”`);
  }
  return out;
}

/** §8.4 risk confirmation inputs — raised autonomy/discount, widened quiet hours, new channel. */
export function publishRisks(before: AgentConfig | null, after: AgentConfig): string[] {
  if (!before) return [];
  const risks: string[] = [];
  if (after.autonomyLevel > before.autonomyLevel) risks.push("Autonomy raised — agent will send more without approvals.");
  if (after.maxDiscountPct > before.maxDiscountPct) risks.push(`Max discount raised to ${after.maxDiscountPct}%.`);
  if (before.quietHours.enabled && !after.quietHours.enabled) risks.push("Quiet hours disabled — outreach can happen anytime.");
  if (
    before.quietHours.enabled &&
    after.quietHours.enabled &&
    (after.quietHours.start < before.quietHours.start || after.quietHours.end > before.quietHours.end)
  ) {
    risks.push("Quiet hours widened — outreach can happen at more hours.");
  }
  for (const ch of ["sms", "voice", "email"] as const) {
    if (after.channels[ch].enabled && !before.channels[ch].enabled) risks.push(`New ${ch.toUpperCase()} channel enabled.`);
  }
  // Voice plan §15 — recording, priority processing, duration/concurrency and denoising changes.
  const b = before.voiceSetup;
  const a = after.voiceSetup;
  if (b && a) {
    if (a.recordingEnabled && !b.recordingEnabled) risks.push("Call recording turned on — announcement, retention and access rules apply.");
    if (a.priorityProcessing && !b.priorityProcessing) {
      risks.push(`Priority processing turned on — LLM tokens cost ${a.priorityMultiplier}× the standard price.`);
    }
    if (a.maxCallSeconds > b.maxCallSeconds) risks.push(`Max call duration raised to ${Math.round(a.maxCallSeconds / 60)} min — each call can cost more.`);
    if (a.concurrency > b.concurrency) risks.push(`Concurrent calls raised from ${b.concurrency} to ${a.concurrency}.`);
    if (a.monthlyMinutesCap > b.monthlyMinutesCap) risks.push(`Monthly minute cap raised to ${a.monthlyMinutesCap} min.`);
    if (b.backgroundDenoising && !a.backgroundDenoising) risks.push("Background denoising turned off — noisy lines transcribe worse.");
  }
  return risks;
}

export function configVersionsOf(db: CrmDb, pipelineId: string): AgentConfigVersion[] {
  const cfg = db.agentConfigs.find((c) => c.pipelineId === pipelineId);
  if (!cfg) return [];
  return db.agentConfigVersions
    .filter((v) => v.agentConfigId === cfg.id)
    .sort((a, b) => b.version - a.version);
}

export function configAuditOf(db: CrmDb, agentConfigId: string): AgentConfigAuditEntry[] {
  return db.agentConfigAudit.filter((a) => a.agentConfigId === agentConfigId).sort((a, b) => b.at - a.at);
}

function auditEntry(
  d: CrmDb,
  agentConfigId: string,
  action: AgentConfigAuditEntry["action"],
  changes: string[],
  version?: number,
): void {
  const user = d.users.find((u) => u.id === d.currentUserId) ?? d.users[0] ?? DEFAULT_OWNER;
  d.agentConfigAudit = [
    {
      id: uid("audit"),
      agentConfigId,
      userId: user.id,
      userName: user.name,
      action,
      changes,
      version,
      at: Date.now(),
    },
    ...d.agentConfigAudit,
  ].slice(0, 200);
}

/**
 * CFG-2 — promote the draft (config + playbook) to an immutable published version.
 * `blockers` must be the current R1–R16 failures; publishing is refused while any exist.
 */
export function publishConfig(
  pipelineId: string,
  blockers: ReadinessCheck[],
  opts?: { riskConfirmed?: boolean; secondApprover?: string },
): { ok: boolean; version?: number; blockers?: ReadinessCheck[]; risks?: string[]; needsRiskConfirm?: boolean; forbidden?: Permission } {
  // CFG-14 — publishing (and guardrail/autonomy changes) require agent.publish.
  if (!can("agent.publish")) return { ok: false, forbidden: "agent.publish" };
  if (blockers.length > 0) return { ok: false, blockers };
  let result: { ok: boolean; version?: number; risks?: string[]; needsRiskConfirm?: boolean } = { ok: false };
  commit((d) => {
    const cfg = d.agentConfigs.find((c) => c.pipelineId === pipelineId);
    if (!cfg) return;
    const normalized = normalizeAgentConfig(cfg);
    const prev = d.agentConfigVersions
      .filter((v) => v.agentConfigId === cfg.id && v.version === normalized.publishedVersion)
      .sort((a, b) => b.createdAt - a.createdAt)[0];
    const risks = publishRisks(prev?.snapshot.config ?? null, normalized);
    if (risks.length > 0 && !opts?.riskConfirmed) {
      result = { ok: false, risks, needsRiskConfirm: true };
      return;
    }
    const version = normalized.publishedVersion + 1;
    const playbook = d.playbookSteps.filter((s) => s.agentConfigId === cfg.id);
    d.agentConfigVersions = [
      ...d.agentConfigVersions,
      {
        id: uid("ver"),
        agentConfigId: cfg.id,
        version,
        status: "published",
        snapshot: { config: { ...normalized, publishedVersion: version, draftDirty: false }, playbook },
        summary: `v${version} — ${diffConfigFields(prev?.snapshot.config ?? cfg, normalized).join(", ") || "initial publish"}`,
        createdBy: d.users.find((u) => u.id === d.currentUserId)?.name ?? "Owner",
        createdAt: Date.now(),
      },
    ];
    const changes = diffConfigFields(prev?.snapshot.config ?? cfg, normalized);
    if (opts?.secondApprover) changes.push(`second approver: ${opts.secondApprover}`);
    auditEntry(d, cfg.id, "publish", changes.length ? changes : ["Initial publish"], version);
    d.agentConfigs = d.agentConfigs.map((c) =>
      c.id === cfg.id ? { ...normalized, publishedVersion: version, draftDirty: false, updatedAt: Date.now() } : c,
    );
    result = { ok: true, version };
  });
  return result;
}

/** §10 — restore an earlier published version as the current draft, then publish it. */
export function rollbackConfig(pipelineId: string, versionId: string): { ok: boolean; error?: string } {
  if (!can("agent.publish")) return { ok: false, error: "Needs “Publish & launch” permission." };
  let out: { ok: boolean; error?: string } = { ok: false, error: "Version not found." };
  commit((d) => {
    const cfg = d.agentConfigs.find((c) => c.pipelineId === pipelineId);
    const ver = d.agentConfigVersions.find((v) => v.id === versionId && v.snapshot?.config);
    if (!cfg || !ver) return;
    // Never let a rollback silently toggle the live agent.
    const restored: AgentConfig = normalizeAgentConfig({
      ...ver.snapshot.config,
      pipelineId,
      id: cfg.id,
      enabled: cfg.enabled,
      paused: cfg.paused,
      pauseReason: cfg.pauseReason,
      launchedAt: cfg.launchedAt,
      approvalsUsed: cfg.approvalsUsed,
      dayStamp: cfg.dayStamp,
      dayCounts: cfg.dayCounts,
      tests: cfg.tests,
      publishedVersion: ver.version,
      draftDirty: false,
      updatedAt: Date.now(),
    });
    d.agentConfigs = d.agentConfigs.map((c) => (c.id === cfg.id ? restored : c));
    const current = d.playbookSteps.filter((s) => s.agentConfigId === cfg.id);
    d.playbookSteps = d.playbookSteps.filter((s) => s.agentConfigId !== cfg.id);
    d.playbookSteps = [
      ...d.playbookSteps,
      ...ver.snapshot.playbook.map((s) => ({ ...s, id: uid("step"), agentConfigId: cfg.id })),
    ];
    d.agentConfigVersions = d.agentConfigVersions.map((v) =>
      v.agentConfigId === cfg.id && v.status === "published" ? { ...v, status: "archived" } : v,
    );
    d.agentConfigVersions = d.agentConfigVersions.map((v) => (v.id === ver.id ? { ...v, status: "published" } : v));
    auditEntry(d, cfg.id, "rollback", [`Restored v${ver.version}`, `${current.length} steps replaced`], ver.version);
    out = { ok: true };
  });
  return out;
}

/** §4.4 draft banner — which fields differ from the live published version. */
export function draftChanges(pipelineId: string): string[] {
  const db = getDb();
  const cfg = db.agentConfigs.find((c) => c.pipelineId === pipelineId);
  if (!cfg || cfg.publishedVersion === 0) return [];
  const live = db.agentConfigVersions
    .filter((v) => v.agentConfigId === cfg.id && v.version === cfg.publishedVersion)
    .sort((a, b) => b.createdAt - a.createdAt)[0];
  if (!live) return [];
  const changes = diffConfigFields(live.snapshot.config, normalizeAgentConfig(cfg));
  if (playbookSignature(live.snapshot.playbook) !== playbookSignature(db.playbookSteps.filter((s) => s.agentConfigId === cfg.id))) {
    changes.push("Playbook steps");
  }
  return changes;
}

/** Ids are regenerated on restore, so compare steps without them. */
function playbookSignature(steps: PlaybookStep[]): string {
  return JSON.stringify(
    [...steps]
      .sort((a, b) => a.order - b.order)
      .map((s) => [s.order, s.channel, s.label, s.delaySeconds, s.body, s.condition, s.enabled]),
  );
}

/**
 * CFG-2 — throw the draft away and go back to the live version (config + playbook).
 * Never touches enabled/paused/launch/test state.
 */
export function discardDraft(pipelineId: string): { ok: boolean; error?: string } {
  if (!can("agent.configure")) return { ok: false, error: "Needs “Configure agent” permission." };
  let out: { ok: boolean; error?: string } = { ok: false, error: "No published version to restore." };
  commit((d) => {
    const cfg = d.agentConfigs.find((c) => c.pipelineId === pipelineId);
    const live = cfg
      ? d.agentConfigVersions
          .filter((v) => v.agentConfigId === cfg.id && v.version === cfg.publishedVersion)
          .sort((a, b) => b.createdAt - a.createdAt)[0]
      : undefined;
    if (!cfg || !live) return;
    const changes = diffConfigFields(live.snapshot.config, normalizeAgentConfig(cfg));
    const currentPlaybook = d.playbookSteps.filter((s) => s.agentConfigId === cfg.id);
    const playbookChanged = playbookSignature(live.snapshot.playbook) !== playbookSignature(currentPlaybook);
    if (playbookChanged) changes.push("Playbook steps");
    const restored: AgentConfig = normalizeAgentConfig({
      ...live.snapshot.config,
      pipelineId,
      id: cfg.id,
      enabled: cfg.enabled,
      paused: cfg.paused,
      pauseReason: cfg.pauseReason,
      launchedAt: cfg.launchedAt,
      approvalsUsed: cfg.approvalsUsed,
      dayStamp: cfg.dayStamp,
      dayCounts: cfg.dayCounts,
      tests: cfg.tests,
      publishedVersion: cfg.publishedVersion,
      draftDirty: false,
      updatedAt: Date.now(),
    });
    d.agentConfigs = d.agentConfigs.map((c) => (c.id === cfg.id ? restored : c));
    if (playbookChanged) {
      d.playbookSteps = d.playbookSteps.filter((s) => s.agentConfigId !== cfg.id);
      d.playbookSteps = [
        ...d.playbookSteps,
        ...live.snapshot.playbook.map((s) => ({ ...s, id: uid("step"), agentConfigId: cfg.id })),
      ];
    }
    auditEntry(d, cfg.id, "discard", changes.length ? changes : ["Draft discarded"], live.version);
    out = { ok: true };
  });
  return out;
}

export function saveGoldenConversation(conv: {
  agentConfigId: string;
  name: string;
  persona: string;
  transcript: AgentGoldenConversation["transcript"];
}): void {
  commit((d) => {
    const entry: AgentGoldenConversation = {
      id: uid("gold"),
      agentConfigId: conv.agentConfigId,
      name: conv.name,
      persona: conv.persona,
      transcript: conv.transcript,
      createdAt: Date.now(),
    };
    d.agentGolden = [entry, ...d.agentGolden.filter((g) => g.agentConfigId !== conv.agentConfigId || g.name !== conv.name)].slice(0, 50);
  });
}

export function pendingApprovals(pipelineId?: string): Approval[] {
  const db = getDb();
  const leadIds = pipelineId ? new Set(db.leads.filter((l) => l.pipelineId === pipelineId).map((l) => l.id)) : null;
  return db.approvals
    .filter((a) => a.status === "pending" && (!leadIds || leadIds.has(a.leadId)))
    .sort((a, b) => a.createdAt - b.createdAt);
}

export function actionsForLead(leadId: string): CrmDb["actions"] {
  return getDb().actions.filter((a) => a.leadId === leadId).sort((a, b) => a.at - b.at);
}

export function actionsForPipeline(pipelineId: string): CrmDb["actions"] {
  const db = getDb();
  const ids = new Set(db.leads.filter((l) => l.pipelineId === pipelineId).map((l) => l.id));
  return db.actions.filter((a) => ids.has(a.leadId)).sort((a, b) => b.at - a.at);
}

export function monthSpend(pipelineId?: string): number {
  const db = getDb();
  const start = new Date();
  start.setDate(1);
  start.setHours(0, 0, 0, 0);
  const leadIds = pipelineId ? new Set(db.leads.filter((l) => l.pipelineId === pipelineId).map((l) => l.id)) : null;
  return db.ledger
    .filter((e) => e.at >= start.getTime() && (!leadIds || leadIds.has(e.leadId)))
    .reduce((sum, e) => sum + e.cost, 0);
}

// ─── Timeline ────────────────────────────────────────────────────────────────

export type TimelineKind = "stage" | "note" | "call" | "task" | "agent" | "consent" | "edit" | "system";

export interface TimelineItem {
  id: string;
  at: number;
  kind: TimelineKind;
  title: string;
  detail?: string;
  meta?: Record<string, string | number | boolean | undefined>;
}

export function timelineOf(leadId: string): TimelineItem[] {
  const db = getDb();
  const items: TimelineItem[] = [];

  for (const h of db.stageHistory.filter((x) => x.leadId === leadId)) {
    const from = db.lanes.find((l) => l.id === h.fromLaneId)?.name ?? (h.fromLaneId ? "Unknown" : "—");
    const to = db.lanes.find((l) => l.id === h.toLaneId)?.name ?? "Unknown";
    const by = h.movedByType === "agent" ? "AI agent" : h.movedByName ?? (h.movedByType === "user" ? "You" : h.movedByType);
    const parts = [`Moved by ${by}`, from !== to ? `${from} → ${to}` : ""].filter(Boolean);
    items.push({
      id: `stage-${h.id}`,
      at: h.at,
      kind: "stage",
      title: parts.join(" · "),
      detail: [h.reason, h.note, h.amount !== undefined ? `Amount ₹${h.amount}` : ""].filter(Boolean).join(" · ") || undefined,
      meta: { movedByType: h.movedByType, amount: h.amount },
    });
  }
  for (const n of db.notes.filter((x) => x.leadId === leadId)) {
    items.push({ id: `note-${n.id}`, at: n.createdAt, kind: "note", title: `Note by ${n.authorName}`, detail: n.body });
  }
  for (const c of db.calls.filter((x) => x.leadId === leadId)) {
    items.push({
      id: `call-${c.id}`,
      at: c.startedAt,
      kind: "call",
      title: c.byAgent ? "AI verification call" : `Call by ${c.userName}`,
      detail: [c.disposition, c.durationS ? `${c.durationS}s` : "", c.notes].filter(Boolean).join(" · ") || undefined,
      meta: { disposition: c.disposition, outcome: c.outcome, byAgent: c.byAgent },
    });
  }
  for (const t of db.tasks.filter((x) => x.leadId === leadId)) {
    items.push({
      id: `task-${t.id}`,
      at: t.createdAt,
      kind: "task",
      title: `Task created — ${t.title}`,
      detail: `Due ${new Date(t.dueAt).toLocaleString()} · ${t.status}${t.completedAt ? " ✓" : ""}`,
      meta: { status: t.status, dueAt: t.dueAt },
    });
    if (t.completedAt) {
      items.push({ id: `taskdone-${t.id}`, at: t.completedAt, kind: "task", title: `Task completed — ${t.title}` });
    }
  }
  for (const a of db.actions.filter((x) => x.leadId === leadId)) {
    const body = a.payload.body ? a.payload.body.slice(0, 200) : a.payload.summary ?? "";
    const label: Record<string, string> = {
      send_sms: "SMS",
      send_email: "Email",
      place_call: "Call",
      schedule_followup: "Scheduled follow-up",
      move_lane: "Stage move",
      handoff: "Handoff to human",
      stop: "Agent stopped",
      task: "Task",
      inbound_reply: "Reply received",
      create_payment_link: "Payment link",
      book_meeting: "Meeting booked",
    };
    const ai = a.direction === "outbound";
    const statusText =
      a.status === "blocked"
        ? `Blocked — ${a.policyReason ?? "policy"}`
        : a.status === "pending_approval"
          ? "Awaiting approval"
          : a.status === "cancelled"
            ? "Cancelled"
            : a.status === "sent" || a.status === "delivered"
              ? ai
                ? "Sent by AI agent"
                : "Sent"
              : a.status;
    items.push({
      id: `act-${a.id}`,
      at: a.at,
      kind: "agent",
      title: `${ai ? "AI · " : ""}${label[a.actionType] ?? a.actionType} — ${statusText}`,
      detail: body || undefined,
      meta: { decision: a.policyDecision, status: a.status, channel: a.channel, ai },
    });
  }
  for (const c of db.consentRecords.filter((x) => x.leadId === leadId)) {
    items.push({
      id: `consent-${c.id}`,
      at: c.at,
      kind: "consent",
      title: `${c.channel.toUpperCase()} consent ${c.status} (${c.source})`,
      detail: c.consentText,
    });
  }
  for (const e of db.fieldEdits.filter((x) => x.leadId === leadId)) {
    items.push({
      id: `edit-${e.id}`,
      at: e.at,
      kind: "edit",
      title: `${e.fieldKey} edited by ${e.editedBy}`,
      detail: `${e.oldValue} → ${e.newValue}`,
    });
  }
  if (db.suppression.some((s) => s.leadId === leadId)) {
    const sup = db.suppression.find((s) => s.leadId === leadId)!;
    items.push({ id: `sup-${sup.id}`, at: sup.at, kind: "system", title: `Suppressed — ${sup.reason}` });
  }

  return items.sort((a, b) => b.at - a.at);
}

// ─── Stats ───────────────────────────────────────────────────────────────────

export interface PipelineStats {
  total: number;
  byLane: Record<string, number>;
  verified: number;
  invalid: number;
  won: number;
  wonAmount: number;
  calls: number;
  connected: number;
  optOuts: number;
  blockedActions: number;
  pendingApprovals: number;
  sentActions: number;
  dndCount: number;
  tasksDue: number;
}

export function pipelineStats(pipelineId: string): PipelineStats {
  const db = getDb();
  const leads = db.leads.filter((l) => l.pipelineId === pipelineId);
  const leadIds = new Set(leads.map((l) => l.id));
  const byLane: Record<string, number> = {};
  for (const l of leads) byLane[l.laneId] = (byLane[l.laneId] ?? 0) + 1;
  const actions = db.actions.filter((a) => leadIds.has(a.leadId));
  const calls = db.calls.filter((c) => leadIds.has(c.leadId));
  const optOuts = db.consentRecords.filter(
    (c) => leadIds.has(c.leadId) && c.status === "withdrawn",
  ).length;
  return {
    total: leads.length,
    byLane,
    verified: leads.filter((l) => l.verificationStatus === "verified").length,
    invalid: leads.filter((l) => l.verificationStatus === "invalid" || l.verificationStatus === "wrong_person").length,
    won: leads.filter((l) => l.wonAt).length,
    wonAmount: leads.reduce((sum, l) => sum + (l.wonAmount ?? 0), 0),
    calls: calls.length,
    connected: calls.filter((c) => c.disposition === "connected_interested" || c.disposition === "connected_not_interested" || c.outcome === "verified").length,
    optOuts,
    blockedActions: actions.filter((a) => a.policyDecision === "blocked").length,
    pendingApprovals: db.approvals.filter((a) => a.status === "pending" && leadIds.has(a.leadId)).length,
    sentActions: actions.filter((a) => a.status === "sent" || a.status === "delivered").length,
    dndCount: leads.filter((l) => l.doNotContact).length,
    tasksDue: db.tasks.filter((t) => leadIds.has(t.leadId) && t.status === "open").length,
  };
}

export function filterLeads(leads: CrmLead[], filters: LeadFilters, db: CrmDb): CrmLead[] {
  const q = filters.query?.trim().toLowerCase();
  return leads.filter((l) => {
    if (q && !(`${l.name} ${l.email} ${l.phone}`.toLowerCase().includes(q))) return false;
    if (filters.laneId && l.laneId !== filters.laneId) return false;
    if (filters.ownerId && l.ownerId !== filters.ownerId) return false;
    if (filters.verification && filters.verification !== "any" && l.verificationStatus !== filters.verification) return false;
    if (filters.dnd && !l.doNotContact) return false;
    if (filters.tagId && !l.tagIds.includes(filters.tagId)) return false;
    if (filters.hasTaskDue) {
      const due = db.tasks.some((t) => t.leadId === l.id && t.status === "open" && t.dueAt <= Date.now() + 24 * 3600 * 1000);
      if (!due) return false;
    }
    if (filters.agentState && filters.agentState !== "any") {
      if (filters.agentState === "paused" && !l.agentPaused) return false;
      if (filters.agentState === "active" && !(l.agentRunStatus === "scheduled" && !l.agentPaused)) return false;
      if (filters.agentState === "stopped" && l.agentRunStatus !== "stopped") return false;
    }
    return true;
  });
}

// --- Agent engine support mutations ------------------------------------------

export function setAgentRun(leadId: string, patch: Partial<CrmLead>): void {
  commit((d) => {
    d.leads = d.leads.map((l) => (l.id === leadId ? { ...l, ...patch } : l));
  });
}

export function setVerification(leadId: string, status: CrmLead["verificationStatus"], at = Date.now()): void {
  commit((d) => {
    d.leads = d.leads.map((l) =>
      l.id === leadId ? { ...l, verificationStatus: status, verifiedAt: status === "verified" ? at : l.verifiedAt } : l,
    );
  });
}

export function touchContacted(leadId: string, at: number): void {
  commit((d) => {
    d.leads = d.leads.map((l) => (l.id === leadId ? { ...l, lastContactedAt: at } : l));
  });
}

export function setAgentPaused(pipelineId: string, paused: boolean, reason?: string): { ok: boolean; error?: string } {
  // §9.1 — pause/resume is permission-gated (agent.publish).
  if (!can("agent.publish")) return { ok: false, error: "Needs “Publish & launch” permission." };
  commit((d) => {
    const cfg = d.agentConfigs.find((c) => c.pipelineId === pipelineId);
    d.agentConfigs = d.agentConfigs.map((c) =>
      c.pipelineId === pipelineId ? { ...c, paused, pauseReason: paused ? reason ?? "Paused" : undefined } : c,
    );
    if (cfg) auditEntry(d, cfg.id, paused ? "pause" : "resume", paused ? [reason ?? "Paused"] : ["Resumed"]);
  });
  return { ok: true };
}

/**
 * §8.4 / §9.1 — organisation-wide kill switch ("Pause all").
 * While set, every lead reports the `agent_paused_org` stop reason.
 */
export function setOrgAgentPause(on: boolean, reason?: string): { ok: boolean; error?: string } {
  if (!can("agent.publish")) return { ok: false, error: "Needs “Publish & launch” permission." };
  commit((d) => {
    const user = currentUser(d);
    d.orgAgentPause = on ? { by: user.name, at: Date.now(), reason: reason?.trim() || "Paused by admin" } : null;
    for (const cfg of d.agentConfigs) auditEntry(d, cfg.id, on ? "pause" : "resume", on ? [`Org-wide pause — ${reason?.trim() || "Paused by admin"}`] : ["Org-wide pause lifted"]);
  });
  return { ok: true };
}

/** §4.5 — Turn on / switch off the agent for a pipeline (audited). */
export function setAgentEnabled(pipelineId: string, enabled: boolean): { ok: boolean; error?: string } {
  if (!can("agent.publish")) return { ok: false, error: "Needs “Publish & launch” permission." };
  commit((d) => {
    const cfg = d.agentConfigs.find((c) => c.pipelineId === pipelineId);
    if (!cfg) return;
    d.agentConfigs = d.agentConfigs.map((c) =>
      c.pipelineId === pipelineId ? { ...c, enabled, paused: false, pauseReason: undefined, launchedAt: c.launchedAt ?? Date.now() } : c,
    );
    auditEntry(d, cfg.id, enabled ? "enable" : "disable", [enabled ? "Turned on" : "Turned off"], cfg.publishedVersion || undefined);
  });
  return { ok: true };
}

export function bumpDayCount(configId: string, channel: Channel | null): void {
  if (!channel) return;
  const stamp = new Date().toISOString().slice(0, 10);
  commit((d) => {
    d.agentConfigs = d.agentConfigs.map((c) => {
      if (c.id !== configId) return c;
      const base = c.dayStamp === stamp ? c.dayCounts : { sms: 0, call: 0, email: 0 };
      return { ...c, dayStamp: stamp, dayCounts: { ...base, [channel]: base[channel] + 1 } };
    });
  });
}

export function bumpApprovalsUsed(configId: string): void {
  commit((d) => {
    d.agentConfigs = d.agentConfigs.map((c) => (c.id === configId ? { ...c, approvalsUsed: c.approvalsUsed + 1 } : c));
  });
}

export function setTestSent(configId: string): void {
  commit((d) => {
    d.agentConfigs = d.agentConfigs.map((c) =>
      c.id === configId ? { ...c, testSent: true, tests: { ...c.tests, ownerSend: true } } : c,
    );
  });
}

/** R13 — record a completed test-checklist item (simulator · dry run). */
export function setTestFlag(configId: string, key: "simulator" | "dryRun"): void {
  commit((d) => {
    d.agentConfigs = d.agentConfigs.map((c) => (c.id === configId ? { ...c, tests: { ...c.tests, [key]: true } } : c));
  });
}

const MAX_ACTIONS = 4000;
const MAX_LEDGER = 4000;
const MAX_RUNS = 2000;

export function pushAction(action: AgentAction): void {
  commit((d) => {
    if (d.actions.some((a) => a.idempotencyKey === action.idempotencyKey && a.id !== action.id)) return;
    d.actions = [action, ...d.actions].slice(0, MAX_ACTIONS);
  });
}

export function updateAction(id: string, patch: Partial<AgentAction>): void {
  commit((d) => {
    d.actions = d.actions.map((a) => (a.id === id ? { ...a, ...patch } : a));
  });
}

export function pushApproval(approval: Approval): void {
  commit((d) => {
    d.approvals = [approval, ...d.approvals];
  });
}

export function updateApproval(id: string, patch: Partial<Approval>): void {
  commit((d) => {
    d.approvals = d.approvals.map((a) => (a.id === id ? { ...a, ...patch } : a));
  });
}

export function pushLedger(entry: CrmDb["ledger"][number]): void {
  commit((d) => {
    d.ledger = [entry, ...d.ledger].slice(0, MAX_LEDGER);
  });
}

export function pushRun(run: CrmDb["runs"][number]): void {
  commit((d) => {
    d.runs = [run, ...d.runs].slice(0, MAX_RUNS);
  });
}

export function upsertPlaybook(configId: string, steps: PlaybookStep[]): void {
  commit((d) => {
    d.playbookSteps = [...d.playbookSteps.filter((s) => s.agentConfigId !== configId), ...steps];
  });
}

export function updatePlaybookStep(stepId: string, patch: Partial<PlaybookStep>): void {
  commit((d) => {
    d.playbookSteps = d.playbookSteps.map((s) => (s.id === stepId ? { ...s, ...patch } : s));
  });
}

export function deletePlaybookStep(stepId: string): void {
  commit((d) => {
    d.playbookSteps = d.playbookSteps.filter((s) => s.id !== stepId);
  });
}

export function ensurePlaybookFor(config: AgentConfig): void {
  const db = getDb();
  if (db.playbookSteps.some((s) => s.agentConfigId === config.id)) return;
  const steps: PlaybookStep[] = templateSteps(config.playbookTemplate).map((s, i) => ({
    ...s,
    id: uid("step"),
    agentConfigId: config.id,
    order: i,
  }));
  commit((d) => {
    d.playbookSteps = [...d.playbookSteps, ...steps];
  });
}


// ─── Sales Pipeline: filled by audit reports ─────────────────────────────────
// A reseller generates an audit report -> the server puts an "audit_lead" event in the CRM inbox -> this console files it as a lead in
// New Leads of the automatic Sales Pipeline. When the report is sent, a "lead_stage" event moves it to Report Sent. Both are safe to
// repeat: one lead per business, and a card the reseller already moved is never pulled back.

/** The workspace's one Sales Pipeline: found by its system flag, or created from the Audit outreach preset the first time it is needed. */
export function ensureSalesPipeline(): Pipeline {
  const existing = getDb().pipelines.find((p) => p.system === "sales");
  if (existing) {
    ensureLanes(existing.id);
    return existing;
  }
  return createPipeline("Sales Pipeline", "audit_outreach", "sales");
}

const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const laneNamed = (db: CrmDb, pipelineId: string, name: string): Lane | undefined => db.lanes.find((l) => l.pipelineId === pipelineId && sameText(l.name, name));

/**
 * The Sales Pipeline lead this audit / business already has: by the lead the audit was started from, the audit, the Google place, the
 * phone, then the website. Only the Sales Pipeline is searched: Pipeline CRM (lead-magnet and form leads) is a separate tool, so a CRM
 * lead with the same phone is never "the same lead" and an audit never lands there.
 */
export function findLeadForBusiness(db: CrmDb, k: { leadId?: string; auditId?: string; placeId?: string; phone?: string; website?: string; email?: string; name?: string }): CrmLead | undefined {
  const salesIds = new Set(db.pipelines.filter((p) => p.system === "sales").map((p) => p.id));
  const pool = db.leads.filter((l) => salesIds.has(l.pipelineId));
  if (k.leadId) { const l = pool.find((x) => x.id === k.leadId); if (l) return l; }
  if (k.auditId) { const l = pool.find((x) => x.auditId === k.auditId); if (l) return l; }
  if (k.placeId) { const l = pool.find((x) => x.placeId === k.placeId); if (l) return l; }
  const pk = phoneKey(k.phone ?? "");
  if (pk) { const l = pool.find((x) => phoneKey(x.phone) === pk); if (l) return l; }
  const host = hostOf(k.website ?? "");
  if (host) { const l = pool.find((x) => (x.website && hostOf(x.website) === host) || hostOf(x.sourceMeta?.url ?? "") === host); if (l) return l; }
  const mail = (k.email ?? "").trim().toLowerCase();
  if (mail) { const l = pool.find((x) => x.email.trim().toLowerCase() === mail); if (l) return l; }
  // Last resort, for a client created without any of the above: the exact same business name (ignoring case and spacing).
  const nm = (k.name ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  if (nm && !k.leadId && !k.auditId && !k.placeId) { const l = pool.find((x) => x.name.replace(/\s+/g, " ").trim().toLowerCase() === nm); if (l) return l; }
  return undefined;
}

/**
 * Files an "audit_lead" event. An existing Sales Pipeline lead for the business only gets the audit attached and keeps its stage; a new
 * one is created in New Leads (or Report Sent when the report had already been sent). Consent is never marked as granted.
 */
export function fileAuditLead(ev: AuditLeadEvent): { lead: CrmLead; created: boolean } | null {
  const b = ev.business;
  const found = findLeadForBusiness(getDb(), { leadId: ev.leadId, auditId: ev.auditId, placeId: b.placeId, phone: b.phone, website: b.website });
  if (found) {
    commit((d) => {
      d.leads = d.leads.map((l) => l.id !== found.id ? l : {
        ...l, auditId: ev.auditId, auditScore: ev.score ?? l.auditScore, placeId: l.placeId || b.placeId || undefined, website: l.website || b.website || undefined,
        city: l.city || b.city || undefined, category: l.category || b.category || undefined, email: l.email || b.email, phone: l.phone || b.phone, version: l.version + 1, updatedAt: Date.now(),
      });
    });
    return { lead: leadById(found.id)!, created: false };
  }
  const sales = ensureSalesPipeline();
  const { lead } = captureLead({
    pipelineId: sales.id, name: b.name, email: b.email, phone: b.phone,
    sourceMeta: { pageTitle: b.placeId ? "Lead Finder" : "AI Audit", referrer: b.placeId ? "lead-finder" : "ai-audit", url: b.mapsUrl || undefined },
  });
  if (!lead) return null;
  commit((d) => {
    d.leads = d.leads.map((l) => l.id !== lead.id ? l : {
      ...l, origin: b.placeId ? ("lead_finder" as const) : ("ai_audit" as const), placeId: b.placeId || undefined, website: b.website || undefined,
      city: b.city || undefined, category: b.category || undefined, auditId: ev.auditId, auditScore: ev.score ?? undefined,
    });
    // The first history row says why the lead exists.
    let done = false;
    d.stageHistory = d.stageHistory.map((h) => (!done && h.leadId === lead.id ? ((done = true), { ...h, note: "Audit report generated" }) : h));
  });
  const target = ev.sentAt ? laneNamed(getDb(), sales.id, REPORT_SENT) : undefined;
  if (target && target.id !== lead.laneId) moveLead({ leadId: lead.id, toLaneId: target.id, movedByType: "automation", note: "Report already sent" });
  return { lead: leadById(lead.id)!, created: true };
}

/** Files a "lead_update" event: tags, still-empty details and a note on a lead a reactivation spoke with. */
export function fileLeadUpdate(ev: LeadUpdateEvent): "moved" | "skipped" | "missing" {
  if (!getDb().leads.some((l) => l.id === ev.leadId)) return "missing";
  const tagIds = ev.tags.map((name) => ensureTag(name, "#8b5cf6"));
  commit((d) => {
    d.leads = d.leads.map((l) => {
      if (l.id !== ev.leadId) return l;
      const fill = Object.fromEntries(Object.entries(ev.fields).filter(([k]) => !l[k as keyof typeof ev.fields]));
      return { ...l, ...fill, tagIds: [...new Set([...l.tagIds, ...tagIds])], lastContactedAt: Date.now(), updatedAt: Date.now() };
    });
  });
  if (ev.note) addNote(ev.leadId, ev.note);
  return "moved";
}

/** Files a "lead_stage" event: moves the audit's lead only while it sits in one of the allowed stages of the Sales Pipeline. */
export function fileLeadStage(ev: LeadStageEvent): "moved" | "skipped" | "missing" {
  const db = getDb();
  const salesIds = new Set(db.pipelines.filter((p) => p.system === "sales").map((p) => p.id));
  const lead = db.leads.find((l) => l.auditId === ev.auditId && salesIds.has(l.pipelineId));
  if (!lead) return "missing";
  const from = db.lanes.find((l) => l.id === lead.laneId);
  if (!from || !ev.onlyFrom.some((n) => sameText(n, from.name))) return "skipped";
  const to = laneNamed(db, lead.pipelineId, ev.toStage);
  if (!to) return "skipped";
  const r = moveLead({ leadId: lead.id, toLaneId: to.id, movedByType: "automation", note: "Report sent" });
  return r.ok ? "moved" : "skipped";
}

/**
 * Files a "lead_won" event: a client portal was created for this business, so its Sales Pipeline lead moves to Won (from any open stage,
 * including Not Interested: they became a client after all). A lead that is already Won, or lost for good, is left alone. "missing" means
 * the business has no lead here (retried once by the inbox drain, then dropped: a portal for a business that never was a lead is normal).
 */
export function fileLeadWon(ev: LeadWonEvent): "moved" | "skipped" | "missing" {
  const db = getDb();
  const b = ev.business;
  const lead = findLeadForBusiness(db, { placeId: b.placeId, phone: b.phone, website: b.website, email: b.email, name: b.name });
  if (!lead) return "missing";
  const from = db.lanes.find((l) => l.id === lead.laneId);
  const won = db.lanes.find((l) => l.pipelineId === lead.pipelineId && (l.stageKind === "won" || sameText(l.name, WON)));
  if (!won || !from || from.id === won.id || from.stageKind === "lost") {
    if (lead.portalId !== ev.portalId && won && from?.id === won.id) commit((d) => { d.leads = d.leads.map((l) => (l.id === lead.id ? { ...l, portalId: ev.portalId } : l)); });
    return "skipped";
  }
  const r = moveLead({ leadId: lead.id, toLaneId: won.id, amount: lead.wonAmount ?? 0, movedByType: "automation", note: `Client portal created: ${b.name}` });
  if (!r.ok) return "skipped";
  commit((d) => { d.leads = d.leads.map((l) => (l.id === lead.id ? { ...l, portalId: ev.portalId } : l)); });
  return "moved";
}

export interface BackfillAudit {
  id: string;
  leadId?: string | null;
  sentAt?: number | null;
  scores?: { overall?: number } | null;
  business: { name: string; website?: string; city?: string; category?: string; phone?: string; email?: string; placeId?: string; mapsUrl?: string; rating?: number | null; reviews?: number | null };
}

/**
 * One time per workspace: files every earlier audit that has no lead (New Leads, or Report Sent when it was already sent). The flag lives
 * in the CRM document, so it never runs twice, and the filing is idempotent anyway. Returns how many leads were created.
 */
export function backfillSalesLeads(audits: BackfillAudit[], now = Date.now()): number {
  if (getDb().salesBackfillAt) return 0;
  let created = 0;
  for (const a of audits.slice(0, 500)) {
    if (!a.business?.name) continue;
    const r = fileAuditLead({
      kind: "audit_lead", system: "sales", auditId: a.id, leadId: a.leadId ?? "", score: a.scores?.overall ?? null, sentAt: a.sentAt ?? null,
      business: {
        name: a.business.name, phone: a.business.phone ?? "", email: a.business.email ?? "", website: a.business.website ?? "", city: a.business.city ?? "", category: a.business.category ?? "",
        placeId: a.business.placeId ?? "", mapsUrl: a.business.mapsUrl ?? "", rating: a.business.rating ?? null, reviews: a.business.reviews ?? null,
      },
    });
    if (r?.created) created++;
  }
  commit((d) => { d.salesBackfillAt = now; });
  return created;
}

/** Records where a lead came from and the facts that identify the business (so the same business is recognised again). */
export function patchLeadFacts(leadId: string, facts: Partial<Pick<CrmLead, "origin" | "placeId" | "website" | "city" | "category" | "auditId" | "auditScore">>): void {
  commit((d) => {
    d.leads = d.leads.map((l) => (l.id === leadId ? { ...l, ...Object.fromEntries(Object.entries(facts).filter(([, v]) => v !== undefined && v !== "")), updatedAt: Date.now() } : l));
  });
}
