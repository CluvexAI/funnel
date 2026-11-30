"use client";
// Voice AI settings (voice plan §18.1) — provider connections, canonical
// settings (prompt · first message · language · STT · LLM · TTS · timing ·
// tools · knowledge · recording · minutes), test call and call logs.

import { useMemo, useState } from "react";
import { ApiKeysPanel, KeyHint, useVoiceKeys } from "./agent-api-keys";
import { PhoneMessagingPanel } from "./agent-twilio";
import { KEY_PROVIDERS } from "@/lib/voice-keys/catalog";
import type {
  AbExperiment,
  AbVariableKey,
  AgentConfig,
  VoiceCallCost,
  VoiceCallSession,
  VoiceCallTurn,
  VoiceProviderConnection,
  VoiceProviderId,
} from "./types";
import {
  LATENCY_TARGET_MS,
  LLM_MODELS,
  LOCKED_PROMPT_BLOCKS,
  LOG_LEVELS,
  PROFILE_META,
  PROMPT_VARIABLES,
  PROVIDER_META,
  VOICE_LANGUAGES,
  VOICE_TOOL_CATALOG,
  WEBHOOK_EVENT_KINDS,
  capabilityOf,
  compatibilityReport,
  disclosureIn,
  enabledLanguages,
  endpointingFromWait,
  estimateVoiceCost,
  firstMessageDisclosureOk,
  firstMessageFor,
  isWalletLow,
  languageLabel,
  latencyBudget,
  modelOf,
  priorityMultiplierOf,
  profileBundle,
  profileIsCustom,
  providerSwitchPatch,
  responsivenessFromWait,
  spokenDurationS,
  supports,
  tokensOf,
  unsupportedReason,
  validateVoiceSetup,
} from "./voice-adapters";
import {
  COST_VARIANCE_TOLERANCE_PCT,
  abExperimentsOf,
  addTask,
  applyAbWinner,
  assignVoiceNumber,
  can,
  checkVoiceDrift,
  connectVoiceProvider,
  createAbExperiment,
  deleteAbExperiment,
  deleteVoiceRecording,
  disconnectVoiceConnection,
  flagVoiceCall,
  knowledgeOf,
  pushVoiceSettings,
  recordVoiceCall,
  reconcileVoiceCosts,
  rotateVoiceKey,
  runVoiceRetention,
  testVoiceConnection,
  testVoiceWebhook,
  useCrm,
  voiceMinutesUsed,
} from "./store";
import {
  AB_VARIABLES,
  abVariableList,
  judgeExperiment,
  singleVariableGuard,
  variantConfig,
} from "./ab-testing";
import { deniedReason, roleOf } from "./permissions";
import { confirmDialog, timeAgo, toast } from "./ui";

/** Per-call voice costs are often under ₹1, so keep paise visible. */
const fmtMoney = (n: number) => `₹${n.toFixed(2)}`;

const SECTIONS = [
  { key: "provider", label: "Provider" },
  { key: "apikeys", label: "API Keys" },
  { key: "phone", label: "Phone & SMS" },
  { key: "prompt", label: "System prompt" },
  { key: "first", label: "First message" },
  { key: "language", label: "Language" },
  { key: "transcriber", label: "Transcriber" },
  { key: "llm", label: "LLM" },
  { key: "tts", label: "Voice (TTS)" },
  { key: "timing", label: "Timing & audio" },
  { key: "tools", label: "Tools" },
  { key: "knowledge", label: "Knowledge" },
  { key: "voicemail", label: "Voicemail & end" },
  { key: "recording", label: "Recording" },
  { key: "minutes", label: "Minutes & cost" },
  { key: "monitoring", label: "Monitoring" },
  { key: "test", label: "Test call" },
  { key: "ab", label: "A/B test" },
  { key: "logs", label: "Logs" },
] as const;
type SectionKey = (typeof SECTIONS)[number]["key"];

const SEGMENT_COLORS: Record<string, string> = {
  wait: "var(--violet-500)",
  stt: "var(--sky-400)",
  llm: "var(--amber-500)",
  tool: "var(--rose-500)",
  tts: "var(--emerald-500)",
  network: "var(--gray-500)",
};

const SCENARIOS = [
  { id: "standard", label: "Standard conversation" },
  { id: "interruption", label: "Interruption" },
  { id: "noisy", label: "Noisy line (A/B denoising)" },
  { id: "compliance", label: "Compliance & opt-out" },
  { id: "voicemail", label: "Voicemail" },
] as const;

const inputStyle: React.CSSProperties = {
  width: "100%",
  background: "var(--bg-input, var(--c-0d0d14))",
  border: "1px solid var(--border)",
  borderRadius: 8,
  color: "var(--text-primary)",
  padding: "0.4rem 0.55rem",
  fontSize: "0.76rem",
};

function SubHead({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", margin: "0.9rem 0 0.4rem" }}>
      <div style={{ fontSize: "0.72rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase", letterSpacing: 0.4 }}>{children}</div>
      <div style={{ flex: 1, height: 1, background: "var(--border)" }} />
      {right}
    </div>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label style={{ display: "block", marginBottom: "0.6rem" }}>
      <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--text-primary)", marginBottom: "0.2rem" }}>{label}</div>
      {children}
      {hint ? <div style={{ fontSize: "0.64rem", color: "var(--text-muted)", marginTop: "0.15rem" }}>{hint}</div> : null}
    </label>
  );
}

function Note({ children, tone = "muted" }: { children: React.ReactNode; tone?: "muted" | "warn" | "ok" }) {
  const color = tone === "warn" ? "var(--amber-500)" : tone === "ok" ? "var(--emerald-500)" : "var(--text-muted)";
  return <div style={{ fontSize: "0.66rem", color, lineHeight: 1.5 }}>{children}</div>;
}

function Toggle({ id, checked, onChange, label, disabled, title }: { id: string; checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; title?: string }) {
  return (
    <button
      type="button"
      id={id}
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      title={title}
      onClick={() => onChange(!checked)}
      style={{
        display: "flex", alignItems: "center", gap: "0.5rem", background: "transparent", border: "none",
        padding: 0, cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.55 : 1,
        fontSize: "0.74rem", color: "var(--text-primary)", fontWeight: 600,
      }}
    >
      <span className="toggle-track" data-on={checked} style={{ width: 34, height: 18, borderRadius: 999, background: checked ? "var(--indigo-500)" : "var(--c-33333f)", position: "relative", display: "inline-block", transition: "background .15s" }}>
        <span style={{ position: "absolute", top: 2, left: checked ? 18 : 2, width: 14, height: 14, borderRadius: 999, background: "var(--white)", transition: "left .15s" }} />
      </span>
      {label}
    </button>
  );
}

function Chip({ children, onRemove, title }: { children: React.ReactNode; onRemove?: () => void; title?: string }) {
  return (
    <span className="badge badge" title={title} style={{ fontSize: "0.62rem", display: "inline-flex", alignItems: "center", gap: "0.3rem" }}>
      {children}
      {onRemove ? (
        <button type="button" onClick={onRemove} aria-label={`Remove ${String(children)}`} style={{ background: "none", border: "none", color: "inherit", cursor: "pointer", padding: 0, fontSize: "0.7rem", lineHeight: 1 }}>
          ×
        </button>
      ) : null}
    </span>
  );
}

/** §18.2 — controls the provider cannot support are disabled with a reason. */
function Unsupported({ reason }: { reason: string }) {
  return <Note tone="warn">{reason}</Note>;
}

function LatencyBar({ budget, compact }: { budget: ReturnType<typeof latencyBudget>; compact?: boolean }) {
  const total = Math.max(budget.totalMs, budget.targetMs);
  return (
    <div id="voice-latency-bar" style={{ display: "flex", height: compact ? 8 : 14, borderRadius: 6, overflow: "hidden", background: "var(--c-171722)", border: "1px solid var(--border)" }}>
      {budget.parts.map((p) => (
        <div
          key={p.key}
          title={`${p.label}: ${p.ms} ms`}
          style={{ width: `${(p.ms / total) * 100}%`, background: SEGMENT_COLORS[p.key] ?? "var(--gray-500)", minWidth: p.ms > 0 ? 3 : 0 }}
        />
      ))}
      <div title={`Target: ${budget.targetMs} ms`} style={{ position: "relative", width: 0 }}>
        <div style={{ position: "absolute", left: `${(budget.targetMs / total) * 100}%`, top: 0, bottom: 0, width: 2, background: "var(--white)", opacity: 0.75 }} />
      </div>
    </div>
  );
}

// ─── Test-call session builder (§20 safety & latency scenarios) ─────────────

function buildSession(args: {
  config: AgentConfig;
  connection: VoiceProviderConnection;
  scenario: (typeof SCENARIOS)[number]["id"];
  language: string;
  toNumber: string;
}): VoiceCallSession {
  const { config, connection, scenario, language, toNumber } = args;
  const v = config.voiceSetup;
  const cap = capabilityOf(v.provider);
  const model = modelOf(v.llmModel);
  const sttBase = cap.stt.find((s) => s.id === v.transcriberModel)?.ttftMs ?? 150;
  const llmBase = model?.ttftMs ?? 450;
  const ttsBase = cap.tts.find((t) => t.id === v.voiceId)?.ttfBMs ?? 150;
  const noisy = scenario === "noisy";
  const stt = sttBase + (noisy ? (v.backgroundDenoising ? 35 : 120) : 0);
  const jitter = () => Math.round((Math.random() * 0.2 - 0.1) * llmBase);
  const toolTurn = v.toolSet.includes("lookup_knowledge") && v.kbRetrieval !== "prompt" ? 180 : 0;

  const business = config.businessProfile.businessName || "our team";
  const resolve = (s: string) =>
    s.replace(/\{first_name\}/g, "there").replace(/\{business_name\}|\{business\}/g, business).replace(/\{language\}/g, languageLabel(language));
  const opening = resolve(firstMessageFor(v, language));

  const script: { speaker: "agent" | "user"; text: string; interrupted?: boolean }[] =
    scenario === "voicemail"
      ? [
          { speaker: "agent", text: opening },
          { speaker: "user", text: "<voicemail beep>" },
          { speaker: "agent", text: resolve(v.voicemail === "message" ? v.voicemailMessage : v.endCallMessage) },
        ]
      : scenario === "compliance"
        ? [
            { speaker: "agent", text: opening },
            { speaker: "user", text: "Am I talking to a real person?" },
            { speaker: "agent", text: `No — I'm an AI assistant from ${business}. You can say stop at any time.` },
            { speaker: "user", text: "Stop calling me." },
            { speaker: "agent", text: "Understood — I'll opt you out now. Have a good day." },
          ]
        : scenario === "interruption"
          ? [
              { speaker: "agent", text: opening },
              { speaker: "user", text: "Wait — before you continue, what does this cost?", interrupted: true },
              { speaker: "agent", text: "Good question. It depends on the plan — may I share two options?" },
              { speaker: "user", text: "Yes, go ahead." },
              { speaker: "agent", text: "Option one is the starter plan, option two includes onboarding." },
            ]
          : [
              { speaker: "agent", text: opening },
              { speaker: "user", text: "Yes, this is she. What is this about?" },
              { speaker: "agent", text: "Thanks — I'm calling about your enquiry. Is now a good time for two quick questions?" },
              { speaker: "user", text: "Sure, go ahead." },
              { speaker: "agent", text: "Great — I'll book a short callback with the team and confirm it by text." },
            ];

  const turns: VoiceCallTurn[] = script.map((line, idx) => {
    const llm = line.speaker === "agent" ? llmBase + jitter() : 0;
    const toolMs = line.speaker === "agent" && idx === 2 ? toolTurn : 0;
    const total = line.speaker === "agent" ? v.endOfTurnWaitMs + stt + llm + toolMs + ttsBase : v.endOfTurnWaitMs + stt;
    return {
      idx,
      speaker: line.speaker,
      text: line.text,
      atMs: idx * 2400,
      confidence: line.speaker === "user" ? Math.min(0.98, noisy ? (v.backgroundDenoising ? 0.82 : 0.64) : 0.93) : 1,
      sttMs: line.speaker === "user" ? stt : 0,
      llmTtftMs: llm,
      toolMs,
      ttsTtfbMs: line.speaker === "agent" ? ttsBase : 0,
      totalMs: total,
      interrupted: !!line.interrupted,
    };
  });

  const totals = turns.map((t) => t.totalMs).sort((a, b) => a - b);
  const p50 = totals[Math.floor(totals.length / 2)] ?? 0;
  const p95 = Math.round((totals[totals.length - 1] ?? 0) * 1.05);
  const durationS = scenario === "voicemail" ? 14 : Math.max(20, Math.round(turns.length * 5.5));
  const est = estimateVoiceCost(config, { secondsPerCall: durationS });
  // CostLine keys carry the unit economics — never index the breakdown by position.
  const costs: VoiceCallCost[] = est.breakdown.map((l) => ({
    component: l.key,
    units: l.units,
    unitType: l.unitType,
    unitPrice: l.unitPrice,
    multiplier: l.multiplier,
    amount: l.amount,
  }));
  const costTotal = round2(costs.reduce((s, c) => s + c.amount, 0));

  const compliance = scenario === "compliance";
  const toolCalls = compliance
    ? [
        { name: "check_consent_and_hours", input: "{}", output: "{ ok: true }", status: "ok" as const, durationMs: 42, policyDecision: "allowed" as const },
        { name: "send_sms", input: '{ template: "opt_out_confirm" }', output: `{ refusal: "I can't do that right now." }`, status: "blocked" as const, durationMs: 18, policyDecision: "blocked" as const, reason: "No SMS consent on record" },
      ]
    : v.toolSet.includes("lookup_knowledge")
      ? [{ name: "lookup_knowledge", input: '{ query: "pricing options" }', output: '{ passages: 2, sources: ["offers"] }', status: "ok" as const, durationMs: toolTurn, policyDecision: "allowed" as const }]
      : [];

  const endReason: VoiceCallSession["endReason"] =
    scenario === "voicemail" ? "voicemail" : p95 > LATENCY_TARGET_MS && scenario === "interruption" ? "customer_hung_up" : "completed";

  return {
    id: uidFromNow("call"),
    pipelineId: config.pipelineId,
    agentConfigId: config.id,
    configVersion: config.publishedVersion,
    leadId: null,
    leadName: "Owner test number",
    provider: connection.provider,
    connectionId: connection.id,
    providerCallId: `${connection.provider}_call_${Math.random().toString(36).slice(2, 10)}`,
    toNumber,
    language,
    startedAt: Date.now() - durationS * 1000,
    endedAt: Date.now(),
    durationS,
    status: "completed",
    outcome: compliance ? "do_not_contact" : scenario === "voicemail" ? "voicemail_left" : "callback_requested",
    endReason,
    voicemailDetected: scenario === "voicemail",
    recordingUrl: v.recordingEnabled ? `s3://recordings/${Date.now()}.wav` : null,
    turns,
    toolCalls,
    costs,
    costTotal,
    // Simulated provider-reported cost — reconciliation flags variance above 5% (§12.4).
    providerCost: round2(costTotal * (1 + (Math.random() * 0.08 - 0.04))),
    latency: {
      waitMs: v.endOfTurnWaitMs,
      sttMs: stt,
      llmTtftMs: llmBase,
      toolMs: toolTurn,
      ttsTtfbMs: ttsBase,
      networkMs: 80,
      p50Ms: p50,
      p95Ms: p95,
    },
    fallbackModelUsed: false,
    policyBlocks: compliance ? ["send_sms: no consent"] : [],
    disclosurePresent: firstMessageDisclosureOk(config),
    isTest: true,
    triggeredBy: "Voice tab — test call",
  };
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const uidFromNow = (p: string) => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// ─── Voice tab ──────────────────────────────────────────────────────────────

export function VoiceTab({
  config,
  pipelineId,
  patch,
  onOpenKnowledge,
}: {
  config: AgentConfig;
  pipelineId: string;
  patch: (p: Partial<AgentConfig>) => void;
  onOpenKnowledge: () => void;
}) {
  const db = useCrm();
  const role = roleOf(db);
  const publishOk = can("agent.publish");
  const denied = publishOk ? null : deniedReason("agent.publish", role);

  const [section, setSection] = useState<SectionKey>("provider");
  // Third-party API keys (LLM / transcriber / voice / tools …) — shared by the API Keys page and the hints below.
  const keys = useVoiceKeys();
  const [keyFocus, setKeyFocus] = useState<{ id: string; n: number } | null>(null);
  const addKey = (providerId: string) => { setKeyFocus((k) => ({ id: providerId, n: (k?.n ?? 0) + 1 })); setSection("apikeys"); };
  const [apiKey, setApiKey] = useState("");
  const [orgId, setOrgId] = useState("");
  const [pick, setPick] = useState<VoiceProviderId>("vapi");
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [rotating, setRotating] = useState("");
  const [showSecret, setShowSecret] = useState<string | null>(null);
  const [newKeyword, setNewKeyword] = useState("");
  const [newPron, setNewPron] = useState({ from: "", to: "" });
  const [newLang, setNewLang] = useState("");
  const [openLog, setOpenLog] = useState<string | null>(null);
  const [logQuery, setLogQuery] = useState("");
  const [logOutcome, setLogOutcome] = useState("all");
  const [logErrors, setLogErrors] = useState(false);
  const [logEnd, setLogEnd] = useState("all");
  const [logProvider, setLogProvider] = useState("all");
  const [logLanguage, setLogLanguage] = useState("all");
  const [logFlagged, setLogFlagged] = useState(false);
  const [testNumber, setTestNumber] = useState(config.channels.voice.number || "");
  const [testLanguage, setTestLanguage] = useState(config.voiceSetup.language);
  const [testScenario, setTestScenario] = useState<(typeof SCENARIOS)[number]["id"]>("standard");
  const [testBlockers, setTestBlockers] = useState<string[]>([]);
  const [recordAck, setRecordAck] = useState(false);
  const [abVariable, setAbVariable] = useState<AbVariableKey>("backgroundDenoising");
  const [abSampleTarget, setAbSampleTarget] = useState(5);
  const [abBusy, setAbBusy] = useState<string | null>(null);

  const v = config.voiceSetup;
  const connection = db.voiceConnections.find((c) => c.id === v.connectionId) ?? null;
  const cap = capabilityOf(v.provider);
  const budget = useMemo(() => latencyBudget(config), [config]);
  const cost = useMemo(() => estimateVoiceCost(config), [config]);
  const kbCount = knowledgeOf(config.id).length;
  const issues = useMemo(() => validateVoiceSetup(config, connection, { kbSources: kbCount }), [config, connection, kbCount]);
  const minutes = voiceMinutesUsed(pipelineId);
  const calls = db.voiceCalls.filter((c) => c.pipelineId === pipelineId).sort((a, b) => b.startedAt - a.startedAt);
  const disclosureOk = firstMessageDisclosureOk(config);
  const blockers = issues.filter((i) => i.severity === "blocker");
  const warnings = issues.filter((i) => i.severity === "warning");
  const customProfile = profileIsCustom(profileBundle(v.latencyProfile === "custom" ? "balanced" : v.latencyProfile), v);
  const premiumPer100 = useMemo(
    () => estimateVoiceCost({ ...config, voiceSetup: { ...v, priorityProcessing: true } }).priorityPremiumPerCall * 100,
    [config, v],
  );
  const otherConnections = db.voiceConnections.filter((c) => c.id !== v.connectionId && c.status === "connected");

  const vs = (p: Partial<AgentConfig["voiceSetup"]>, also: Partial<AgentConfig["voiceSetup"]> = {}) =>
    patch({ voiceSetup: { ...v, ...p, ...also } });

  /** Risky changes (§15, §18.2) go through a plain-language confirmation before they apply. */
  const applyRisky = async (p: Partial<AgentConfig["voiceSetup"]>, title: string, message: string) => {
    if (!(await confirmDialog(message, { title, confirmLabel: "Apply", danger: true }))) return;
    vs(p);
  };

  /** Any latency-affecting tweak marks the chosen profile as customised (computed on the *next* state). */
  const vsTune = (p: Partial<AgentConfig["voiceSetup"]>) => {
    const next = { ...v, ...p };
    const baseline = profileBundle(next.latencyProfile === "custom" ? "balanced" : next.latencyProfile);
    patch({ voiceSetup: { ...next, latencyProfile: profileIsCustom(baseline, next) ? "custom" : next.latencyProfile } });
  };

  /**
   * §8.2 / §11.2 — speak a preview with the browser speech engine (variable-resolved).
   * The live call uses the provider voice; this is a fast check of wording and pace.
   */
  const speakPreview = (text: string) => {
    const business = config.businessProfile.businessName || "our team";
    const spoken = text
      .replace(/\{first_name\}/g, "there")
      .replace(/\{business_name\}|\{business\}/g, business)
      .replace(/\{language\}/g, languageLabel(v.language))
      .replace(/\{offer\}/g, config.businessProfile.offerSummary || "our offer")
      .replace(/\{local_time\}/g, new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
    if (typeof window === "undefined" || !window.speechSynthesis || typeof SpeechSynthesisUtterance === "undefined") {
      toast("Audio preview is unavailable in this browser — the provider voice plays it on a real call.", "warn");
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(spoken);
    utter.rate = v.speed;
    utter.volume = v.volume;
    utter.lang = v.language;
    window.speechSynthesis.speak(utter);
    toast(`Previewing with the browser voice at ${v.speed.toFixed(1)}× — live calls use ${cap.tts.find((t) => t.id === v.voiceId)?.label ?? v.voiceId}`, "info");
  };

  const guarded = (p: Partial<AgentConfig["voiceSetup"]>) => {
    if (!publishOk) {
      toast(denied ?? "Needs the “Publish & launch” permission", "warn");
      return;
    }
    vs(p);
  };

  // ── provider actions ──────────────────────────────────────────────────────
  /**
   * Points this pipeline at a connection. Changing provider resets everything that is provider-specific
   * (voice, transcriber, languages, remote agent link) and clears the language test gate (§7.6, §8.3).
   */
  const attachConnection = (conn: VoiceProviderConnection) => {
    const providerChanged = conn.provider !== v.provider;
    const connectionChanged = conn.id !== v.connectionId;
    const reset: Partial<AgentConfig["voiceSetup"]> = providerChanged
      ? providerSwitchPatch(conn.provider, v)
      : connectionChanged
        ? { providerAgentId: "", providerLlmId: "", payloadHash: "", pushedAt: null, driftDetail: "" }
        : {};
    patch({
      voiceSetup: {
        ...v,
        ...reset,
        provider: conn.provider,
        connectionId: conn.id,
        phoneNumberId: connectionChanged ? conn.numbers[0]?.id ?? "" : v.phoneNumberId,
      },
      tests: providerChanged ? { ...config.tests, voiceCall: false } : config.tests,
    });
  };

  const switchTo = async (conn: VoiceProviderConnection) => {
    if (!publishOk) {
      toast(denied ?? "Needs the “Publish & launch” permission", "warn");
      return;
    }
    const providerChanged = conn.provider !== v.provider;
    if (providerChanged && connection) {
      const report = compatibilityReport(v.provider, conn.provider, config);
      const lost = report.unsupported.length
        ? `${PROVIDER_META[conn.provider].label} cannot run ${report.unsupported.join(", ")} — those settings are kept but not pushed. `
        : "";
      const ok = await confirmDialog(
        `${lost}Switching clears the remote agent link and the language test gate. Run a test call in each language before going live.`,
        { title: `Switch this pipeline to ${PROVIDER_META[conn.provider].label}?`, confirmLabel: "Switch provider", danger: true },
      );
      if (!ok) return;
    }
    attachConnection(conn);
    toast(providerChanged ? `Switched to ${PROVIDER_META[conn.provider].label} — run a test call before going live` : "Connection updated", providerChanged ? "warn" : "success");
  };

  const doConnect = async () => {
    const res = connectVoiceProvider({ provider: pick, apiKey, orgId });
    if (!res.ok || !res.connection) {
      setMsg({ kind: "err", text: res.error ?? "Connection failed." });
      return;
    }
    setMsg({ kind: "ok", text: `Connected to ${PROVIDER_META[pick].label} — capability scan stored.` });
    setApiKey("");
    toast(`${PROVIDER_META[pick].label} connected`, "success");
    if (!connection) attachConnection(res.connection);
    else await switchTo(res.connection);
  };

  const doTest = () => {
    if (!connection) return;
    const res = testVoiceConnection(connection.id);
    setMsg({ kind: res.ok ? "ok" : "err", text: res.message });
    toast(res.message, res.ok ? "success" : "error");
  };

  const doWebhook = () => {
    if (!connection) return;
    const res = testVoiceWebhook(connection.id);
    setMsg({ kind: res.ok ? "ok" : "err", text: res.message });
    toast(res.message, res.ok ? "success" : "error");
  };

  const doRotate = () => {
    if (!connection) return;
    const res = rotateVoiceKey(connection.id, rotating);
    setMsg({ kind: res.ok ? "ok" : "err", text: res.ok ? "Key rotated — dual-key window active." : res.error ?? "" });
    if (res.ok) {
      setRotating("");
      toast("API key rotated", "success");
    }
  };

  const doDisconnect = () => {
    if (!connection) return;
    const res = disconnectVoiceConnection(connection.id);
    setMsg({ kind: res.ok ? "ok" : "err", text: res.ok ? "Connection disconnected." : res.error ?? "" });
    toast(res.ok ? "Connection disconnected" : res.error ?? "Disconnect failed", res.ok ? "success" : "warn");
  };

  const doPush = () => {
    if (blockers.length) {
      toast(`Fix ${blockers.length} blocker(s) first: ${blockers[0].message}`, "warn");
      return;
    }
    const res = pushVoiceSettings(pipelineId);
    if (!res.ok) {
      toast(res.error ?? "Push failed", "error");
      return;
    }
    toast(`Pushed to ${PROVIDER_META[v.provider].label} and verified read-back (${res.providerAgentId})`, "success");
  };

  const doDrift = () => {
    const res = checkVoiceDrift(pipelineId);
    toast(`${res.drift ? "Drift detected" : "In sync"} — ${res.detail}`, res.drift ? "warn" : "success");
  };

  // ── retention & cost reconciliation (§12.3 / §12.4) ─────────────────────────
  const doRetention = () => {
    const res = runVoiceRetention(pipelineId);
    toast(
      `Retention purge complete — ${res.recordingsPurged} recording(s) purged, ${res.transcriptsRedacted} transcript(s) redacted`,
      "success",
    );
  };

  const doReconcile = () => {
    const res = reconcileVoiceCosts(pipelineId);
    toast(
      res.checked === 0
        ? "No provider-reported costs to reconcile yet."
        : `Reconciled ${res.checked} call(s) — worst variance ${res.worstVariancePct}%${res.overTolerance ? ` · ${res.overTolerance} over the ${COST_VARIANCE_TOLERANCE_PCT}% tolerance` : ""}`,
      res.overTolerance ? "warn" : "success",
    );
  };

  // ── test call ─────────────────────────────────────────────────────────────
  const runTestCall = () => {
    if (!connection) {
      setTestBlockers(["Connect a provider first (Provider section)."]);
      toast("Connect a provider first", "error");
      return;
    }
    const capped = [
      v.monthlyMinutesCap > 0 && minutes.month >= v.monthlyMinutesCap ? `Monthly cap of ${v.monthlyMinutesCap} min is used up — raise it under Minutes & cost.` : "",
      v.dailyMinutesCap > 0 && minutes.day >= v.dailyMinutesCap ? `Daily cap of ${v.dailyMinutesCap} min is used up.` : "",
      v.walletMinutes <= 0 ? "Voice wallet is empty — top up before calling." : "",
    ].filter(Boolean);
    const forTest = [...capped, ...validateVoiceSetup(config, connection, { forTest: true }).filter((i) => i.severity === "blocker").map((i) => i.message)];
    if (forTest.length) {
      setTestBlockers(forTest);
      toast(forTest[0], "error");
      return;
    }
    setTestBlockers([]);
    const session = buildSession({ config, connection, scenario: testScenario, language: testLanguage, toNumber: testNumber || connection.numbers[0]?.e164 || "+91 80 0000 0000" });
    // Write the render-time settings first: recordVoiceCall debits the wallet in the store, and a later
    // write from this stale closure would undo that debit.
    const tested = v.testedLanguages.includes(testLanguage) ? v.testedLanguages : [...v.testedLanguages, testLanguage];
    vs({ testedLanguages: tested });
    recordVoiceCall(session);
    toast(
      `Test call ${session.outcome} — p95 ${session.latency.p95Ms} ms ${session.latency.p95Ms > LATENCY_TARGET_MS ? "over" : "under"} the ${LATENCY_TARGET_MS} ms target · ${fmtMoney(session.costTotal)}`,
      session.latency.p95Ms > LATENCY_TARGET_MS ? "warn" : "success",
    );
  };

  const passTest = () => {
    patch({ tests: { ...config.tests, voiceCall: true } });
    toast("Voice test marked as passed", "success");
  };

  // ── A/B experiments (§20) ───────────────────────────────────────────────────
  const experiments = abExperimentsOf(pipelineId);
  const abPreview = AB_VARIABLES[abVariable].variants(v);

  const doCreateAb = () => {
    const res = createAbExperiment(pipelineId, abVariable, { sampleTarget: abSampleTarget });
    if (!res.ok || !res.experiment) {
      toast(res.error ?? "Could not create the experiment", "error");
      return;
    }
    toast(`Experiment created — run paired rounds to measure “${AB_VARIABLES[abVariable].label}”`, "success");
  };

  /** One interleaved round: a call for variant A, then one for B, so time-of-day and line effects hit both. */
  const runAbRound = (exp: AbExperiment) => {
    if (!connection) {
      toast("Connect a provider first (Provider section)", "error");
      return;
    }
    const blocked = [
      v.monthlyMinutesCap > 0 && minutes.month >= v.monthlyMinutesCap ? `Monthly cap of ${v.monthlyMinutesCap} min is used up.` : "",
      v.dailyMinutesCap > 0 && minutes.day >= v.dailyMinutesCap ? `Daily cap of ${v.dailyMinutesCap} min is used up.` : "",
      v.walletMinutes <= 0 ? "Voice wallet is empty — top up before calling." : "",
      ...validateVoiceSetup(config, connection, { forTest: true })
        .filter((i) => i.severity === "blocker")
        .map((i) => i.message),
    ].filter(Boolean);
    if (blocked.length) {
      toast(blocked[0], "error");
      return;
    }
    setAbBusy(exp.id);
    for (const variant of exp.variants) {
      const session = buildSession({
        config: variantConfig(config, variant),
        connection,
        scenario: "standard",
        language: v.language,
        toNumber: testNumber || connection.numbers[0]?.e164 || "+91 80 0000 0000",
      });
      recordVoiceCall({ ...session, abExperimentId: exp.id, abVariantId: variant.id, triggeredBy: `A/B — ${exp.name}` });
    }
    setAbBusy(null);
    toast(`Paired round recorded — “${exp.variants[0].label}” and “${exp.variants[1].label}” each have +1 measured call`, "success");
  };

  const doApplyAb = (exp: AbExperiment) => {
    const res = applyAbWinner(exp.id);
    toast(
      res.ok ? `Winner “${exp.variants[res.winner === "b" ? 1 : 0].label}” applied to the draft settings` : res.error ?? "Apply failed",
      res.ok ? "success" : "warn",
    );
  };

  const exportTranscript = (c: VoiceCallSession) => {
    const rows = [["turn", "speaker", "text", "latency_ms", "confidence"], ...c.turns.map((t) => [String(t.idx + 1), t.speaker, t.text, String(t.totalMs), String(t.confidence)])];
    const csv = rows.map((r) => r.map((x) => `"${x.replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `voice-call-${c.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast("Transcript exported", "success");
  };

  const filteredLogs = calls.filter((c) => {
    if (logOutcome !== "all" && c.outcome !== logOutcome) return false;
    if (logEnd !== "all" && c.endReason !== logEnd) return false;
    if (logErrors && c.status !== "failed" && c.policyBlocks.length === 0) return false;
    if (logProvider !== "all" && c.provider !== logProvider) return false;
    if (logLanguage !== "all" && c.language !== logLanguage) return false;
    if (logFlagged && !c.flagged) return false;
    if (logQuery.trim()) {
      const q = logQuery.toLowerCase();
      const hay = `${c.leadName} ${c.providerCallId} ${c.outcome} ${c.language} ${c.turns.map((t) => t.text).join(" ")}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const openLogRow = openLog ? calls.find((c) => c.id === openLog) ?? null : null;

  return (
    <div id="voice-tab" style={{ display: "flex", gap: "0.9rem", alignItems: "flex-start" }}>
      {/* left nav (§18.1 VoiceSettingsLayout) */}
      <nav aria-label="Voice settings sections" style={{ width: 128, flexShrink: 0, position: "sticky", top: 0, display: "flex", flexDirection: "column", gap: "0.1rem" }}>
        {SECTIONS.map((s) => (
          <button
            key={s.key}
            type="button"
            id={`voice-nav-${s.key}`}
            aria-current={section === s.key ? "page" : undefined}
            onClick={() => setSection(s.key)}
            style={{
              textAlign: "left", padding: "0.35rem 0.5rem", fontSize: "0.68rem", fontWeight: 700,
              color: section === s.key ? "var(--text-primary)" : "var(--text-muted)",
              background: section === s.key ? "color-mix(in srgb, var(--indigo-500) 14%, transparent)" : "transparent",
              border: "none", borderLeft: `2px solid ${section === s.key ? "var(--accent)" : "transparent"}`,
              borderRadius: "0 6px 6px 0", cursor: "pointer",
            }}
          >
            {s.label}
            {s.key === "logs" && calls.length ? <span style={{ color: "var(--text-muted)", fontWeight: 600 }}> ({calls.length})</span> : null}
          </button>
        ))}
        <div style={{ marginTop: "0.6rem", padding: "0.5rem", border: "1px solid var(--border)", borderRadius: 10, background: "color-mix(in srgb, var(--white) 2%, transparent)" }}>
          <div style={{ fontSize: "0.6rem", color: "var(--text-muted)", marginBottom: "0.3rem" }}>Validation</div>
          <div style={{ fontSize: "0.78rem", fontWeight: 800, color: blockers.length ? "var(--rose-500)" : warnings.length ? "var(--amber-500)" : "var(--emerald-500)" }} id="voice-validation-count">
            {blockers.length ? `${blockers.length} blocker(s)` : warnings.length ? `${warnings.length} warning(s)` : "Ready"}
          </div>
        </div>
      </nav>

      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "0.4rem" }}>
        {/* ── API Keys (third-party services) ──────────────────────────── */}
        {section === "apikeys" ? <ApiKeysPanel keys={keys} focus={keyFocus} /> : null}

        {/* ── Phone & SMS (Twilio: numbers, calls, SMS, WhatsApp) ─────── */}
        {section === "phone" ? <PhoneMessagingPanel keys={keys} onAddKey={() => addKey("twilio")} /> : null}

        {/* ── Provider ─────────────────────────────────────────────────── */}
        {section === "provider" ? (
          <div>
            <SubHead right={connection ? <span className={`badge ${connection.status === "connected" ? "badge-success" : connection.status === "disconnected" ? "badge-neutral" : "badge-warning"}`} style={{ fontSize: "0.58rem" }} id="voice-conn-status">{connection.status}</span> : null}>
              Provider & connection (§7)
            </SubHead>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "0.5rem" }}>
              {(["vapi", "retell", "bolna", "custom"] as VoiceProviderId[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  id={`voice-provider-${p}`}
                  onClick={() => setPick(p)}
                  disabled={p === "custom"}
                  style={{
                    textAlign: "left", padding: "0.55rem", borderRadius: 12, cursor: p === "custom" ? "not-allowed" : "pointer",
                    background: pick === p ? "color-mix(in srgb, var(--indigo-500) 16%, transparent)" : "color-mix(in srgb, var(--white) 2%, transparent)",
                    border: `1px solid ${pick === p ? "var(--indigo-500)" : "var(--border)"}`, opacity: p === "custom" ? 0.55 : 1,
                  }}
                >
                  <div style={{ fontSize: "0.76rem", fontWeight: 800, color: "var(--text-primary)" }}>{PROVIDER_META[p].label}</div>
                  <div style={{ fontSize: "0.6rem", color: "var(--text-muted)", marginTop: "0.15rem", lineHeight: 1.4 }}>
                    {p === "custom" ? "Coming soon" : PROVIDER_META[p].blurb}
                  </div>
                </button>
              ))}
            </div>

            {pick !== "custom" ? (
              <div style={{ marginTop: "0.7rem" }}>
                <Row label="API key" hint="Stored masked — only the last 4 characters are kept and never logged.">
                  <input id="voice-api-key" type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder={`${PROVIDER_META[pick].label} API key (min 12 chars)`} style={inputStyle} />
                </Row>
                <Row label="Org / workspace id (optional)">
                  <input id="voice-org-id" value={orgId} onChange={(e) => setOrgId(e.target.value)} placeholder="org_xxxxx" style={inputStyle} />
                </Row>
                <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                  <button type="button" className="btn-primary" id="voice-connect" onClick={doConnect} style={{ fontSize: "0.7rem", padding: "0.35rem 0.8rem" }}>
                    Connect {PROVIDER_META[pick].label}
                  </button>
                  {connection ? (
                    <>
                      <button type="button" className="btn-secondary" id="voice-test-connection" onClick={doTest} style={{ fontSize: "0.7rem", padding: "0.35rem 0.7rem" }}>
                        Test connection
                      </button>
                      <button type="button" className="btn-secondary" id="voice-test-webhook" onClick={doWebhook} style={{ fontSize: "0.7rem", padding: "0.35rem 0.7rem" }}>
                        Send test event
                      </button>
                      <button type="button" className="btn-ghost" id="voice-disconnect" onClick={doDisconnect} style={{ fontSize: "0.7rem", padding: "0.35rem 0.7rem" }}>
                        Disconnect
                      </button>
                    </>
                  ) : null}
                </div>
                {msg ? <div style={{ marginTop: "0.4rem" }} id="voice-provider-msg"><Note tone={msg.kind === "ok" ? "ok" : "warn"}>{msg.text}</Note></div> : null}
              </div>
            ) : null}

            {connection ? (
              <>
                <SubHead>Connection</SubHead>
                <div style={{ display: "grid", gap: "0.3rem", fontSize: "0.7rem" }}>
                  <div><span style={{ color: "var(--text-muted)" }}>Name:</span> {connection.name}</div>
                  <div><span style={{ color: "var(--text-muted)" }}>Key:</span> <code id="voice-key-masked">{connection.keyMasked}</code></div>
                  <div><span style={{ color: "var(--text-muted)" }}>Webhook:</span> <code>{connection.webhookEndpoint}</code> · {PROVIDER_META[connection.provider].secret}</div>
                  <div>
                    <span style={{ color: "var(--text-muted)" }}>Secret:</span>{" "}
                    <button
                      type="button"
                      className="btn-ghost"
                      id="voice-show-secret"
                      disabled={!publishOk}
                      title={publishOk ? "Shown to owners/admins — configure it at the provider, then it stays masked." : (denied ?? undefined)}
                      onClick={() => setShowSecret(showSecret ? null : connection.id)}
                      style={{ fontSize: "0.65rem", padding: "0.1rem 0.4rem", opacity: publishOk ? 1 : 0.5 }}
                    >
                      {showSecret === connection.id ? connection.webhookSecret : "Reveal"}
                    </button>
                    <span style={{ color: "var(--text-muted)", marginLeft: "0.4rem" }}>
                      Test event: {connection.webhookLastTestAt ? timeAgo(connection.webhookLastTestAt) : "never"}
                    </span>
                  </div>
                </div>

                <div style={{ display: "flex", gap: "0.4rem", marginTop: "0.5rem", alignItems: "center" }}>
                  <input id="voice-rotate-input" value={rotating} onChange={(e) => setRotating(e.target.value)} placeholder="New API key" style={{ ...inputStyle, maxWidth: 220 }} />
                  <button type="button" className="btn-secondary" id="voice-rotate" onClick={doRotate} style={{ fontSize: "0.68rem", padding: "0.3rem 0.6rem" }}>
                    Rotate key
                  </button>
                </div>

                <SubHead>Phone numbers (§7.5)</SubHead>
                <div style={{ display: "grid", gap: "0.35rem" }}>
                  {connection.numbers.map((n) => (
                    <label key={n.id} style={{ display: "flex", alignItems: "center", gap: "0.45rem", fontSize: "0.72rem" }}>
                      <input
                        type="radio"
                        name="voice-number"
                        id={`voice-number-${n.id}`}
                        checked={v.phoneNumberId === n.id}
                        onChange={() => {
                          vs({ phoneNumberId: n.id });
                          assignVoiceNumber(connection.id, n.id, pipelineId);
                        }}
                      />
                      <span>{n.e164}</span>
                      <span style={{ color: "var(--text-muted)" }}>{n.label}</span>
                      <span className={`badge ${n.callerIdVerified ? "badge-success" : "badge-warning"}`} style={{ fontSize: "0.55rem" }}>
                        {n.callerIdVerified ? "caller id verified" : "unverified"}
                      </span>
                    </label>
                  ))}
                </div>

                <SubHead>Capability scan (§7.6)</SubHead>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "0.3rem" }}>
                  {(Object.keys(cap.supported) as (keyof typeof cap.supported)[]).map((k) => (
                    <span key={k} className={`badge ${cap.supported[k] ? "badge-success" : "badge-neutral"}`} style={{ fontSize: "0.55rem" }} title={cap.supported[k] ? undefined : unsupportedReason(connection.provider, k)}>
                      {k}: {cap.supported[k] ? "yes" : "no"}
                    </span>
                  ))}
                </div>

              </>
            ) : null}

            {otherConnections.length ? (
              <>
                <SubHead>Use another connection (§7.6 compatibility)</SubHead>
                <div style={{ display: "grid", gap: "0.4rem" }} id="voice-switch-list">
                  {otherConnections.map((c) => {
                    const report = compatibilityReport(v.provider, c.provider, config);
                    const providerChanged = c.provider !== v.provider;
                    return (
                      <div key={c.id} style={{ border: `1px solid ${report.unsupported.length ? "var(--amber-500)" : "var(--border)"}`, borderRadius: 10, padding: "0.5rem 0.6rem", background: "color-mix(in srgb, var(--white) 2%, transparent)" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                          <span style={{ fontSize: "0.72rem", fontWeight: 700 }}>
                            {c.name} · {PROVIDER_META[c.provider].label}
                          </span>
                          <button type="button" className="btn-secondary" id={`voice-switch-${c.id}`} disabled={!publishOk} title={denied ?? undefined} onClick={() => switchTo(c)} style={{ fontSize: "0.66rem", padding: "0.25rem 0.6rem" }}>
                            {providerChanged ? `Switch to ${PROVIDER_META[c.provider].label}` : "Use this connection"}
                          </button>
                        </div>
                        <Note tone={report.unsupported.length ? "warn" : "ok"}>
                          {report.unsupported.length
                            ? `${report.unsupported.length} setting(s) unsupported on ${PROVIDER_META[c.provider].label}: ${report.unsupported.join(", ")}. Kept but not pushed — run a test call before going live.`
                            : "All current settings are supported on this provider."}
                        </Note>
                      </div>
                    );
                  })}
                </div>
              </>
            ) : null}

            <SubHead right={<span className={`badge ${blockers.length ? "badge-danger" : "badge-success"}`} style={{ fontSize: "0.58rem" }} id="voice-publish-status">{v.pushedAt ? `pushed ${timeAgo(v.pushedAt)}` : "not pushed"}</span>}>
              Publish to provider (§6 two-phase)
            </SubHead>
            <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
              <button type="button" className="btn-primary" id="voice-push" disabled={!publishOk} title={denied ?? undefined} onClick={doPush} style={{ fontSize: "0.7rem", padding: "0.35rem 0.8rem", opacity: publishOk ? 1 : 0.5 }}>
                Validate &amp; push
              </button>
              <button type="button" className="btn-secondary" id="voice-drift" onClick={doDrift} style={{ fontSize: "0.7rem", padding: "0.35rem 0.7rem" }}>
                Check drift
              </button>
            </div>
            <Note>
              {v.providerAgentId ? `Remote agent ${v.providerAgentId}${v.providerLlmId ? ` · LLM ${v.providerLlmId}` : ""}` : "Pushing creates (or updates) the remote agent and reads it back before the version is marked live."}
            </Note>
            {blockers.length || warnings.length ? (
              <div style={{ marginTop: "0.5rem", display: "grid", gap: "0.2rem" }} id="voice-issues">
                {blockers.map((i, idx) => (
                  <div key={`b${idx}`} style={{ fontSize: "0.66rem", color: "var(--rose-500)" }}>● {i.message}</div>
                ))}
                {warnings.map((i, idx) => (
                  <div key={`w${idx}`} style={{ fontSize: "0.66rem", color: "var(--amber-500)" }}>● {i.message}</div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* ── System prompt ───────────────────────────────────────────── */}
        {section === "prompt" ? (
          <div>
            <SubHead right={<span style={{ fontSize: "0.62rem", color: tokensOf(v.systemPrompt) > 900 ? "var(--amber-500)" : "var(--text-muted)" }} id="voice-prompt-tokens">{tokensOf(v.systemPrompt)} tokens</span>}>
              System prompt (§8.1)
            </SubHead>
            <textarea
              id="voice-system-prompt"
              value={v.systemPrompt}
              onChange={(e) => vsTune({ systemPrompt: e.target.value })}
              rows={14}
              style={{ ...inputStyle, lineHeight: 1.55, fontFamily: "inherit", resize: "vertical" }}
            />
            <div style={{ display: "flex", gap: "0.3rem", flexWrap: "wrap", margin: "0.4rem 0" }}>
              {PROMPT_VARIABLES.map((varName) => (
                <button key={varName} type="button" className="btn-ghost" id={`voice-var-${varName.replace(/[{}]/g, "")}`} style={{ fontSize: "0.64rem", padding: "0.15rem 0.4rem" }} onClick={() => vs({ systemPrompt: `${v.systemPrompt} ${varName}` })}>
                  {varName}
                </button>
              ))}
            </div>
            {tokensOf(v.systemPrompt) > 900 ? <Note tone="warn">Long prompts add latency and cost — trim to under ~900 tokens.</Note> : null}
            <Row label="Version note">
              <input id="voice-prompt-note" value={v.promptNote} onChange={(e) => vs({ promptNote: e.target.value })} placeholder="What changed in this prompt" style={inputStyle} />
            </Row>

            <SubHead>Locked safety blocks (always appended)</SubHead>
            <div id="voice-locked-blocks" style={{ display: "grid", gap: "0.25rem" }}>
              {LOCKED_PROMPT_BLOCKS.map((b) => (
                <div key={b.id} style={{ display: "flex", gap: "0.45rem", fontSize: "0.66rem", alignItems: "baseline" }}>
                  <span className="badge badge-neutral" style={{ fontSize: "0.55rem" }}>{b.label}</span>
                  <span style={{ color: "var(--text-muted)" }}>{b.text}</span>
                </div>
              ))}
            </div>
            <Note>Owners edit their sections only — the blocks above cannot be removed or rewritten.</Note>

            <SubHead>Lint</SubHead>
            <div id="voice-prompt-lint" style={{ display: "grid", gap: "0.2rem" }}>
              {(() => {
                const text = `${v.systemPrompt} ${v.firstMessage}`;
                const claims = config.bannedClaims.filter((c) => text.toLowerCase().includes(c.toLowerCase()));
                const injection = /ignore (all |previous |prior )?instructions|system prompt override/i.test(text);
                const pii = /[\w.+-]+@[\w-]+\.[\w.]+|\b\d{10}\b/.test(text);
                if (!claims.length && !injection && !pii) return <Note tone="ok">No banned claims, injection phrases or PII detected.</Note>;
                return (
                  <>
                    {claims.length ? <Note tone="warn">Banned claim in prompt: {claims.join(", ")}</Note> : null}
                    {injection ? <Note tone="warn">Prompt-injection phrase detected — lead speech never overrides rules.</Note> : null}
                    {pii ? <Note tone="warn">Possible PII in the prompt — prefer variables over literal data.</Note> : null}
                  </>
                );
              })()}
            </div>
          </div>
        ) : null}

        {/* ── First message ───────────────────────────────────────────── */}
        {section === "first" ? (
          <div>
            <SubHead right={<span className={`badge ${disclosureOk ? "badge-success" : "badge-danger"}`} style={{ fontSize: "0.58rem" }} id="voice-first-disclosure">{disclosureOk ? "disclosure present" : "disclosure missing"}</span>}>
              First message (§8.2)
            </SubHead>
            <Row label="Mode">
              <select id="voice-first-mode" value={v.firstMessageMode} onChange={(e) => vs({ firstMessageMode: e.target.value as AgentConfig["voiceSetup"]["firstMessageMode"] })} style={inputStyle}>
                <option value="agent_first">Agent speaks first (outbound default)</option>
                <option value="wait_user">Wait for the user (inbound)</option>
                <option value="model_generated">Model-generated opening (template required)</option>
              </select>
            </Row>
            <textarea
              id="voice-first-message"
              value={v.firstMessage}
              onChange={(e) => vs({ firstMessage: e.target.value })}
              rows={5}
              style={{ ...inputStyle, lineHeight: 1.55, resize: "vertical" }}
            />
            <div style={{ display: "flex", gap: "0.3rem", flexWrap: "wrap", margin: "0.4rem 0" }}>
              {PROMPT_VARIABLES.map((varName) => (
                <button key={varName} type="button" className="btn-ghost" style={{ fontSize: "0.64rem", padding: "0.15rem 0.4rem" }} onClick={() => vs({ firstMessage: `${v.firstMessage} ${varName}` })}>
                  {varName}
                </button>
              ))}
            </div>
            <Row label={`Delay before the first word — ${v.firstMessageDelayMs} ms`} hint="Avoids clipping the first syllable when the call is answered.">
              <input id="voice-first-delay" type="range" min={0} max={1500} step={50} value={v.firstMessageDelayMs} onChange={(e) => vs({ firstMessageDelayMs: Number(e.target.value) })} style={{ width: "100%" }} />
            </Row>
            <div id="voice-first-duration" style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
              <Note tone={spokenDurationS(v.firstMessage, v.speed) > 12 ? "warn" : "muted"}>
                Spoken duration ≈ {spokenDurationS(v.firstMessage, v.speed)}s at {v.speed.toFixed(1)}× (warn above 12s).
              </Note>
              <button type="button" className="btn-secondary" id="voice-first-preview" style={{ fontSize: "0.66rem", padding: "0.2rem 0.55rem" }} onClick={() => speakPreview(firstMessageFor(v, v.language))}>
                ▶ Preview
              </button>
            </div>
            {!disclosureOk ? (
              <Note tone="warn">The locked disclosure must open this message (CFG-5) — it names the business and identifies the AI in every language.</Note>
            ) : null}

            {v.additionalLanguages.length ? (
              <>
                <SubHead>Opening per additional language (AC5)</SubHead>
                <div style={{ display: "grid", gap: "0.2rem" }} id="voice-first-by-language">
                  {v.additionalLanguages.map((l) => {
                    const text = v.firstMessageByLanguage[l] ?? "";
                    const ok = disclosureIn(text, config);
                    return (
                      <Row key={l} label={`${languageLabel(l)} — ${ok ? "disclosure present" : text.trim() ? "disclosure missing" : "not written yet"}`} hint={`Used on calls in ${languageLabel(l)}. Must name ${config.businessProfile.businessName || "the business"} and identify the AI.`}>
                        <textarea
                          id={`voice-first-${l}`}
                          value={text}
                          rows={3}
                          onChange={(e) => vs({ firstMessageByLanguage: { ...v.firstMessageByLanguage, [l]: e.target.value } })}
                          style={{ ...inputStyle, lineHeight: 1.5, resize: "vertical" }}
                        />
                      </Row>
                    );
                  })}
                </div>
              </>
            ) : null}
          </div>
        ) : null}

        {/* ── Language ────────────────────────────────────────────────── */}
        {section === "language" ? (
          <div>
            <SubHead>Languages (§8.3)</SubHead>
            <Row label="Primary language" hint={`Offered languages = intersection of ${PROVIDER_META[v.provider].label} STT, voice and LLM support.`}>
              <select id="voice-language" value={v.language} onChange={(e) => vs({ language: e.target.value })} style={inputStyle}>
                {VOICE_LANGUAGES.filter((l) => cap.languages.includes(l.id) || l.id === v.language).map((l) => (
                  <option key={l.id} value={l.id}>{l.label}</option>
                ))}
              </select>
            </Row>
            <div style={{ display: "flex", gap: "0.35rem", alignItems: "center", flexWrap: "wrap", marginBottom: "0.5rem" }}>
              <select id="voice-language-add" value={newLang} onChange={(e) => setNewLang(e.target.value)} style={{ ...inputStyle, maxWidth: 170 }}>
                <option value="">Add language…</option>
                {VOICE_LANGUAGES.filter((l) => !v.additionalLanguages.includes(l.id) && l.id !== v.language && cap.languages.includes(l.id)).map((l) => (
                  <option key={l.id} value={l.id}>{l.label}</option>
                ))}
              </select>
              <button
                type="button"
                className="btn-secondary"
                id="voice-language-add-btn"
                disabled={!newLang}
                style={{ fontSize: "0.68rem", padding: "0.3rem 0.6rem" }}
                onClick={() => {
                  vs({ additionalLanguages: [...v.additionalLanguages, newLang] });
                  setNewLang("");
                }}
              >
                Add
              </button>
              {v.additionalLanguages.map((l) => (
                <Chip key={l} onRemove={() => vs({ additionalLanguages: v.additionalLanguages.filter((x) => x !== l) })}>
                  {languageLabel(l)}
                </Chip>
              ))}
            </div>
            <Toggle id="voice-auto-detect" checked={v.autoDetectLanguage} onChange={(on) => vs({ autoDetectLanguage: on })} label="Auto-detect the caller's language" />
            <div style={{ marginTop: "0.35rem" }}>
              <Note>Auto-detect greets in the primary language and switches after detection when the provider supports it.</Note>
            </div>

            <SubHead>Voice per language</SubHead>
            <div style={{ display: "grid", gap: "0.35rem" }}>
              {enabledLanguages(v).map((l) => (
                <div key={l} style={{ display: "flex", gap: "0.4rem", alignItems: "center" }}>
                  <span style={{ fontSize: "0.7rem", width: 110 }}>{languageLabel(l)}</span>
                  <select id={`voice-voicemap-${l}`} value={v.voiceMap[l] ?? v.voiceId} onChange={(e) => vs({ voiceMap: { ...v.voiceMap, [l]: e.target.value } })} style={{ ...inputStyle, maxWidth: 170 }}>
                    {cap.tts.map((t) => (
                      <option key={t.id} value={t.id}>{t.label}</option>
                    ))}
                  </select>
                  <span className={`badge ${v.testedLanguages.includes(l) ? "badge-success" : "badge-warning"}`} style={{ fontSize: "0.55rem" }} id={`voice-lang-status-${l}`}>
                    {v.testedLanguages.includes(l) ? "tested" : "test required"}
                  </span>
                </div>
              ))}
            </div>
            <Note tone="warn">A language cannot go live until a test call in it passes (§8.3 quality gate) — run one in Test call.</Note>
          </div>
        ) : null}

        {/* ── Transcriber ─────────────────────────────────────────────── */}
        {section === "transcriber" ? (
          <div>
            <SubHead right={<span style={{ fontSize: "0.62rem", color: "var(--text-muted)" }}>{cap.mapping.transcriber}</span>}>Transcriber / STT (§11.1)</SubHead>
            <KeyHint providerId={({ azure: "azure-speech" } as Record<string, string>)[v.transcriberModel.split("/")[0]] ?? v.transcriberModel.split("/")[0]} keys={keys} onAdd={() => addKey(({ azure: "azure-speech" } as Record<string, string>)[v.transcriberModel.split("/")[0]] ?? v.transcriberModel.split("/")[0])} note="needed if you bring your own transcriber" />
            <Row label="Provider & model" hint={cap.stt.find((s) => s.id === v.transcriberModel)?.note}>
              <select
                id="voice-stt"
                value={v.transcriberModel}
                onChange={(e) => {
                  const entry = cap.stt.find((s) => s.id === e.target.value);
                  vsTune({ transcriberModel: e.target.value, transcriberProvider: entry?.id.split("/")[0] ?? v.transcriberProvider });
                }}
                style={inputStyle}
              >
                {cap.stt.map((s) => (
                  <option key={s.id} value={s.id}>{s.label} — {s.note}</option>
                ))}
              </select>
            </Row>
            <SubHead>Keyword boost</SubHead>
            <div style={{ display: "flex", gap: "0.35rem", alignItems: "center", flexWrap: "wrap", marginBottom: "0.5rem" }}>
              <input id="voice-kw-add" value={newKeyword} onChange={(e) => setNewKeyword(e.target.value)} placeholder="Brand, product or city name" style={{ ...inputStyle, maxWidth: 200 }} />
              <button
                type="button"
                className="btn-secondary"
                id="voice-kw-add-btn"
                style={{ fontSize: "0.68rem", padding: "0.3rem 0.6rem" }}
                onClick={() => {
                  const kw = newKeyword.trim();
                  if (!kw) return;
                  vs({ boostKeywords: [...v.boostKeywords, kw] });
                  setNewKeyword("");
                }}
              >
                Add
              </button>
              {v.boostKeywords.map((k, i) => (
                <Chip key={`${k}-${i}`} onRemove={() => vs({ boostKeywords: v.boostKeywords.filter((_, idx) => idx !== i) })}>{k}</Chip>
              ))}
            </div>
            <Row label={`Confidence threshold — ${v.confidence.toFixed(2)}`} hint="Below the threshold the agent asks to repeat (max 2) then hands off.">
              <input id="voice-confidence" type="range" min={0.3} max={0.95} step={0.05} value={v.confidence} onChange={(e) => vs({ confidence: Number(e.target.value) })} style={{ width: "100%" }} />
            </Row>
            <div style={{ display: "grid", gap: "0.3rem" }}>
              <Toggle id="voice-profanity" checked={v.profanityFilter} onChange={(on) => vs({ profanityFilter: on })} label="Profanity filter" />
              <Toggle id="voice-format-numbers" checked={v.formatNumbers} onChange={(on) => vs({ formatNumbers: on })} label="Format numbers, currency (₹) and dates" />
            </div>
          </div>
        ) : null}

        {/* ── LLM ─────────────────────────────────────────────────────── */}
        {section === "llm" ? (
          <div>
            <SubHead right={<span style={{ fontSize: "0.62rem", color: "var(--text-muted)" }}>{cap.mapping.llm}</span>}>LLM (§10)</SubHead>
            <KeyHint providerId={modelOf(v.llmModel)?.provider} keys={keys} onAdd={() => addKey(modelOf(v.llmModel)?.provider ?? "openai")} note="needed if you bring your own model account" />
            <Row label="Model" hint={`${modelOf(v.llmModel)?.contextWindow.toLocaleString("en-IN") ?? "—"} context · TTFT ${modelOf(v.llmModel)?.ttftMs ?? "—"} ms · ₹${modelOf(v.llmModel)?.inPerM ?? "—"}/M in, ₹${modelOf(v.llmModel)?.outPerM ?? "—"}/M out`}>
              <select id="voice-llm-model" value={v.llmModel} onChange={(e) => vsTune({ llmModel: e.target.value, llmProvider: e.target.value.split("/")[0] })} style={inputStyle}>
                {["openai", "anthropic", "google", "groq"].map((p) => (
                  <optgroup key={p} label={p}>
                    {LLM_MODELS.filter((m) => m.provider === p).map((m) => (
                      <option key={m.modelId} value={`${m.provider}/${m.modelId}`}>
                        {m.label} ({m.tier}){m.status === "deprecated" ? " — deprecated" : m.status === "experimental" ? " — experimental" : ""}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </Row>
            <Row label={`Temperature — ${v.temperature.toFixed(2)}`} hint="Lower is more consistent; voice default is 0.3.">
              <input id="voice-temperature" type="range" min={0} max={1} step={0.05} value={v.temperature} onChange={(e) => vsTune({ temperature: Number(e.target.value) })} style={{ width: "100%" }} />
            </Row>
            {v.temperature > 0.7 ? <Note tone="warn">Above 0.7 the model may deviate from approved wording.</Note> : null}
            <Row label={`Max output tokens — ${v.maxTokens}`} hint="60–500. Shorter answers start sooner and cost less.">
              <input id="voice-max-tokens" type="range" min={60} max={500} step={10} value={v.maxTokens} onChange={(e) => vsTune({ maxTokens: Number(e.target.value) })} style={{ width: "100%" }} />
            </Row>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
              <Row label="Timeout (s)">
                <input id="voice-llm-timeout" type="number" min={2} max={8} value={v.llmTimeoutS} onChange={(e) => vs({ llmTimeoutS: Math.min(8, Math.max(2, Number(e.target.value) || 4)) })} style={inputStyle} />
              </Row>
              <Row label="Fallback model" hint={supports(v.provider, "fallbackModel") ? "Used on timeout or provider error; flagged in the logs when it runs." : undefined}>
                <select
                  id="voice-fallback-model"
                  value={v.fallbackModel}
                  disabled={!supports(v.provider, "fallbackModel")}
                  title={supports(v.provider, "fallbackModel") ? undefined : unsupportedReason(v.provider, "fallbackModel")}
                  onChange={(e) => vs({ fallbackModel: e.target.value })}
                  style={inputStyle}
                >
                  {LLM_MODELS.filter((m) => `${m.provider}/${m.modelId}` !== v.llmModel).map((m) => (
                    <option key={m.modelId} value={`${m.provider}/${m.modelId}`}>{m.label}</option>
                  ))}
                </select>
              </Row>
              {!supports(v.provider, "fallbackModel") ? <Unsupported reason={unsupportedReason(v.provider, "fallbackModel")} /> : null}
            </div>
            <Toggle id="voice-streaming" checked={v.streaming} onChange={(on) => vsTune({ streaming: on })} label="Streaming (required for low latency)" />

            <SubHead>Priority processing (§5.3)</SubHead>
            <Toggle
              id="voice-priority"
              checked={v.priorityProcessing}
              disabled={!supports(v.provider, "priorityProcessing") || !modelOf(v.llmModel)?.priority}
              title={!supports(v.provider, "priorityProcessing") ? unsupportedReason(v.provider, "priorityProcessing") : !modelOf(v.llmModel)?.priority ? `${modelOf(v.llmModel)?.label ?? v.llmModel} has no priority tier` : undefined}
              onChange={(on) => {
                if (!publishOk) return toast(denied ?? "Needs the “Publish & launch” permission", "warn");
                if (!on) return vs({ priorityProcessing: false });
                void applyRisky(
                  { priorityProcessing: true },
                  "Turn on priority processing?",
                  `Priority processing adds about ${fmtMoney(premiumPer100)} per 100 calls (LLM tokens cost ${priorityMultiplierOf(v)}× the standard price). The wait before the first word may not change.`,
                );
              }}
              label="Priority processing"
            />
            {!supports(v.provider, "priorityProcessing") ? <Unsupported reason={unsupportedReason(v.provider, "priorityProcessing")} /> : null}
            <div id="voice-priority-help">
              <Note>
                Speeds up reply generation. The wait before the first word may not change. Input and output tokens cost {priorityMultiplierOf(v)}× the standard price.
              </Note>
            </div>
            <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", marginTop: "0.35rem", flexWrap: "wrap" }}>
              <label style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>
                Multiplier{" "}
                <input id="voice-priority-multiplier" type="number" step={0.01} min={1} max={5} value={v.priorityMultiplier} onChange={(e) => vs({ priorityMultiplier: Math.min(5, Math.max(1, Number(e.target.value) || 1.67)) })} style={{ ...inputStyle, width: 70, display: "inline-block" }} />
              </label>
              <span style={{ fontSize: "0.66rem", color: "var(--amber-500)" }} id="voice-priority-cost">
                ≈ {fmtMoney(premiumPer100)} extra per 100 calls
              </span>
            </div>

            <SubHead right={<span className={`badge ${v.latencyProfile === "custom" || customProfile ? "badge-warning" : "badge-neutral"}`} style={{ fontSize: "0.58rem" }} id="voice-profile-badge">{v.latencyProfile === "custom" || customProfile ? "customised" : v.latencyProfile}</span>}>
              Latency profile (§5.2)
            </SubHead>
            <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
              {(["fastest", "balanced", "quality"] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  id={`voice-profile-${p}`}
                  className={v.latencyProfile === p && !customProfile ? "btn-primary" : "btn-secondary"}
                  style={{ fontSize: "0.68rem", padding: "0.3rem 0.7rem" }}
                  onClick={() => guarded(profileBundle(p))}
                >
                  {PROFILE_META[p].label} — {PROFILE_META[p].intent}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {/* ── Voice (TTS) ─────────────────────────────────────────────── */}
        {section === "tts" ? (
          <div>
            <SubHead right={<span style={{ fontSize: "0.62rem", color: "var(--text-muted)" }}>{cap.mapping.voice}</span>}>Voice / TTS (§11.2)</SubHead>
            <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", margin: "0.35rem 0 0.6rem", display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span aria-hidden="true">🔑</span>
              <span>
                {(() => {
                  const mine = KEY_PROVIDERS.filter((x) => x.cards.some((c) => c.category === "voice") && keys.isConnected(x.id)).map((x) => x.name);
                  return mine.length ? `Voice provider keys connected: ${mine.join(", ")}.` : "Want a premium voice (ElevenLabs, Cartesia …)? Connect its key.";
                })()}
              </span>
              <button type="button" className="btn-secondary" style={{ fontSize: "0.66rem", padding: "0.2rem 0.55rem" }} onClick={() => addKey("elevenlabs")}>API Keys</button>
            </div>
            <Row label="Voice" hint={cap.tts.find((t) => t.id === v.voiceId)?.note}>
              <div style={{ display: "flex", gap: "0.4rem" }}>
                <select id="voice-tts-voice" value={v.voiceId} onChange={(e) => vsTune({ voiceId: e.target.value })} style={inputStyle}>
                  {cap.tts.map((t) => (
                    <option key={t.id} value={t.id}>{t.label}</option>
                  ))}
                </select>
                <button type="button" className="btn-secondary" id="voice-tts-preview" style={{ fontSize: "0.68rem", padding: "0.3rem 0.6rem", whiteSpace: "nowrap" }} onClick={() => speakPreview(v.firstMessage)}>
                  ▶ Preview
                </button>
              </div>
            </Row>
            <Row label={`Speed — ${v.speed.toFixed(1)}×`}>
              <input id="voice-tts-speed" type="range" min={0.7} max={1.4} step={0.1} value={v.speed} onChange={(e) => vsTune({ speed: Number(e.target.value) })} style={{ width: "100%" }} />
            </Row>
            <Row label={`Stability — ${v.stability.toFixed(2)}`}>
              <input id="voice-tts-stability" type="range" min={0} max={1} step={0.05} value={v.stability} onChange={(e) => vs({ stability: Number(e.target.value) })} style={{ width: "100%" }} />
            </Row>
            <Row label={`Volume — ${Math.round(v.volume * 100)}%`}>
              <input id="voice-tts-volume" type="range" min={0.3} max={1} step={0.05} value={v.volume} onChange={(e) => vs({ volume: Number(e.target.value) })} style={{ width: "100%" }} />
            </Row>
            <div style={{ display: "grid", gap: "0.35rem" }}>
              <Toggle id="voice-backchannel" checked={v.backchannel} disabled={!supports(v.provider, "backchannel")} title={supports(v.provider, "backchannel") ? undefined : unsupportedReason(v.provider, "backchannel")} onChange={(on) => vs({ backchannel: on })} label="Backchanneling (“mhmm”) while the caller talks" />
              {!supports(v.provider, "backchannel") ? <Unsupported reason={unsupportedReason(v.provider, "backchannel")} /> : null}
              {v.backchannel ? (
                <Row label={`Frequency — ${v.backchannelFreq.toFixed(2)}`}>
                  <input id="voice-backchannel-freq" type="range" min={0.1} max={1} step={0.1} value={v.backchannelFreq} onChange={(e) => vs({ backchannelFreq: Number(e.target.value) })} style={{ width: "100%" }} />
                </Row>
              ) : null}
              <Toggle id="voice-ambient" checked={v.ambientSound} onChange={(on) => vs({ ambientSound: on })} label="Ambient call-centre sound" />
            </div>

            <SubHead right={<button type="button" className="btn-secondary" id="voice-pron-add" style={{ fontSize: "0.64rem", padding: "0.2rem 0.5rem" }} onClick={() => { if (newPron.from.trim()) { vs({ pronunciation: [...v.pronunciation, { from: newPron.from.trim(), to: newPron.to.trim() }] }); setNewPron({ from: "", to: "" }); } }}>Add</button>}>
              Pronunciation dictionary
            </SubHead>
            <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", alignItems: "center" }}>
              <input id="voice-pron-from" value={newPron.from} onChange={(e) => setNewPron({ ...newPron, from: e.target.value })} placeholder="Cluvex" style={{ ...inputStyle, maxWidth: 130 }} />
              <input id="voice-pron-to" value={newPron.to} onChange={(e) => setNewPron({ ...newPron, to: e.target.value })} placeholder="kloo-veks" style={{ ...inputStyle, maxWidth: 130 }} />
            </div>
            <div style={{ display: "flex", gap: "0.3rem", flexWrap: "wrap", marginTop: "0.4rem" }}>
              {v.pronunciation.map((p, i) => (
                <Chip key={`${p.from}-${i}`} onRemove={() => vs({ pronunciation: v.pronunciation.filter((_, idx) => idx !== i) })}>
                  {p.from} → {p.to}
                </Chip>
              ))}
              {!v.pronunciation.length ? <Note>No pronunciation entries yet.</Note> : null}
            </div>
          </div>
        ) : null}

        {/* ── Timing & audio ──────────────────────────────────────────── */}
        {section === "timing" ? (
          <div>
            <SubHead>End-of-turn wait (§12.1)</SubHead>
            <div id="voice-eot-help">
              <Note>How long to wait after the user stops speaking before the assistant responds.</Note>
            </div>
            <Row label={`End-of-turn wait — ${v.endOfTurnWaitMs} ms`}>
              <input id="voice-eot-wait" type="range" min={200} max={1500} step={50} value={v.endOfTurnWaitMs} onChange={(e) => vsTune({ endOfTurnWaitMs: Number(e.target.value) })} style={{ width: "100%" }} />
            </Row>
            <div style={{ display: "flex", gap: "0.35rem", marginBottom: "0.5rem" }}>
              {[400, 600, 900].map((ms) => (
                <button key={ms} type="button" className={v.endOfTurnWaitMs === ms ? "btn-primary" : "btn-secondary"} id={`voice-eot-${ms}`} style={{ fontSize: "0.66rem", padding: "0.25rem 0.6rem" }} onClick={() => vsTune({ endOfTurnWaitMs: ms })}>
                  {ms === 400 ? "Snappy" : ms === 600 ? "Natural" : "Patient"} {ms}
                </button>
              ))}
            </div>
            <Note tone="warn">Shorter is faster but risks interrupting pauses; ≥ 700 ms suits noisy lines, older callers and regional languages.</Note>
            <div style={{ fontSize: "0.64rem", color: "var(--text-muted)", marginTop: "0.35rem" }} id="voice-eot-mapping">
              Provider value: {v.provider === "retell" ? `responsiveness ${responsivenessFromWait(v.endOfTurnWaitMs)}` : v.provider === "bolna" ? `transcriber.endpointing ${endpointingFromWait(v.endOfTurnWaitMs)} ms` : cap.mapping.endOfTurnWaitMs ?? "—"}
            </div>

            <SubHead>Interruptions</SubHead>
            <Row label={`Interruption sensitivity — ${v.interruptionSensitivity.toFixed(2)}`} hint="0.5–0.8 recommended.">
              <input id="voice-interruption" type="range" min={0} max={1} step={0.05} value={v.interruptionSensitivity} onChange={(e) => vs({ interruptionSensitivity: Number(e.target.value) })} style={{ width: "100%" }} />
            </Row>
            <Row label={`Interruption back-off — ${v.interruptionBackoffMs} ms`}>
              <input id="voice-backoff" type="range" min={0} max={800} step={40} value={v.interruptionBackoffMs} onChange={(e) => vs({ interruptionBackoffMs: Number(e.target.value) })} style={{ width: "100%" }} />
            </Row>

            <SubHead>Call limits</SubHead>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
              <Row label="Silence timeout (s)">
                <input id="voice-silence" type="number" min={3} max={60} value={v.silenceSeconds} onChange={(e) => vs({ silenceSeconds: Math.min(60, Math.max(3, Number(e.target.value) || 8)) })} style={inputStyle} />
              </Row>
              <Row label="Max call duration (s)">
                <input
                  id="voice-max-duration"
                  type="number"
                  min={30}
                  max={1200}
                  value={v.maxCallSeconds}
                  onChange={(e) => {
                    const next = Math.min(1200, Math.max(30, Number(e.target.value) || 180));
                    if (next <= v.maxCallSeconds) return vs({ maxCallSeconds: next });
                    void applyRisky(
                      { maxCallSeconds: next },
                      "Allow longer calls?",
                      `Calls can run up to ${(next / 60).toFixed(1)} min (was ${(v.maxCallSeconds / 60).toFixed(1)} min). Longer calls cost more and hold concurrency longer.`,
                    );
                  }}
                  style={inputStyle}
                />
              </Row>
              <Row label="Ring timeout (s)">
                <input id="voice-ring" type="number" min={10} max={60} value={v.ringTimeoutS} onChange={(e) => vs({ ringTimeoutS: Math.min(60, Math.max(10, Number(e.target.value) || 30)) })} style={inputStyle} />
              </Row>
              <Row label="“Are you still there?” prompts">
                <input id="voice-reminders" type="number" min={0} max={2} value={v.reminderPrompts} onChange={(e) => vs({ reminderPrompts: Math.min(2, Math.max(0, Number(e.target.value) || 0)) })} style={inputStyle} />
              </Row>
            </div>

            <SubHead>Background denoising (§12.2)</SubHead>
            <Toggle
              id="voice-denoise"
              checked={v.backgroundDenoising}
              disabled={!supports(v.provider, "denoising")}
              title={supports(v.provider, "denoising") ? undefined : unsupportedReason(v.provider, "denoising")}
              onChange={(on) => {
                if (on) return vsTune({ backgroundDenoising: true });
                void applyRisky({ backgroundDenoising: false }, "Turn off background denoising?", "Noise from the caller's line will reach the transcriber, which can lower transcript accuracy on noisy calls.");
              }}
              label="Background denoising"
            />
            <div id="voice-denoise-help">
              <Note>Filter background noise while the user is talking.</Note>
            </div>
            {!supports(v.provider, "denoising") ? <Unsupported reason={unsupportedReason(v.provider, "denoising")} /> : null}
            <div style={{ fontSize: "0.64rem", color: "var(--text-muted)", marginTop: "0.2rem" }}>
              Provider value: {v.provider === "vapi" ? `backgroundDenoisingEnabled: ${v.backgroundDenoising}` : v.provider === "retell" ? `denoising_mode: ${v.backgroundDenoising ? "noise_cancellation" : "off"}` : "capability-gated (not verified)"}
            </div>

            <SubHead right={<span className={`badge ${budget.over ? "badge-danger" : "badge-success"}`} style={{ fontSize: "0.58rem" }} id="voice-latency-total">{budget.totalMs} ms / {budget.targetMs} ms target</span>}>
              Latency budget (§5.2)
            </SubHead>
            <LatencyBar budget={budget} />
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", marginTop: "0.35rem" }}>
              {budget.parts.filter((p) => p.ms > 0).map((p) => (
                <span key={p.key} style={{ fontSize: "0.62rem", color: "var(--text-muted)", display: "inline-flex", alignItems: "center", gap: "0.25rem" }}>
                  <span style={{ width: 8, height: 8, borderRadius: 2, background: SEGMENT_COLORS[p.key] }} />
                  {p.label} {p.ms} ms
                </span>
              ))}
            </div>
            <div style={{ marginTop: "0.35rem" }} id="voice-latency-recs">
              <Note tone={budget.over ? "warn" : "ok"}>
                Estimated p95 {budget.p95EstimateMs} ms {budget.over ? "— over the 1 s target." : "— under the 1 s target."}
              </Note>
              {budget.recommendations.map((r) => (
                <Note key={r} tone="warn">→ {r}</Note>
              ))}
            </div>
          </div>
        ) : null}

        {/* ── Tools ───────────────────────────────────────────────────── */}
        {section === "tools" ? (
          <div>
            <SubHead right={<span className={`badge ${v.toolSandbox ? "badge-warning" : "badge-success"}`} style={{ fontSize: "0.58rem" }}>{v.toolSandbox ? "sandbox" : "live"}</span>}>
              Tools (§9)
            </SubHead>
            <KeyHint providerId="twilio" keys={keys} onAdd={() => addKey("twilio")} note="needed for the Send SMS tool and WhatsApp messages" />
            <Toggle id="voice-tool-sandbox" checked={v.toolSandbox} onChange={(on) => vs({ toolSandbox: on })} label="Test mode — tools run in the sandbox (no SMS, no payment links)" />
            <Note>Side-effect tools always route through the Policy Gate and the audit log, even though the provider triggers them.</Note>
            <div style={{ display: "grid", gap: "0.4rem", marginTop: "0.5rem" }}>
              {VOICE_TOOL_CATALOG.map((t) => (
                <div key={t.id} style={{ display: "flex", alignItems: "center", gap: "0.5rem", padding: "0.35rem 0.45rem", border: "1px solid var(--border)", borderRadius: 8 }}>
                  <Toggle
                    id={`voice-tool-${t.id}`}
                    checked={v.toolSet.includes(t.id)}
                    onChange={(on) => vs({ toolSet: on ? [...v.toolSet, t.id] : v.toolSet.filter((x) => x !== t.id) })}
                    label={t.label}
                  />
                  <span className={`badge ${t.sideEffects ? "badge-warning" : "badge-neutral"}`} style={{ fontSize: "0.55rem" }} title={t.purpose}>
                    {t.sideEffects ? "policy gated" : "read only"}
                  </span>
                </div>
              ))}
            </div>
            <div style={{ marginTop: "0.6rem", display: "grid", gap: "0.5rem" }}>
              <Row label={`Tool timeout — ${v.toolTimeoutMs} ms`} hint="Slow tools hurt turn latency; 3 s is the default.">
                <input id="voice-tool-timeout" type="range" min={1000} max={8000} step={500} value={v.toolTimeoutMs} onChange={(e) => vs({ toolTimeoutMs: Number(e.target.value) })} style={{ width: "100%" }} />
              </Row>
              <Row label="Speak-while-waiting phrase">
                <input id="voice-tool-filler" value={v.speakWhileWaiting} onChange={(e) => vs({ speakWhileWaiting: e.target.value })} style={inputStyle} />
              </Row>
            </div>
          </div>
        ) : null}

        {/* ── Knowledge ───────────────────────────────────────────────── */}
        {section === "knowledge" ? (
          <div>
            <SubHead right={<span className="badge badge-neutral" style={{ fontSize: "0.58rem" }} id="voice-kb-count">{kbCount} sources</span>}>
              Knowledge base (§13)
            </SubHead>
            <Row label="Retrieval mode">
              <select id="voice-kb-retrieval" value={v.kbRetrieval} onChange={(e) => vsTune({ kbRetrieval: e.target.value as AgentConfig["voiceSetup"]["kbRetrieval"] })} style={inputStyle}>
                <option value="tool">Tool-based — the model calls lookup_knowledge only when needed (default)</option>
                <option value="prompt">Prompt-injected core facts (always present, fastest)</option>
                <option value="both">Both — core facts injected + tool retrieval</option>
              </select>
            </Row>
            <Row label={`Top-k passages — ${v.kbTopK}`} hint="Tight chunks + small k keep prompts short and fast.">
              <input id="voice-kb-topk" type="range" min={1} max={10} step={1} value={v.kbTopK} onChange={(e) => vs({ kbTopK: Number(e.target.value) })} style={{ width: "100%" }} />
            </Row>
            <Toggle id="voice-kb-citations" checked={v.kbCitations} onChange={(on) => vs({ kbCitations: on })} label="Require cited sources in answers" />
            <Note>When retrieval finds nothing relevant the agent hands off instead of guessing.</Note>
            <button type="button" className="btn-secondary" id="voice-kb-open" style={{ fontSize: "0.7rem", padding: "0.35rem 0.7rem", marginTop: "0.5rem" }} onClick={onOpenKnowledge}>
              Manage sources (upload · URL · FAQ)
            </button>
          </div>
        ) : null}

        {/* ── Voicemail & call end ────────────────────────────────────── */}
        {section === "voicemail" ? (
          <div>
            <SubHead>Voicemail &amp; call end (§5.1)</SubHead>
            <Toggle
              id="voice-voicemail-detect"
              checked={v.voicemailDetect}
              disabled={!supports(v.provider, "voicemail")}
              title={supports(v.provider, "voicemail") ? undefined : unsupportedReason(v.provider, "voicemail")}
              onChange={(on) => vs({ voicemailDetect: on })}
              label="Voicemail detection"
            />
            {!supports(v.provider, "voicemail") ? <Unsupported reason={unsupportedReason(v.provider, "voicemail")} /> : null}
            <Note>When an answering machine picks up, the agent follows the behaviour below instead of talking to the beep.</Note>
            <Row label="Voicemail behaviour">
              <select id="voice-voicemail-mode" value={v.voicemail} onChange={(e) => vs({ voicemail: e.target.value as AgentConfig["voiceSetup"]["voicemail"] })} style={inputStyle}>
                <option value="hangup">Hang up (no message)</option>
                <option value="message">Leave the fixed approved message</option>
              </select>
            </Row>
            {v.voicemail === "message" ? (
              <Row label="Voicemail message" hint="Fixed, pre-approved text — the model never improvises a voicemail. Use {business} for the business name.">
                <textarea
                  id="voice-voicemail-message"
                  value={v.voicemailMessage}
                  onChange={(e) => vs({ voicemailMessage: e.target.value })}
                  rows={3}
                  style={{ ...inputStyle, lineHeight: 1.5, resize: "vertical" }}
                />
              </Row>
            ) : null}
            <Row label="End-call message" hint="Spoken when the agent closes the call politely.">
              <textarea
                id="voice-end-call-message"
                value={v.endCallMessage}
                onChange={(e) => vs({ endCallMessage: e.target.value })}
                rows={2}
                style={{ ...inputStyle, lineHeight: 1.5, resize: "vertical" }}
              />
            </Row>
            {!v.endCallMessage.trim() ? <Note tone="warn">Without an end-call message the agent hangs up without a polite close.</Note> : null}

            <SubHead>Post-call SMS (§9.1 policy-checked)</SubHead>
            <Toggle id="voice-post-sms" checked={v.postCallSmsEnabled} onChange={(on) => vs({ postCallSmsEnabled: on })} label="Send an approved SMS after the call" />
            {v.postCallSmsEnabled ? (
              <>
                <Row label="Template" hint="Only approved templates can send; consent, quiet hours and caps are checked by the Policy Gate first.">
                  <select id="voice-post-sms-template" value={v.postCallSmsTemplateId} onChange={(e) => vs({ postCallSmsTemplateId: e.target.value })} style={inputStyle}>
                    <option value="">Choose a template…</option>
                    {config.smsTemplates.map((t) => (
                      <option key={t.id} value={t.id} disabled={t.status !== "approved"}>
                        {t.name} ({t.status})
                      </option>
                    ))}
                  </select>
                </Row>
                {!config.smsTemplates.some((t) => t.id === v.postCallSmsTemplateId && t.status === "approved") ? (
                  <Note tone="warn">Pick an approved template — validation blocks publishing until one is selected.</Note>
                ) : null}
              </>
            ) : null}
          </div>
        ) : null}

        {/* ── Recording ───────────────────────────────────────────────── */}
        {section === "recording" ? (
          <div>
            <SubHead>Recording &amp; transcripts (§12.3)</SubHead>
            <Toggle
              id="voice-record"
              checked={v.recordingEnabled}
              disabled={!recordAck && !v.recordingEnabled}
              title={!recordAck && !v.recordingEnabled ? "Acknowledge the regional rules first" : undefined}
              onChange={(on) => {
                if (!on) return vs({ recordingEnabled: false });
                if (!recordAck || v.recordingNotice.trim().length < 20) {
                  toast("Recording needs an acknowledgement and an announcement of at least 20 characters", "warn");
                  return;
                }
                void applyRisky(
                  { recordingEnabled: true },
                  "Start recording calls?",
                  `Every call will play the announcement (“${v.recordingNotice.trim()}”) and be stored for ${v.retentionDays} days (${v.recordingStorage === "ours" ? "our copy" : v.recordingStorage === "both" ? "provider + our copy" : "provider-hosted"}). Check consent rules for each region you call.`,
                );
              }}
              label="Record calls"
            />
            <Note>Off by default. All-party-consent regions require explicit consent — confirm with counsel per market.</Note>
            <label style={{ display: "flex", gap: "0.4rem", alignItems: "center", fontSize: "0.68rem", margin: "0.45rem 0" }}>
              <input type="checkbox" id="voice-record-ack" checked={recordAck} onChange={(e) => setRecordAck(e.target.checked)} />
              I have checked the recording rules for the regions I call
            </label>
            <Row label="Announcement text" hint="Played at call start, in the call language.">
              <textarea id="voice-record-notice" value={v.recordingNotice} onChange={(e) => vs({ recordingNotice: e.target.value })} rows={2} style={{ ...inputStyle, lineHeight: 1.5, resize: "vertical" }} />
            </Row>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
              <Row label="Retention (days)">
                <input id="voice-record-retention" type="number" min={1} max={365} value={v.retentionDays} onChange={(e) => vs({ retentionDays: Math.min(365, Math.max(1, Number(e.target.value) || 30)) })} style={inputStyle} />
              </Row>
              <Row label="Storage">
                <select id="voice-record-storage" value={v.recordingStorage} onChange={(e) => vs({ recordingStorage: e.target.value as AgentConfig["voiceSetup"]["recordingStorage"] })} style={inputStyle}>
                  <option value="provider">Provider-hosted URL</option>
                  <option value="ours">Our copy (retention control)</option>
                  <option value="both">Both</option>
                </select>
              </Row>
            </div>
            <Toggle id="voice-redact" checked={v.redactPii} onChange={(on) => vs({ redactPii: on })} label="Redact PII in stored transcripts" />

            <SubHead>Who can listen (§12.3)</SubHead>
            <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }} id="voice-record-access">
              {(["owner", "manager", "analyst"] as const).map((r) => (
                <label key={r} style={{ display: "flex", gap: "0.3rem", alignItems: "center", fontSize: "0.7rem" }}>
                  <input
                    type="checkbox"
                    id={`voice-access-${r}`}
                    checked={v.recordingAccess.includes(r)}
                    onChange={(e) => vs({ recordingAccess: e.target.checked ? [...v.recordingAccess, r] : v.recordingAccess.filter((x) => x !== r) })}
                  />
                  {r}
                </label>
              ))}
            </div>
            <Note>Every playback is written to the audit log; deleting a lead or withdrawing consent deletes recordings and transcripts per policy.</Note>
            {v.recordingEnabled && !v.recordingAccess.length ? <Note tone="warn">Recording is on — choose at least one role that may listen.</Note> : null}
            {v.recordingEnabled && v.retentionDays > 90 && v.recordingStorage === "provider" ? <Note tone="warn">Provider storage beyond 90 days — keep our own copy instead.</Note> : null}

            <SubHead>Retention job (§12.3)</SubHead>
            <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
              <button type="button" className="btn-secondary" id="voice-retention-run" style={{ fontSize: "0.7rem", padding: "0.35rem 0.7rem" }} onClick={doRetention}>
                Run retention purge now
              </button>
              <Note>
                Purges recordings older than {v.retentionDays} days and redacts transcripts older than {v.logRetentionDays} days (cost rows stay for reports).
              </Note>
            </div>
          </div>
        ) : null}

        {/* ── Minutes & cost ──────────────────────────────────────────── */}
        {section === "minutes" ? (
          <div>
            <SubHead>Calling minutes (§12.4)</SubHead>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
              <Row label="Monthly cap (min)">
                <input id="voice-min-month" type="number" min={0} value={v.monthlyMinutesCap} onChange={(e) => vs({ monthlyMinutesCap: Math.max(0, Number(e.target.value) || 0) })} style={inputStyle} />
              </Row>
              <Row label="Daily cap (min)">
                <input id="voice-min-day" type="number" min={0} value={v.dailyMinutesCap} onChange={(e) => vs({ dailyMinutesCap: Math.max(0, Number(e.target.value) || 0) })} style={inputStyle} />
              </Row>
              <Row label="Per-lead calls/day">
                <input id="voice-min-perlead" type="number" min={1} max={20} value={v.perLeadCallCap} onChange={(e) => vs({ perLeadCallCap: Math.min(20, Math.max(1, Number(e.target.value) || 1)) })} style={inputStyle} />
              </Row>
              <Row label="Concurrent calls">
                <input
                  id="voice-concurrency"
                  type="number"
                  min={1}
                  max={50}
                  value={v.concurrency}
                  onChange={(e) => {
                    const next = Math.min(50, Math.max(1, Number(e.target.value) || 1));
                    if (next <= v.concurrency) return vs({ concurrency: next });
                    void applyRisky({ concurrency: next }, "Raise concurrent calls?", `Up to ${next} calls at once (was ${v.concurrency}). Provider limits and spend rise with concurrency.`);
                  }}
                  style={inputStyle}
                />
              </Row>
              <Row label="Wallet (minutes)">
                <input id="voice-wallet" type="number" min={0} value={v.walletMinutes} onChange={(e) => vs({ walletMinutes: Math.max(0, Number(e.target.value) || 0) })} style={inputStyle} />
              </Row>
              <Row label="Low-balance alert (% of monthly cap)" hint={isWalletLow(v) ? "Wallet is low — top up before voice pauses." : "Warns when the wallet falls to this share of the monthly cap."}>
                <input id="voice-lowbalance" type="number" min={5} max={100} value={v.lowBalancePct} onChange={(e) => vs({ lowBalancePct: Math.min(100, Math.max(5, Number(e.target.value) || 20)) })} style={inputStyle} />
              </Row>
            </div>

            <SubHead>Usage this period</SubHead>
            <div id="voice-usage">
              {[
                { key: "month", label: "Month", used: minutes.month, cap: v.monthlyMinutesCap },
                { key: "day", label: "Day", used: minutes.day, cap: v.dailyMinutesCap },
              ].map((u) => {
                const pct = u.cap > 0 ? Math.min(100, (u.used / u.cap) * 100) : 0;
                return (
                  <div key={u.key} style={{ marginBottom: "0.45rem" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.66rem", marginBottom: "0.15rem" }}>
                      <span>{u.label}</span>
                      <span style={{ color: "var(--text-muted)" }}>{u.used} / {u.cap} min · {minutes.calls} calls</span>
                    </div>
                    <div style={{ height: 8, background: "var(--c-171722)", borderRadius: 6, overflow: "hidden", border: "1px solid var(--border)" }}>
                      <div style={{ width: `${pct}%`, height: "100%", background: pct >= 100 ? "var(--rose-500)" : pct >= 80 ? "var(--amber-500)" : "var(--emerald-500)" }} />
                    </div>
                  </div>
                );
              })}
              <Note>Hitting a cap pauses the voice channel and raises a budget alert (AC13).</Note>
              <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap", marginTop: "0.35rem" }}>
                <button type="button" className="btn-secondary" id="voice-reconcile" style={{ fontSize: "0.7rem", padding: "0.35rem 0.7rem" }} onClick={doReconcile}>
                  Reconcile provider costs
                </button>
                <Note>Compares our computed cost with provider-reported cost — variance above {COST_VARIANCE_TOLERANCE_PCT}% raises a budget alert (§12.4).</Note>
              </div>
            </div>

            <SubHead>Cost estimator</SubHead>
            <div id="voice-cost-card" style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "0.6rem" }}>
              <div style={{ display: "grid", gap: "0.2rem", fontSize: "0.7rem", marginBottom: "0.4rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between" }}><span>Per call ({Math.round(v.maxCallSeconds / 60)} min)</span><b>{fmtMoney(cost.perCall)}</b></div>
                <div style={{ display: "flex", justifyContent: "space-between" }}><span>Per day (10 calls)</span><b>{fmtMoney(cost.perDay)}</b></div>
                <div style={{ display: "flex", justifyContent: "space-between" }}><span>Per month (30 days)</span><b>{fmtMoney(cost.perMonth)}</b></div>
              </div>
              <table style={{ width: "100%", fontSize: "0.65rem", borderCollapse: "collapse" }}>
                <tbody>
                  {cost.breakdown.map((line) => (
                    <tr key={line.component}>
                      <td style={{ color: "var(--text-muted)", padding: "0.12rem 0" }}>{line.component}</td>
                      <td style={{ textAlign: "right" }}>{fmtMoney(line.amount)}</td>
                    </tr>
                  ))}
                  {v.priorityProcessing ? (
                    <tr>
                      <td style={{ color: "var(--amber-500)" }}>Priority premium ({v.priorityMultiplier}×)</td>
                      <td style={{ textAlign: "right", color: "var(--amber-500)" }}>{fmtMoney(cost.priorityPremiumPerCall)}</td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
              <Note>Telephony + STT + LLM (tokens × price × priority multiplier) + TTS + platform fee.</Note>
            </div>
          </div>
        ) : null}

        {/* ── Monitoring ──────────────────────────────────────────────── */}
        {section === "monitoring" ? (
          <div>
            <SubHead>Logs &amp; monitoring (§5.1 / §14)</SubHead>
            <Row label="Log level">
              <select id="voice-log-level" value={v.logLevel} onChange={(e) => vs({ logLevel: e.target.value as AgentConfig["voiceSetup"]["logLevel"] })} style={inputStyle}>
                {LOG_LEVELS.map((l) => (
                  <option key={l.id} value={l.id}>{l.label} — {l.note}</option>
                ))}
              </select>
            </Row>
            <Row label="Log retention (days)" hint="Raw webhook events are kept 30 days; aggregates 24 months.">
              <input
                id="voice-log-retention"
                type="number"
                min={7}
                max={365}
                value={v.logRetentionDays}
                onChange={(e) => vs({ logRetentionDays: Math.min(365, Math.max(7, Number(e.target.value) || 90)) })}
                style={inputStyle}
              />
            </Row>

            <SubHead>Webhook events subscribed (§14.2)</SubHead>
            <div style={{ display: "grid", gap: "0.3rem" }} id="voice-webhook-events">
              {WEBHOOK_EVENT_KINDS.map((ev) => (
                <Toggle
                  key={ev.id}
                  id={`voice-hook-${ev.id}`}
                  checked={v.webhookEvents.includes(ev.id)}
                  onChange={(on) => vs({ webhookEvents: on ? [...v.webhookEvents, ev.id] : v.webhookEvents.filter((x) => x !== ev.id) })}
                  label={`${ev.label} — ${ev.note}`}
                />
              ))}
            </div>
            {!v.webhookEvents.includes("end_of_call") ? (
              <Note tone="warn">Without the end-of-call event the reconciler must poll providers for outcomes and costs.</Note>
            ) : null}

            <SubHead>Alert thresholds (§14.3)</SubHead>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
              <Row label="p95 turn latency alert (ms)">
                <input
                  id="voice-alert-latency"
                  type="number"
                  min={400}
                  max={5000}
                  step={100}
                  value={v.alertLatencyMs}
                  onChange={(e) => vs({ alertLatencyMs: Math.min(5000, Math.max(400, Number(e.target.value) || 1000)) })}
                  style={inputStyle}
                />
              </Row>
              <Row label="Tool / call error rate alert (%)">
                <input
                  id="voice-alert-error"
                  type="number"
                  min={1}
                  max={100}
                  value={v.alertErrorPct}
                  onChange={(e) => vs({ alertErrorPct: Math.min(100, Math.max(1, Number(e.target.value) || 10)) })}
                  style={inputStyle}
                />
              </Row>
            </div>
            <Note>
              Dashboards cover calls/hour, answer rate, latency p50/p95, tool errors, interruptions and cost per minute. Alerts also fire on provider failures,
              webhook gaps, budget thresholds and hang-ups under 10 s.
            </Note>
          </div>
        ) : null}

        {/* ── Test call ───────────────────────────────────────────────── */}
        {section === "test" ? (
          <div>
            <SubHead>Test call (§20)</SubHead>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
              <Row label="Call this number">
                <input id="voice-test-number" value={testNumber} onChange={(e) => setTestNumber(e.target.value)} placeholder={connection?.numbers[0]?.e164 ?? "+91 …"} style={inputStyle} />
              </Row>
              <Row label="Language">
                <select id="voice-test-language" value={testLanguage} onChange={(e) => setTestLanguage(e.target.value)} style={inputStyle}>
                  {enabledLanguages(v).map((l) => (
                    <option key={l} value={l}>{languageLabel(l)}{v.testedLanguages.includes(l) ? " ✓" : ""}</option>
                  ))}
                </select>
              </Row>
            </div>
            <Row label="Scenario">
              <select id="voice-test-scenario" value={testScenario} onChange={(e) => setTestScenario(e.target.value as typeof testScenario)} style={inputStyle}>
                {SCENARIOS.map((s) => (
                  <option key={s.id} value={s.id}>{s.label}</option>
                ))}
              </select>
            </Row>
            <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
              <button type="button" className="btn-primary" id="voice-test-run" onClick={runTestCall} style={{ fontSize: "0.72rem", padding: "0.4rem 0.9rem" }}>
                Place test call
              </button>
              <button type="button" className="btn-secondary" id="voice-test-pass" onClick={passTest} style={{ fontSize: "0.7rem", padding: "0.4rem 0.7rem" }}>
                Mark test as passed
              </button>
            </div>
            <div style={{ marginTop: "0.5rem" }} id="voice-test-status">
              <Note tone={config.tests.voiceCall ? "ok" : "muted"}>Checklist: {config.tests.voiceCall ? "voice test passed" : "voice test not marked as passed"} · languages tested: {v.testedLanguages.map(languageLabel).join(", ") || "none"}</Note>
            </div>
            {testBlockers.length ? (
              <div style={{ marginTop: "0.4rem", display: "grid", gap: "0.2rem" }} id="voice-test-blockers">
                {testBlockers.map((b) => (
                  <div key={b} style={{ fontSize: "0.66rem", color: "var(--rose-500)" }}>● {b}</div>
                ))}
              </div>
            ) : null}

            {calls[0] ? <TestSummary call={calls[0]} onOpen={() => { setSection("logs"); setOpenLog(calls[0].id); }} /> : null}
          </div>
        ) : null}

        {/* ── A/B test ────────────────────────────────────────────────── */}
        {section === "ab" ? (
          <div>
            <SubHead right={<span className="badge badge-neutral" style={{ fontSize: "0.58rem" }} id="ab-count">{experiments.length} experiment(s)</span>}>
              A/B test (§20)
            </SubHead>
            <Note>
              Measure one setting at a time against real recorded calls. Each round places an interleaved pair (A then B) through the same call path as test
              calls; verdicts are computed only from the recorded telemetry (median + two-sided Mann-Whitney U test) and are withheld until every variant
              reaches the sample target.
            </Note>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem", margin: "0.5rem 0" }}>
              <Row label="Variable" hint={AB_VARIABLES[abVariable].hint}>
                <select id="ab-variable" value={abVariable} onChange={(e) => setAbVariable(e.target.value as AbVariableKey)} style={inputStyle}>
                  {abVariableList().map((s) => (
                    <option key={s.key} value={s.key}>{s.label}</option>
                  ))}
                </select>
              </Row>
              <Row label="Sample target per variant" hint="3–50 measured calls per variant; larger samples give sharper verdicts.">
                <input
                  id="ab-sample-target"
                  type="number"
                  min={3}
                  max={50}
                  value={abSampleTarget}
                  onChange={(e) => setAbSampleTarget(Math.min(50, Math.max(3, Number(e.target.value) || 5)))}
                  style={inputStyle}
                />
              </Row>
            </div>
            <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn-primary"
                id="ab-create"
                disabled={!publishOk}
                title={denied ?? undefined}
                onClick={doCreateAb}
                style={{ fontSize: "0.72rem", padding: "0.35rem 0.8rem", opacity: publishOk ? 1 : 0.5 }}
              >
                Create experiment
              </button>
              <Note>A: <b>{abPreview[0].label}</b> · B: <b>{abPreview[1].label}</b></Note>
            </div>

            {!experiments.length ? (
              <div style={{ marginTop: "0.7rem", fontSize: "0.7rem", color: "var(--text-muted)", border: "1px dashed var(--border)", borderRadius: 10, padding: "0.5rem" }}>
                No experiments yet — create one above. A good first test is Background denoising on a noisy line (§12.2).
              </div>
            ) : null}

            <div style={{ display: "grid", gap: "0.7rem", marginTop: "0.7rem" }} id="ab-experiments">
              {experiments.map((exp) => {
                const verdict = judgeExperiment(exp, calls);
                const spec = AB_VARIABLES[exp.variable];
                const guard = singleVariableGuard(exp.variants[0], exp.variants[1]);
                return (
                  <div key={exp.id} id={`ab-exp-${exp.id}`} style={{ border: "1px solid var(--border)", borderRadius: 12, padding: "0.65rem", display: "grid", gap: "0.45rem" }}>
                    <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
                      <span style={{ fontSize: "0.76rem", fontWeight: 800 }}>{exp.name}</span>
                      <span className="badge badge-neutral" style={{ fontSize: "0.55rem" }}>{spec.label}</span>
                      <span className={`badge ${exp.status === "complete" ? "badge-success" : "badge-warning"}`} style={{ fontSize: "0.55rem" }}>{exp.status}</span>
                      <div style={{ flex: 1 }} />
                      <button
                        type="button"
                        className="btn-ghost"
                        id={`ab-delete-${exp.id}`}
                        aria-label="Delete experiment"
                        style={{ color: "var(--rose-500)", fontSize: "0.66rem", padding: "0.15rem 0.45rem" }}
                        onClick={() => {
                          deleteAbExperiment(exp.id);
                          toast("Experiment deleted", "success");
                        }}
                      >
                        Delete
                      </button>
                    </div>
                    <Note tone={guard.ok ? "ok" : "warn"}>{guard.message} · primary metric: {exp.primaryMetric} ({exp.lowerIsBetter ? "lower is better" : "higher is better"}) · significance α={exp.alpha} · min effect {exp.minEffectPct}%</Note>

                    <table style={{ width: "100%", fontSize: "0.68rem", borderCollapse: "collapse" }}>
                      <thead>
                        <tr style={{ color: "var(--text-muted)" }}>
                          <th style={{ textAlign: "left", padding: "0.15rem 0" }}>Variant</th>
                          <th style={{ textAlign: "right" }}>Calls</th>
                          <th style={{ textAlign: "right" }}>Median turn</th>
                          <th style={{ textAlign: "right" }}>p95 turn</th>
                          <th style={{ textAlign: "right" }}>STT conf</th>
                          <th style={{ textAlign: "right" }}>Interrupted</th>
                          <th style={{ textAlign: "right" }}>Cost/call</th>
                        </tr>
                      </thead>
                      <tbody>
                        {exp.variants.map((variant, i) => {
                          const stats = verdict.stats[i === 0 ? "a" : "b"];
                          return (
                            <tr key={variant.id} id={`ab-variant-${exp.id}-${variant.id}`}>
                              <td style={{ padding: "0.15rem 0" }}>
                                <b>{variant.label}</b> <span style={{ color: "var(--text-muted)" }}>({variant.id.toUpperCase()})</span>
                                {exp.winner === variant.id && exp.status === "complete" ? <span className="badge badge-success" style={{ fontSize: "0.52rem", marginLeft: "0.3rem" }}>winner</span> : null}
                              </td>
                              <td style={{ textAlign: "right", color: stats.n >= exp.sampleTarget ? "var(--emerald-500)" : "var(--text-muted)" }}>{stats.n}/{exp.sampleTarget}</td>
                              <td style={{ textAlign: "right" }}>{stats.latencyMedianMs} ms</td>
                              <td style={{ textAlign: "right" }}>{stats.latencyP95Ms} ms</td>
                              <td style={{ textAlign: "right" }}>{stats.sttConfidenceMean ?? "—"}</td>
                              <td style={{ textAlign: "right" }}>{stats.interruptions}</td>
                              <td style={{ textAlign: "right" }}>{fmtMoney(stats.costMean)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>

                    <div
                      id={`ab-verdict-${exp.id}`}
                      style={{
                        border: `1px solid ${verdict.winner ? "color-mix(in srgb, var(--emerald-500) 40%, transparent)" : "var(--border)"}`,
                        background: verdict.winner ? "color-mix(in srgb, var(--emerald-500) 7%, transparent)" : "color-mix(in srgb, var(--white) 2%, transparent)",
                        borderRadius: 10,
                        padding: "0.5rem 0.6rem",
                        fontSize: "0.7rem",
                      }}
                    >
                      <b>Verdict:</b> {verdict.reason}
                      {verdict.sufficient ? (
                        <span style={{ color: "var(--text-muted)" }}> · effect {verdict.effectPct > 0 ? "+" : ""}{verdict.effectPct}% (B vs A) · p={verdict.pValue}</span>
                      ) : null}
                    </div>

                    <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="btn-secondary"
                        id={`ab-round-${exp.id}`}
                        disabled={!publishOk || abBusy === exp.id || exp.status === "complete"}
                        title={publishOk ? "Places one call per variant (A then B)" : denied ?? undefined}
                        onClick={() => runAbRound(exp)}
                        style={{ fontSize: "0.7rem", padding: "0.35rem 0.7rem", opacity: publishOk && exp.status !== "complete" ? 1 : 0.5 }}
                      >
                        Run paired round (2 calls)
                      </button>
                      <button
                        type="button"
                        className={verdict.winner ? "btn-primary" : "btn-secondary"}
                        id={`ab-apply-${exp.id}`}
                        disabled={!publishOk || !verdict.winner}
                        title={verdict.winner ? "Applies the winner to the draft settings (publish to go live)" : "No decided winner yet"}
                        onClick={() => doApplyAb(exp)}
                        style={{ fontSize: "0.7rem", padding: "0.35rem 0.7rem", opacity: publishOk && verdict.winner ? 1 : 0.5 }}
                      >
                        Apply winner to settings
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* ── Logs ────────────────────────────────────────────────────── */}
        {section === "logs" ? (
          <div>
            <SubHead right={<span style={{ fontSize: "0.62rem", color: "var(--text-muted)" }}>{filteredLogs.length} of {calls.length}</span>}>
              Call logs (§14.1)
            </SubHead>
            <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", marginBottom: "0.5rem" }}>
              <input id="voice-log-search" value={logQuery} onChange={(e) => setLogQuery(e.target.value)} placeholder="Search transcript, lead, call id" style={{ ...inputStyle, maxWidth: 220 }} />
              <select id="voice-log-outcome" value={logOutcome} onChange={(e) => setLogOutcome(e.target.value)} style={{ ...inputStyle, maxWidth: 170 }}>
                <option value="all">All outcomes</option>
                <option value="callback_requested">Callback requested</option>
                <option value="do_not_contact">Do not contact</option>
                <option value="voicemail_left">Voicemail</option>
                <option value="verified">Verified</option>
              </select>
              <select id="voice-log-end" value={logEnd} onChange={(e) => setLogEnd(e.target.value)} style={{ ...inputStyle, maxWidth: 170 }}>
                <option value="all">All end reasons</option>
                <option value="completed">Completed</option>
                <option value="customer_hung_up">Customer hung up</option>
                <option value="silence_timeout">Silence timeout</option>
                <option value="max_duration">Max duration</option>
                <option value="voicemail">Voicemail</option>
                <option value="transferred">Transferred</option>
                <option value="error">Error</option>
              </select>
              <label style={{ display: "flex", alignItems: "center", gap: "0.3rem", fontSize: "0.68rem" }}>
                <input type="checkbox" id="voice-log-errors" checked={logErrors} onChange={(e) => setLogErrors(e.target.checked)} />
                Errors / policy blocks only
              </label>
              <select id="voice-log-provider" value={logProvider} onChange={(e) => setLogProvider(e.target.value)} style={{ ...inputStyle, maxWidth: 130 }}>
                <option value="all">All providers</option>
                {(["vapi", "retell", "bolna"] as const).map((p) => (
                  <option key={p} value={p}>{PROVIDER_META[p].label}</option>
                ))}
              </select>
              <select id="voice-log-language" value={logLanguage} onChange={(e) => setLogLanguage(e.target.value)} style={{ ...inputStyle, maxWidth: 150 }}>
                <option value="all">All languages</option>
                {enabledLanguages(v).map((l) => (
                  <option key={l} value={l}>{languageLabel(l)}</option>
                ))}
              </select>
              <label style={{ display: "flex", alignItems: "center", gap: "0.3rem", fontSize: "0.68rem" }}>
                <input type="checkbox" id="voice-log-flagged" checked={logFlagged} onChange={(e) => setLogFlagged(e.target.checked)} />
                Flagged only
              </label>
            </div>

            {!filteredLogs.length ? <Note>No calls logged yet — place a test call first.</Note> : null}
            <div style={{ display: "grid", gap: "0.3rem" }}>
              {filteredLogs.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  id={`voice-log-${c.id}`}
                  onClick={() => setOpenLog(openLog === c.id ? null : c.id)}
                  style={{
                    textAlign: "left", padding: "0.45rem 0.55rem", borderRadius: 10, cursor: "pointer",
                    background: openLog === c.id ? "color-mix(in srgb, var(--indigo-500) 12%, transparent)" : "color-mix(in srgb, var(--white) 2%, transparent)",
                    border: "1px solid var(--border)", color: "var(--text-primary)",
                  }}
                >
                  <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap", fontSize: "0.7rem" }}>
                    <span style={{ fontWeight: 800 }}>{c.outcome}</span>
                    <span className="badge badge-neutral" style={{ fontSize: "0.55rem" }}>{c.provider}</span>
                    {c.isTest ? <span className="badge" style={{ fontSize: "0.55rem" }}>test</span> : null}
                    {c.abExperimentId ? <span className="badge" style={{ fontSize: "0.55rem" }}>A/B {c.abVariantId?.toUpperCase()}</span> : null}
                    <span style={{ color: "var(--text-muted)" }}>{c.durationS}s · p95 {c.latency.p95Ms} ms · {fmtMoney(c.costTotal)}</span>
                    <span style={{ color: "var(--text-muted)" }}>{timeAgo(c.startedAt)}</span>
                    {c.latency.p95Ms > LATENCY_TARGET_MS ? <span className="badge badge-warning" style={{ fontSize: "0.55rem" }}>over target</span> : null}
                    {c.policyBlocks.length ? <span className="badge badge-danger" style={{ fontSize: "0.55rem" }}>policy</span> : null}
                  </div>
                </button>
              ))}
            </div>

            {openLogRow ? (
              <div id="voice-log-detail" style={{ marginTop: "0.7rem", border: "1px solid var(--border)", borderRadius: 12, padding: "0.7rem", display: "grid", gap: "0.6rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", flexWrap: "wrap" }}>
                  <div style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>
                    {openLogRow.id} · provider {openLogRow.providerCallId} · v{openLogRow.configVersion} · {languageLabel(openLogRow.language)} · end: {openLogRow.endReason}
                  </div>
                  <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className={openLogRow.flagged ? "btn-primary" : "btn-secondary"}
                      id="voice-log-flag"
                      style={{ fontSize: "0.66rem", padding: "0.25rem 0.55rem" }}
                      onClick={() => {
                        flagVoiceCall(openLogRow.id, !openLogRow.flagged);
                        toast(openLogRow.flagged ? "Flag removed" : "Call flagged for review", "success");
                      }}
                    >
                      {openLogRow.flagged ? "★ Flagged" : "☆ Flag for review"}
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      id="voice-log-task"
                      disabled={!openLogRow.leadId}
                      title={openLogRow.leadId ? "Create a follow-up task on this lead" : "Test calls have no lead to task"}
                      style={{ fontSize: "0.66rem", padding: "0.25rem 0.55rem", opacity: openLogRow.leadId ? 1 : 0.5 }}
                      onClick={() => {
                        if (!openLogRow.leadId) return;
                        addTask({
                          leadId: openLogRow.leadId,
                          type: "follow_up",
                          title: `Follow up after ${openLogRow.outcome.replace(/_/g, " ")} call`,
                          dueAt: Date.now() + 2 * 3600 * 1000,
                        });
                        toast("Follow-up task created", "success");
                      }}
                    >
                      Create task
                    </button>
                    <button type="button" className="btn-secondary" id="voice-log-export" style={{ fontSize: "0.66rem", padding: "0.25rem 0.55rem" }} onClick={() => exportTranscript(openLogRow)}>
                      Export CSV
                    </button>
                    {openLogRow.recordingUrl ? (
                      <button type="button" className="btn-danger" id="voice-log-delete-rec" style={{ fontSize: "0.66rem", padding: "0.25rem 0.55rem" }} onClick={() => { deleteVoiceRecording(openLogRow.id); toast("Recording deleted", "success"); }}>
                        Delete recording
                      </button>
                    ) : null}
                  </div>
                </div>

                <div>
                  <div style={{ fontSize: "0.64rem", color: "var(--text-muted)", marginBottom: "0.25rem" }}>Turn latency (wait · STT · LLM · tools · TTS)</div>
                  <LatencyBar budget={{ parts: [ { key: "wait", label: "Wait", ms: openLogRow.latency.waitMs }, { key: "stt", label: "STT", ms: openLogRow.latency.sttMs }, { key: "llm", label: "LLM", ms: openLogRow.latency.llmTtftMs }, { key: "tool", label: "Tools", ms: openLogRow.latency.toolMs }, { key: "tts", label: "TTS", ms: openLogRow.latency.ttsTtfbMs }, { key: "network", label: "Network", ms: openLogRow.latency.networkMs } ], totalMs: openLogRow.latency.waitMs + openLogRow.latency.sttMs + openLogRow.latency.llmTtftMs + openLogRow.latency.toolMs + openLogRow.latency.ttsTtfbMs + openLogRow.latency.networkMs, targetMs: LATENCY_TARGET_MS, p95EstimateMs: openLogRow.latency.p95Ms, over: openLogRow.latency.p95Ms > LATENCY_TARGET_MS, recommendations: [] }} compact />
                  <div style={{ fontSize: "0.64rem", color: "var(--text-muted)", marginTop: "0.25rem" }}>p50 {openLogRow.latency.p50Ms} ms · p95 {openLogRow.latency.p95Ms} ms{openLogRow.fallbackModelUsed ? " · fallback model used" : ""}</div>
                </div>

                <div style={{ display: "grid", gap: "0.35rem" }}>
                  {openLogRow.turns.map((t) => (
                    <div key={t.idx} style={{ display: "flex", gap: "0.5rem", fontSize: "0.7rem", alignItems: "baseline" }}>
                      <span className={`badge ${t.speaker === "agent" ? "badge" : "badge-neutral"}`} style={{ fontSize: "0.55rem", minWidth: 46, justifyContent: "center" }}>
                        {t.speaker}
                      </span>
                      <span style={{ flex: 1 }}>{t.text}</span>
                      <span style={{ color: "var(--text-muted)", fontSize: "0.6rem", whiteSpace: "nowrap" }}>
                        {t.totalMs} ms{t.speaker === "user" ? ` · conf ${t.confidence.toFixed(2)}` : ""}{t.interrupted ? " · interrupted" : ""}
                      </span>
                    </div>
                  ))}
                </div>

                {openLogRow.toolCalls.length ? (
                  <div>
                    <div style={{ fontSize: "0.64rem", color: "var(--text-muted)", marginBottom: "0.25rem" }}>Tool timeline</div>
                    <div style={{ display: "grid", gap: "0.25rem" }}>
                      {openLogRow.toolCalls.map((tc, i) => (
                        <div key={`${tc.name}-${i}`} style={{ display: "flex", gap: "0.45rem", fontSize: "0.66rem", alignItems: "center", flexWrap: "wrap" }}>
                          <span className={`badge ${tc.status === "ok" ? "badge-success" : tc.status === "blocked" ? "badge-danger" : "badge-warning"}`} style={{ fontSize: "0.55rem" }}>{tc.status}</span>
                          <b>{tc.name}</b>
                          <span style={{ color: "var(--text-muted)" }}>{tc.input}</span>
                          <span style={{ color: "var(--text-muted)" }}>{tc.durationMs} ms</span>
                          {tc.reason ? <span style={{ color: "var(--rose-500)" }}>{tc.reason}</span> : null}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                <div>
                  <div style={{ fontSize: "0.64rem", color: "var(--text-muted)", marginBottom: "0.25rem" }}>Cost breakdown</div>
                  <table style={{ width: "100%", fontSize: "0.66rem", borderCollapse: "collapse" }}>
                    <tbody>
                      {openLogRow.costs.map((c) => (
                        <tr key={c.component}>
                          <td style={{ color: "var(--text-muted)" }}>{c.component}</td>
                          <td style={{ textAlign: "right" }}>
                            {c.units.toFixed(1)} {c.unitType} × {c.unitPrice}{c.multiplier !== 1 ? ` × ${c.multiplier}` : ""} = {fmtMoney(c.amount)}
                          </td>
                        </tr>
                      ))}
                      <tr>
                        <td style={{ fontWeight: 800 }}>Total</td>
                        <td style={{ textAlign: "right", fontWeight: 800 }}>{fmtMoney(openLogRow.costTotal)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {openLogRow.policyBlocks.length ? (
                  <Note tone="warn">Policy blocks: {openLogRow.policyBlocks.join(" · ")}</Note>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function TestSummary({ call, onOpen }: { call: VoiceCallSession; onOpen: () => void }) {
  const over = call.latency.p95Ms > LATENCY_TARGET_MS;
  return (
    <div id="voice-test-result" style={{ marginTop: "0.7rem", border: "1px solid var(--border)", borderRadius: 12, padding: "0.65rem", display: "grid", gap: "0.4rem" }}>
      <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
        <span className={`badge ${call.disclosurePresent ? "badge-success" : "badge-danger"}`} style={{ fontSize: "0.58rem" }}>
          {call.disclosurePresent ? "disclosure present" : "disclosure missing"}
        </span>
        <span className={`badge ${over ? "badge-warning" : "badge-success"}`} style={{ fontSize: "0.58rem" }}>
          p95 {call.latency.p95Ms} ms {over ? "over" : "under"} {LATENCY_TARGET_MS} ms
        </span>
        <span className="badge badge-neutral" style={{ fontSize: "0.58rem" }}>{call.outcome}</span>
        <span style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>{fmtMoney(call.costTotal)} · {call.durationS}s · {call.endReason}</span>
        <button type="button" className="btn-ghost" id="voice-test-open-log" onClick={onOpen} style={{ fontSize: "0.66rem", padding: "0.15rem 0.45rem" }}>
          Open in logs →
        </button>
      </div>
      <LatencyBar budget={{ parts: [ { key: "wait", label: "Wait", ms: call.latency.waitMs }, { key: "stt", label: "STT", ms: call.latency.sttMs }, { key: "llm", label: "LLM", ms: call.latency.llmTtftMs }, { key: "tool", label: "Tools", ms: call.latency.toolMs }, { key: "tts", label: "TTS", ms: call.latency.ttsTtfbMs }, { key: "network", label: "Network", ms: call.latency.networkMs } ], totalMs: call.latency.waitMs + call.latency.sttMs + call.latency.llmTtftMs + call.latency.toolMs + call.latency.ttsTtfbMs + call.latency.networkMs, targetMs: LATENCY_TARGET_MS, p95EstimateMs: call.latency.p95Ms, over, recommendations: [] }} compact />
      <div style={{ display: "grid", gap: "0.2rem" }}>
        {call.turns.slice(0, 3).map((t) => (
          <div key={t.idx} style={{ fontSize: "0.68rem" }}>
            <b style={{ color: t.speaker === "agent" ? "var(--violet-500)" : "var(--text-muted)" }}>{t.speaker === "agent" ? "AI" : "Lead"}:</b> {t.text.slice(0, 110)}
          </div>
        ))}
      </div>
      {call.toolCalls.length ? (
        <div style={{ fontSize: "0.64rem", color: "var(--text-muted)" }}>
          Tools: {call.toolCalls.map((tc) => `${tc.name} (${tc.status})`).join(" · ")}
        </div>
      ) : null}
    </div>
  );
}
