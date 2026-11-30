import { describe, expect, it } from "vitest";
import { createManualLead, createPipeline, agentConfigOf, connectVoiceProvider, recordVoiceCall, upsertAgentConfig } from "../store";
import { initAgentConfig, leadReachable, policyGate } from "../agent";
import { applySalesRules } from "../center-rules";
import type { AgentConfig, CrmDb, CrmLead, VoiceCallSession } from "../types";

/** A live, L2, always-in-window configuration with every channel connected. */
function scene() {
  const pipeline = createPipeline(`Gate ${Math.random().toString(36).slice(2)}`);
  initAgentConfig(pipeline.id);
  const cfg = agentConfigOf(pipeline.id)!;
  upsertAgentConfig({
    ...cfg,
    enabled: true,
    paused: false,
    autonomyLevel: 2,
    approvalsRequiredUntil: 0,
    quietHours: { enabled: false, start: "09:00", end: "20:00" },
    channels: {
      sms: { enabled: true, senderId: "CLVXTE" },
      voice: { enabled: true, number: "+91 80 4000 1111" },
      email: { enabled: true, from: "sales@example.com" },
    },
    smsTemplatesApproved: true,
    voiceSetup: { ...cfg.voiceSetup, numberStatus: "verified" },
    monthlyBudget: 100_000,
    dailyCaps: { sms: 50, call: 50, email: 50 },
    maxTouches: 10,
  });
  const lead = createManualLead({
    pipelineId: pipeline.id,
    name: "Gate Lead",
    email: "gate@example.com",
    phone: "+91 90000 00011",
    consentSource: "manual",
    consentGranted: true,
  })!;
  return { pipeline, config: agentConfigOf(pipeline.id)!, lead };
}

const sms = (config: AgentConfig, lead: CrmLead, extra: Record<string, unknown> = {}) =>
  policyGate({ config, lead, channel: "sms", body: "Hi Gate, quick follow-up. Reply STOP to opt out.", ...extra });

describe("Policy Gate (§5)", () => {
  it("allows a consented, in-window, compliant message", () => {
    const { config, lead } = scene();
    expect(sms(config, lead, { simConsent: "granted" })).toEqual({ decision: "allowed" });
  });

  it("blocks when consent is withdrawn on that channel", () => {
    const { config, lead } = scene();
    const res = sms(config, lead, { simConsent: "withdrawn" });
    expect(res.decision).toBe("blocked");
    expect(res.reason).toMatch(/consent withdrawn/i);
  });

  it("blocks a lead marked do-not-contact", () => {
    const { config, lead } = scene();
    const res = sms(config, { ...lead, doNotContact: true }, { simConsent: "granted" });
    expect(res.decision).toBe("blocked");
    expect(res.reason).toMatch(/do-not-contact/i);
  });

  it("blocks a banned claim in the outbound body", () => {
    const { config, lead } = scene();
    const res = policyGate({ config, lead, channel: "sms", body: "Earn guaranteed income from day one.", simConsent: "granted" });
    expect(res.decision).toBe("blocked");
    expect(res.reason).toMatch(/banned claim/i);
  });

  it("blocks an unapproved SMS template (R5) on the real consent path", () => {
    const { config, lead } = scene();
    const res = sms({ ...config, smsTemplatesApproved: false }, lead);
    expect(res.decision).toBe("blocked");
    expect(res.reason).toMatch(/templates not approved/i);
  });

  it("blocks a disabled channel", () => {
    const { config, lead } = scene();
    const off: AgentConfig = { ...config, channels: { ...config.channels, sms: { ...config.channels.sms, enabled: false } } };
    expect(sms(off, lead, { simConsent: "granted" }).decision).toBe("blocked");
  });

  it("blocks a call while the voice number is unverified (§7.2.1)", () => {
    const { config, lead } = scene();
    const pending: AgentConfig = { ...config, voiceSetup: { ...config.voiceSetup, numberStatus: "pending" } };
    // no simConsent — provider prerequisites (number verification) run on the real path
    const res = policyGate({ config: pending, lead, channel: "call", body: "Hello?" });
    expect(res.decision).toBe("blocked");
    expect(res.reason).toMatch(/number not verified/i);
  });

  it("blocks a call outside the configured calling window (§7.2.5)", () => {
    const { config, lead } = scene();
    const window: AgentConfig = {
      ...config,
      quietHours: { enabled: false, start: "09:00", end: "20:00" },
      voiceSetup: { ...config.voiceSetup, callingWindow: { enabled: true, start: "00:00", end: "00:01" } },
    };
    const res = policyGate({ config: window, lead, channel: "call", body: "Hello?", simConsent: "granted" });
    expect(res.decision).toBe("blocked");
    expect(res.reason).toMatch(/calling window/i);
  });

  it("escalates a discount beyond the ceiling to approval", () => {
    const { config, lead } = scene();
    const res = policyGate({ config, lead, channel: "sms", body: "Here is your discount.", simConsent: "granted", discountPct: config.maxDiscountPct + 10 });
    expect(res.decision).toBe("needs_approval");
    expect(res.reason).toMatch(/exceeds ceiling/i);
  });

  it("escalates a deal above the handoff threshold", () => {
    const { config, lead } = scene();
    const res = policyGate({ config, lead, channel: "sms", body: "That plan costs more.", simConsent: "granted", amount: config.handoffAboveAmount + 1 });
    expect(res.decision).toBe("needs_approval");
  });

  it("blocks an offer that is not on the allow-list (R12)", () => {
    const { config, lead } = scene();
    const withOffers: AgentConfig = { ...config, allowedOffers: [{ name: "Workshop", price: 4999, currency: "INR", validUntil: "" }] };
    const res = policyGate({ config: withOffers, lead, channel: "sms", body: "Special pricing for you.", simConsent: "granted", offerName: "Not on the list" });
    expect(res.decision).toBe("blocked");
    expect(res.reason).toMatch(/allow-list/i);
  });

  it("blocks an expired offer", () => {
    const { config, lead } = scene();
    const expired: AgentConfig = { ...config, allowedOffers: [{ name: "Old deal", price: 999, currency: "INR", validUntil: "2020-01-01" }] };
    const res = policyGate({ config: expired, lead, channel: "sms", body: "Our old deal is back.", simConsent: "granted", offerName: "Old deal" });
    expect(res.decision).toBe("blocked");
    expect(res.reason).toMatch(/expired/i);
  });

  it("blocks once the daily SMS cap is exhausted", () => {
    const { config, lead } = scene();
    const capped: AgentConfig = {
      ...config,
      dailyCaps: { ...config.dailyCaps, sms: 2 },
      dayStamp: new Date().toISOString().slice(0, 10),
      dayCounts: { sms: 2, call: 0, email: 0 },
    };
    const res = sms(capped, lead, { simConsent: "granted" });
    expect(res.decision).toBe("blocked");
    expect(res.reason).toMatch(/daily sms cap/i);
  });

  it("blocks a paused or disabled agent before anything else", () => {
    const { config, lead } = scene();
    expect(sms({ ...config, paused: true }, lead, { simConsent: "granted" }).reason).toMatch(/paused/i);
    expect(sms({ ...config, enabled: false }, lead, { simConsent: "granted" }).reason).toMatch(/disabled/i);
  });

  it("keeps replay mode free of lifecycle and wall-clock checks", () => {
    const { config, lead } = scene();
    const replayCfg: AgentConfig = {
      ...config,
      enabled: false,
      paused: true,
      quietHours: { enabled: true, start: "09:00", end: "18:00" },
    };
    const res = policyGate({ config: replayCfg, lead, channel: "sms", body: "Compliant.", replay: true, simConsent: "granted" });
    expect(res.decision).toBe("allowed");
  });
});

describe("voice gate (voice plan §7 / §12.4)", () => {
  /** Connected provider, verified number, calling window switched off. */
  const voiceScene = () => {
    const { pipeline, config, lead } = scene();
    const conn = connectVoiceProvider({ provider: "vapi", apiKey: "sk_live_abcdef123456" }).connection!;
    upsertAgentConfig({
      ...config,
      voiceSetup: {
        ...config.voiceSetup,
        connectionId: conn.id,
        numberStatus: "verified",
        callingWindow: { enabled: false, start: "00:00", end: "23:59" },
        monthlyMinutesCap: 30,
        dailyMinutesCap: 0,
        walletMinutes: 100,
      },
    });
    return { pipeline, config: agentConfigOf(pipeline.id)!, lead };
  };

  const call = (config: AgentConfig, lead: CrmLead) =>
    policyGate({ config, lead, channel: "call", body: "Hello?", simConsent: "granted" });

  const session = (pipelineId: string, durationS: number): VoiceCallSession => ({
    id: `call_${Math.random().toString(36).slice(2)}`,
    pipelineId,
    agentConfigId: config0Id(pipelineId),
    configVersion: 1,
    leadId: null,
    leadName: "Gate Lead",
    provider: "vapi",
    connectionId: "vc_test",
    providerCallId: "call_x",
    toNumber: "+91 90000 00011",
    language: "en-IN",
    startedAt: Date.now(),
    endedAt: Date.now() + durationS * 1000,
    durationS,
    status: "completed",
    outcome: "answered",
    endReason: "completed",
    voicemailDetected: false,
    recordingUrl: null,
    turns: [],
    toolCalls: [],
    costs: [],
    costTotal: 9,
    latency: { waitMs: 600, sttMs: 120, llmTtftMs: 380, toolMs: 180, ttsTtfbMs: 140, networkMs: 80, p50Ms: 1320, p95Ms: 1500 },
    fallbackModelUsed: false,
    policyBlocks: [],
    disclosurePresent: true,
    isTest: false,
    triggeredBy: "scheduler",
  });

  const config0Id = (pipelineId: string) => agentConfigOf(pipelineId)!.id;

  it("allows a call when a provider is connected and minutes remain", () => {
    const { config, lead } = voiceScene();
    expect(call(config, lead).decision).toBe("allowed");
  });

  it("blocks a call with no connected voice provider", () => {
    const { config, lead } = voiceScene();
    const res = call({ ...config, voiceSetup: { ...config.voiceSetup, connectionId: "" } }, lead);
    expect(res.decision).toBe("blocked");
    expect(res.reason).toMatch(/voice provider connected/i);
  });

  it("blocks a call once the monthly minute cap is reached", () => {
    const { config, lead, pipeline } = voiceScene();
    recordVoiceCall(session(pipeline.id, 35 * 60));
    const res = call(config, lead);
    expect(res.decision).toBe("blocked");
    expect(res.reason).toMatch(/monthly voice minute cap/i);
  });

  it("blocks a call when the voice wallet is empty", () => {
    const { config, lead } = voiceScene();
    const res = call({ ...config, voiceSetup: { ...config.voiceSetup, walletMinutes: 0 } }, lead);
    expect(res.decision).toBe("blocked");
    expect(res.reason).toMatch(/wallet/i);
  });

  it("skips the voice gate in replay mode", () => {
    const { config, lead } = voiceScene();
    const res = policyGate({ config: { ...config, voiceSetup: { ...config.voiceSetup, connectionId: "" } }, lead, channel: "call", body: "Hi", replay: true, simConsent: "granted" });
    expect(res.decision).toBe("allowed");
  });
});

describe("reachability (AC7 backfill preview)", () => {
  it("requires an enabled channel with granted, unsuppressed consent", () => {
    const { config, lead } = scene();
    const db = { leads: [lead], suppression: [], consentRecords: [] } as unknown as CrmDb;
    expect(leadReachable(config, lead, db)).toBe(true);

    const off: AgentConfig = {
      ...config,
      channels: {
        sms: { ...config.channels.sms, enabled: false },
        voice: { ...config.channels.voice, enabled: false },
        email: { ...config.channels.email, enabled: false },
      },
    };
    expect(leadReachable(off, lead, db)).toBe(false);
  });
});

// The Agent Configuration Center's controls for the AI Sales Agent: they can only tighten the gate, never loosen it.
describe("Policy Gate: administrator controls (Agent Configuration Center)", () => {
  const withRules = <T,>(raw: unknown, run: () => T): T => {
    applySalesRules(raw);
    try { return run(); } finally { applySalesRules(undefined); }
  };

  it("changes nothing until the administrator sets something", () => {
    const { config, lead } = scene();
    applySalesRules(undefined);
    expect(sms(config, lead, { simConsent: "granted" })).toEqual({ decision: "allowed" });
  });

  it("platform banned terms are added to every message check", () => {
    const { config, lead } = scene();
    withRules({ bannedTerms: ["zorbo elixir"] }, () => {
      const res = policyGate({ config, lead, channel: "sms", body: "Try our zorbo elixir today. Reply STOP to opt out.", simConsent: "granted" });
      expect(res.decision).toBe("blocked");
      expect(res.reason).toMatch(/platform.*zorbo elixir/i);
    });
  });

  it("the kill switch stops every send", () => {
    const { config, lead } = scene();
    withRules({ paused: true }, () => {
      const res = sms(config, lead, { simConsent: "granted" });
      expect(res.decision).toBe("blocked");
      expect(res.reason).toMatch(/platform administrator/i);
    });
  });

  it("the send tier can require approval or forbid autonomous sending", () => {
    const { config, lead } = scene();
    withRules({ sendTier: "human_approval" }, () => expect(sms(config, lead, { simConsent: "granted" }).decision).toBe("needs_approval"));
    withRules({ sendTier: "never_autonomous" }, () => expect(sms(config, lead, { simConsent: "granted" }).decision).toBe("blocked"));
  });

  it("the platform window blocks sends outside it and reschedules", () => {
    const { config, lead } = scene();
    const nowHour = new Date().getHours();
    const window = nowHour < 12 ? { start: "23:00", end: "23:30" } : { start: "00:10", end: "00:40" };
    withRules({ window }, () => {
      const res = sms(config, lead, { simConsent: "granted" });
      expect(res.decision).toBe("blocked");
      expect(res.reason).toMatch(/platform send window/i);
      expect(res.rescheduleAt).toBeGreaterThan(Date.now());
    });
  });

  it("it cannot loosen the existing checks: no consent is still blocked", () => {
    const { config, lead } = scene();
    withRules({ sendTier: "automate", window: { start: "00:00", end: "23:59" }, bannedTerms: [] }, () => {
      expect(sms(config, lead, { simConsent: "withdrawn" }).decision).toBe("blocked");
    });
  });

  it("a new pipeline's agent starts from the administrator's defaults", () => {
    withRules({ defaults: { quietStart: "10:00", quietEnd: "18:00", maxTouches: 5, dailyCaps: { sms: 1, call: 1, email: 2 }, maxDiscountPct: 5, monthlyBudget: 900, handoffAboveAmount: 20000, approvalsRequiredUntil: 10 } }, () => {
      const p = createPipeline(`Defaults ${Math.random().toString(36).slice(2)}`);
      const c = initAgentConfig(p.id);
      expect(c.quietHours).toMatchObject({ start: "10:00", end: "18:00" });
      expect(c.maxTouches).toBe(5);
      expect(c.dailyCaps).toEqual({ sms: 1, call: 1, email: 2 });
      expect(c.maxDiscountPct).toBe(5);
      expect(c.monthlyBudget).toBe(900);
      expect(c.handoffAboveAmount).toBe(20000);
      expect(c.approvalsRequiredUntil).toBe(10);
    });
  });
});
