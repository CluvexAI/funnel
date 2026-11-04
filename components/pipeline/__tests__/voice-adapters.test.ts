import { describe, expect, it } from "vitest";
import {
  agentConfigOf,
  checkVoiceDrift,
  connectVoiceProvider,
  createPipeline,
  enforceVoiceMinutes,
  pushVoiceSettings,
  recordVoiceCall,
  upsertAgentConfig,
  voiceMinutesUsed,
} from "../store";
import { initAgentConfig } from "../agent";
import {
  LATENCY_TARGET_MS,
  LOCKED_PROMPT_BLOCKS,
  PROVIDER_CAPABILITIES,
  capabilityOf,
  compatibilityReport,
  enabledLanguages,
  estimateVoiceCost,
  firstMessageDisclosureOk,
  firstMessageFor,
  latencyBudget,
  payloadHash,
  profileBundle,
  profileIsCustom,
  providerSwitchPatch,
  spokenDurationS,
  supports,
  tokensOf,
  toProviderPayload,
  unsupportedReason,
  validateVoiceSetup,
} from "../voice-adapters";
import type { AgentConfig, VoiceCallSession, VoiceProviderId } from "../types";

function scene() {
  const pipeline = createPipeline(`Voice ${Math.random().toString(36).slice(2)}`);
  initAgentConfig(pipeline.id);
  return { pipeline, config: agentConfigOf(pipeline.id)! };
}

const patch = (pipelineId: string, p: Partial<AgentConfig>) => upsertAgentConfig({ ...agentConfigOf(pipelineId)!, ...p });

const connect = (provider: VoiceProviderId) => {
  const res = connectVoiceProvider({ provider, apiKey: `sk_live_${Math.random().toString(36).slice(2)}abcdef` });
  expect(res.ok, res.error).toBe(true);
  return res.connection!;
};

function callSession(pipelineId: string, durationS: number): VoiceCallSession {
  const now = Date.now();
  return {
    id: `call_${Math.random().toString(36).slice(2)}`,
    pipelineId,
    agentConfigId: "ag_test",
    configVersion: 1,
    leadId: null,
    leadName: "Voice Lead",
    provider: "vapi",
    connectionId: "vc_test",
    providerCallId: `call_${Math.random().toString(36).slice(2)}`,
    toNumber: "+91 90000 00022",
    language: "en-IN",
    startedAt: now,
    endedAt: now + durationS * 1000,
    durationS,
    status: "completed",
    outcome: "answered",
    endReason: "completed",
    voicemailDetected: false,
    recordingUrl: "https://cdn.example.com/rec.webm",
    turns: [],
    toolCalls: [],
    costs: [],
    costTotal: 12.5,
    latency: { waitMs: 600, sttMs: 120, llmTtftMs: 380, toolMs: 180, ttsTtfbMs: 140, networkMs: 80, p50Ms: 1320, p95Ms: 1500 },
    fallbackModelUsed: false,
    policyBlocks: [],
    disclosurePresent: true,
    isTest: false,
    triggeredBy: "scheduler",
  };
}

describe("capability matrix & catalogs", () => {
  it("reports what each provider can actually do", () => {
    expect(supports("vapi", "priorityProcessing")).toBe(true);
    expect(supports("bolna", "priorityProcessing")).toBe(false);
    expect(unsupportedReason("bolna", "priorityProcessing")).toMatch(/not supported/i);
    expect(supports("vapi", "priorityProcessing")).toBe(true);
    expect(capabilityOf("custom").languages).toEqual([]);
    expect(PROVIDER_CAPABILITIES.retell.stt.length).toBeGreaterThan(0);
    expect(PROVIDER_CAPABILITIES.bolna.tts.map((t) => t.id)).toContain("anushka");
  });
});

describe("canonical → provider payloads (golden)", () => {
  it("emits a single Vapi assistant with firstMessage at the root", () => {
    const { config } = scene();
    const conn = connect("vapi");
    const { payload, steps, headers } = toProviderPayload("vapi", config, conn);

    expect(steps.map((s) => s.name)).toEqual(["create_assistant"]);
    expect(payload.firstMessage).toBe(config.voiceSetup.firstMessage);
    expect(payload.firstMessageMode).toBe(config.voiceSetup.firstMessageMode);
    expect(payload).toHaveProperty("recordingEnabled");
    expect(payload.serverUrl).toBe(conn.webhookEndpoint);
    expect(headers["x-vapi-secret"]).toBe(conn.webhookSecret);

    const model = payload.model as { messages: { role: string; content: string }[]; temperature: number };
    expect(model.messages[0].role).toBe("system");
    expect(model.temperature).toBe(config.voiceSetup.temperature);
    for (const block of LOCKED_PROMPT_BLOCKS) expect(model.messages[0].content).toContain(block.text);
  });

  it("splits Retell into create_llm then create_agent", () => {
    const { config } = scene();
    const conn = connect("retell");
    const { payload, steps } = toProviderPayload("retell", config, conn);

    expect(steps.map((s) => s.name)).toEqual(["create_retell_llm", "create_agent"]);
    expect(payload.steps).toEqual(["create_llm", "create_agent"]);
    expect((payload.llm as Record<string, unknown>).general_prompt).toContain(config.voiceSetup.systemPrompt.slice(0, 24));
    expect((payload.agent as Record<string, unknown>).webhook_url).toBe(conn.webhookEndpoint);
    expect(payload.agent).not.toHaveProperty("general_prompt");
  });

  it("builds the Bolna toolchain pipeline", () => {
    const { config } = scene();
    const conn = connect("bolna");
    const { payload, steps } = toProviderPayload("bolna", config, conn);

    const agentConfig = payload.agent_config as {
      toolchain: { pipelines: string[][] };
      greeting: string;
      tasks: { tools_config: Record<string, unknown> }[];
    };
    expect(steps.map((s) => s.name)).toEqual(["create_v2_agent"]);
    expect(agentConfig.toolchain.pipelines).toEqual([["transcriber", "llm", "synthesizer"]]);
    expect(agentConfig.greeting).toBe(config.voiceSetup.firstMessage);
    expect(agentConfig.tasks[0].tools_config).toHaveProperty("transcriber");
    expect(agentConfig.tasks[0].tools_config).toHaveProperty("synthesizer");
    expect(agentConfig.tasks[0].tools_config).toHaveProperty("llm_agent");
  });

  it("hashes deterministically and changes when a setting changes", () => {
    const { config, pipeline } = scene();
    const conn = connect("vapi");
    const base = payloadHash(toProviderPayload("vapi", config, conn).payload);
    expect(payloadHash(toProviderPayload("vapi", config, conn).payload)).toBe(base);

    patch(pipeline.id, { voiceSetup: { ...config.voiceSetup, temperature: 0.5 } });
    const changed = agentConfigOf(pipeline.id)!;
    expect(payloadHash(toProviderPayload("vapi", changed, conn).payload)).not.toBe(base);
  });
});

describe("validateVoiceSetup (AC4–AC13)", () => {
  it("blocks until a provider is connected and the number is verified", () => {
    const { config } = scene();
    const fields = validateVoiceSetup(config).filter((i) => i.severity === "blocker").map((i) => i.field);
    expect(fields).toContain("connection");
    expect(fields).toContain("numberStatus");

    const conn = connect("vapi");
    const after = validateVoiceSetup({ ...config, voiceSetup: { ...config.voiceSetup, numberStatus: "verified" } }, conn);
    expect(after.some((i) => i.field === "connection")).toBe(false);
    expect(after.some((i) => i.field === "numberStatus")).toBe(false);
  });

  it("requires a test call per enabled language, relaxed only for the test call itself", () => {
    const { config } = scene();
    const conn = connect("vapi");
    const ready: AgentConfig = { ...config, voiceSetup: { ...config.voiceSetup, numberStatus: "verified" } };

    const launch = validateVoiceSetup(ready, conn).filter((i) => i.field === "testedLanguages");
    expect(launch).toHaveLength(2); // en-IN + hi-IN
    expect(launch.every((i) => i.severity === "blocker")).toBe(true);

    const forTest = validateVoiceSetup(ready, conn, { forTest: true }).filter((i) => i.field === "testedLanguages");
    expect(forTest.every((i) => i.severity === "warning")).toBe(true);
  });

  it("rejects custom providers and a first message without disclosure", () => {
    const { config } = scene();
    const custom = validateVoiceSetup({ ...config, voiceSetup: { ...config.voiceSetup, provider: "custom" } });
    expect(custom.find((i) => i.field === "provider")?.message).toMatch(/coming soon/i);

    const bland = { ...config, voiceSetup: { ...config.voiceSetup, firstMessage: "Hello, calling about your enquiry." } };
    expect(firstMessageDisclosureOk(bland)).toBe(false);
    expect(validateVoiceSetup(bland).find((i) => i.field === "firstMessage")?.message).toMatch(/disclosure/i);
    expect(firstMessageDisclosureOk(config)).toBe(true);
  });

  it("warns on long prompts, hot temperature and missing minute caps", () => {
    const { config } = scene();
    const tuned: AgentConfig = {
      ...config,
      voiceSetup: { ...config.voiceSetup, temperature: 0.9, monthlyMinutesCap: 0, dailyMinutesCap: 0, endOfTurnWaitMs: 300 },
    };
    const warnings = validateVoiceSetup(tuned).filter((i) => i.severity === "warning").map((i) => i.field);
    expect(warnings).toContain("temperature");
    expect(warnings).toContain("endOfTurnWaitMs");
    expect(validateVoiceSetup(tuned).some((i) => i.severity === "blocker" && i.field === "minutes")).toBe(true);
  });
});

describe("latency budget & cost", () => {
  it("adds up the turn budget and suggests fixes when over target", () => {
    const { config } = scene();
    const budget = latencyBudget(config);
    expect(budget.parts.reduce((s, p) => s + p.ms, 0)).toBe(budget.totalMs);
    expect(budget.targetMs).toBe(LATENCY_TARGET_MS);
    expect(budget.p95EstimateMs).toBeGreaterThan(budget.totalMs);

    const slow: AgentConfig = {
      ...config,
      voiceSetup: { ...config.voiceSetup, llmModel: "openai/gpt-4o", endOfTurnWaitMs: 1200, maxTokens: 500 },
    };
    const over = latencyBudget(slow);
    expect(over.over).toBe(true);
    expect(over.recommendations.join(" ")).toMatch(/end-of-turn wait/i);
    expect(over.recommendations.join(" ")).toMatch(/fast model/i);
    expect(over.recommendations.join(" ")).toMatch(/max output tokens/i);
  });

  it("prices a call and scales with priority processing", () => {
    const { config } = scene();
    const base = estimateVoiceCost(config, { secondsPerCall: 60, callsPerDay: 10, daysPerMonth: 30 });
    expect(base.breakdown).toHaveLength(5);
    expect(base.perMonth).toBeCloseTo(base.perDay * 30, 1);
    expect(base.perCall).toBeGreaterThan(0);

    const priority = estimateVoiceCost(
      { ...config, voiceSetup: { ...config.voiceSetup, priorityProcessing: true, priorityMultiplier: 1.67 } },
      { secondsPerCall: 60 },
    );
    expect(priority.perCall).toBeGreaterThan(base.perCall);
  });
});

describe("provider switching & profiles", () => {
  it("lists capabilities lost when moving to a weaker provider", () => {
    const { config } = scene();
    const full: AgentConfig = {
      ...config,
      voiceSetup: { ...config.voiceSetup, priorityProcessing: true, backgroundDenoising: true, recordingEnabled: true, voicemailDetect: true, backchannel: true },
    };
    const report = compatibilityReport("vapi", "bolna", full);
    expect(report.unsupported).toContain("priorityProcessing");
    expect(report.unsupported).toContain("recording");
    expect(report.unsupported).toContain("voicemail");
    expect(report.supported).toBeGreaterThan(0);
  });

  it("marks a profile customised as soon as a tuned field moves", () => {
    const { config } = scene();
    const balanced = profileBundle("balanced");
    const applied = { ...config.voiceSetup, ...balanced };
    expect(profileIsCustom(balanced, applied)).toBe(false);
    expect(profileIsCustom(balanced, { ...applied, endOfTurnWaitMs: applied.endOfTurnWaitMs + 100 })).toBe(true);
  });
});

describe("voice store flow", () => {
  it("connects with a masked key, pushes, then detects drift", () => {
    const { pipeline, config } = scene();
    const conn = connect("vapi");
    expect(conn.keyMasked).toContain(conn.keyLast4);
    expect(conn.keyMasked.includes(conn.keyLast4)).toBe(true);
    expect(conn.numbers.length).toBeGreaterThan(0);

    patch(pipeline.id, { voiceSetup: { ...config.voiceSetup, connectionId: conn.id, numberStatus: "verified" } });
    const push = pushVoiceSettings(pipeline.id);
    expect(push.ok, push.error).toBe(true);

    const pushed = agentConfigOf(pipeline.id)!;
    expect(pushed.voiceSetup.pushedAt).toBeTruthy();
    expect(pushed.voiceSetup.payloadHash).toBe(push.hash);
    expect(checkVoiceDrift(pipeline.id)).toMatchObject({ drift: false });

    patch(pipeline.id, { voiceSetup: { ...pushed.voiceSetup, temperature: 0.55 } });
    expect(checkVoiceDrift(pipeline.id).drift).toBe(true);
  });

  it("counts call minutes and pauses the voice channel at the cap", () => {
    const { pipeline, config } = scene();
    expect(voiceMinutesUsed(pipeline.id)).toMatchObject({ month: 0, calls: 0 });

    recordVoiceCall(callSession(pipeline.id, 15 * 60));
    const used = voiceMinutesUsed(pipeline.id);
    expect(used.month).toBeCloseTo(15, 1);
    expect(used.calls).toBe(1);

    patch(pipeline.id, {
      enabled: true,
      channels: { ...config.channels, voice: { enabled: true, number: "+91 80 4000 1111" } },
      voiceSetup: { ...config.voiceSetup, monthlyMinutesCap: 10, dailyMinutesCap: 0, walletMinutes: 100 },
    });
    enforceVoiceMinutes();
    expect(agentConfigOf(pipeline.id)!.channels.voice.enabled).toBe(false);
  });

  it("warns when a language is enabled but never test-called", () => {
    const { pipeline, config } = scene();
    const conn = connect("vapi");
    patch(pipeline.id, {
      voiceSetup: { ...config.voiceSetup, connectionId: conn.id, numberStatus: "verified", testedLanguages: ["en-IN"] },
    });
    expect(enabledLanguages(agentConfigOf(pipeline.id)!.voiceSetup)).toContain("hi-IN");
    const issues = validateVoiceSetup(agentConfigOf(pipeline.id)!, conn);
    expect(issues.find((i) => i.field === "testedLanguages")?.message).toMatch(/hi-IN|Hindi/);
  });
});

describe("per-language openings (AC5)", () => {
  it("needs a disclosed opening for every enabled non-primary language", () => {
    const { config } = scene();
    const ready: AgentConfig = {
      ...config,
      voiceSetup: { ...config.voiceSetup, numberStatus: "verified", firstMessageByLanguage: {} },
    };
    const missing = validateVoiceSetup(ready).filter((i) => i.field === "firstMessageByLanguage");
    expect(missing).toHaveLength(1);
    expect(missing[0].message).toMatch(/Hindi/);

    const bland: AgentConfig = {
      ...ready,
      voiceSetup: { ...ready.voiceSetup, firstMessageByLanguage: { "hi-IN": "Namaste, main aapki madad ke liye call kar raha hoon." } },
    };
    expect(validateVoiceSetup(bland).find((i) => i.field === "firstMessageByLanguage")?.message).toMatch(/disclosure/i);

    const ok: AgentConfig = {
      ...ready,
      voiceSetup: { ...ready.voiceSetup, firstMessageByLanguage: { "hi-IN": config.voiceSetup.firstMessage } },
    };
    expect(validateVoiceSetup(ok).some((i) => i.field === "firstMessageByLanguage")).toBe(false);
    expect(firstMessageFor(ok.voiceSetup, "hi-IN")).toBe(config.voiceSetup.firstMessage);
    expect(firstMessageFor(ok.voiceSetup, "en-IN")).toBe(config.voiceSetup.firstMessage);
  });
});

describe("provider switching resets provider-specific state", () => {
  it("clears the language gate and remote link, and picks voices the new provider offers", () => {
    const { config } = scene();
    const out = providerSwitchPatch("bolna", {
      ...config.voiceSetup,
      voiceId: "riley",
      transcriberModel: "deepgram/nova-3",
      testedLanguages: ["en-IN", "hi-IN"],
      providerAgentId: "vapi_agent_1",
      pushedAt: 1,
    });
    expect(out.testedLanguages).toEqual([]);
    expect(out.providerAgentId).toBe("");
    expect(out.pushedAt).toBeNull();
    expect(capabilityOf("bolna").tts.map((t) => t.id)).toContain(out.voiceId);
    expect(out.voiceId).not.toBe("riley");
    expect(capabilityOf("bolna").stt.map((s) => s.id)).toContain(out.transcriberModel);
    expect(out.additionalLanguages).toEqual(["hi-IN"]);
  });

  it("falls back to a supported primary language and drops languages the provider cannot speak", () => {
    const { config } = scene();
    const out = providerSwitchPatch("retell", {
      ...config.voiceSetup,
      language: "ml-IN",
      additionalLanguages: ["mr-IN", "de-DE"],
      voiceMap: {},
      firstMessageByLanguage: { "mr-IN": "x", "de-DE": "y" },
    });
    expect(out.language).toBe("en-IN");
    expect(out.additionalLanguages).toEqual(["de-DE"]);
    expect(out.firstMessageByLanguage).toEqual({ "de-DE": "y" });
  });
});

describe("minutes wallet", () => {
  it("debits the wallet per call and pauses voice when it runs out", () => {
    const { pipeline, config } = scene();
    patch(pipeline.id, {
      enabled: true,
      channels: { ...config.channels, voice: { enabled: true, number: "+91 80 4000 2222" } },
      voiceSetup: { ...config.voiceSetup, walletMinutes: 10, monthlyMinutesCap: 500 },
    });

    recordVoiceCall(callSession(pipeline.id, 6 * 60));
    expect(agentConfigOf(pipeline.id)!.voiceSetup.walletMinutes).toBeCloseTo(4, 2);
    expect(agentConfigOf(pipeline.id)!.channels.voice.enabled).toBe(true);

    recordVoiceCall(callSession(pipeline.id, 5 * 60));
    expect(agentConfigOf(pipeline.id)!.voiceSetup.walletMinutes).toBe(0);
    expect(agentConfigOf(pipeline.id)!.channels.voice.enabled).toBe(false);
  });
});

describe("provider payload details", () => {
  it("reuses an existing Retell LLM instead of creating a duplicate", () => {
    const { config } = scene();
    const conn = connect("retell");
    const fresh = toProviderPayload("retell", config, conn);
    expect(fresh.steps[0].name).toBe("create_retell_llm");
    expect((fresh.payload.agent as Record<string, unknown>).llm_id).toMatch(/^<llm_id/);

    const reuse = toProviderPayload("retell", { ...config, voiceSetup: { ...config.voiceSetup, providerLlmId: "llm_abc" } }, conn);
    expect(reuse.steps[0].name).toBe("update_retell_llm");
    expect((reuse.payload.agent as Record<string, unknown>).llm_id).toBe("llm_abc");
  });

  it("keeps LLM units × unit price × multiplier equal to the LLM cost line", () => {
    const { config } = scene();
    const est = estimateVoiceCost(
      { ...config, voiceSetup: { ...config.voiceSetup, priorityProcessing: true, priorityMultiplier: 1.67 } },
      { secondsPerCall: 120 },
    );
    const llmAmount = est.breakdown.find((l) => l.component.startsWith("LLM"))!.amount;
    expect(est.llmTokens * est.llmUnitPrice * est.priorityMultiplier).toBeCloseTo(llmAmount, 2);
  });
});

describe("helpers", () => {
  it("estimates tokens and spoken duration", () => {
    expect(tokensOf("hello world from cluvex")).toBeGreaterThan(3);
    expect(spokenDurationS("")).toBe(0);
    expect(spokenDurationS("Short line.")).toBeGreaterThan(0);
  });
});
