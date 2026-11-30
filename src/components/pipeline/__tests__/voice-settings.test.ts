// Voice plan — settings that arrived after the first adapter pass: cost-line keys,
// voicemail & call end, post-call SMS, recording access, monitoring, voice publish
// risks and the per-lead / concurrency call caps (§5.1, §9.1, §12.3, §12.4, §15).

import { describe, expect, it } from "vitest";
import {
  agentConfigOf,
  connectVoiceProvider,
  createManualLead,
  createPipeline,
  deleteLead,
  mergeVoiceSetup,
  publishRisks,
  recordVoiceCall,
  reconcileVoiceCosts,
  runVoiceRetention,
  unreadAlerts,
  upsertAgentConfig,
  voiceCallsInFlight,
  voiceCallsFor,
  voiceCallsTodayForLead,
  voiceMinutesUsed,
} from "../store";
import { initAgentConfig, policyGate, recordAgentVoiceCall } from "../agent";
import { compatibilityReport, estimateVoiceCost, toProviderPayload, validateVoiceSetup } from "../voice-adapters";
import type { AgentConfig, VoiceCallSession, VoiceProviderId } from "../types";

function scene() {
  const pipeline = createPipeline(`VoiceCfg ${Math.random().toString(36).slice(2)}`);
  initAgentConfig(pipeline.id);
  const lead = createManualLead({
    pipelineId: pipeline.id,
    name: "Voice Lead",
    email: "voice@example.com",
    phone: "+91 90000 00077",
    consentSource: "manual",
    consentGranted: true,
  })!;
  return { pipeline, config: agentConfigOf(pipeline.id)!, lead };
}

const patch = (pipelineId: string, p: Partial<AgentConfig>) => upsertAgentConfig({ ...agentConfigOf(pipelineId)!, ...p });

const connect = (provider: VoiceProviderId, pipelineId: string) => {
  const res = connectVoiceProvider({ provider, apiKey: `sk_live_${Math.random().toString(36).slice(2)}abcdef` });
  expect(res.ok, res.error).toBe(true);
  const conn = res.connection!;
  const cfg = agentConfigOf(pipelineId)!;
  patch(pipelineId, {
    voiceSetup: { ...cfg.voiceSetup, provider, connectionId: conn.id, numberStatus: "verified" },
  });
  return conn;
};

function callSession(pipelineId: string, opts: Partial<VoiceCallSession> = {}): VoiceCallSession {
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
    toNumber: "+91 90000 00077",
    language: "en-IN",
    startedAt: now,
    endedAt: now,
    durationS: 60,
    status: "completed",
    outcome: "verified",
    endReason: "completed",
    voicemailDetected: false,
    recordingUrl: null,
    turns: [],
    toolCalls: [],
    costs: [],
    costTotal: 5,
    latency: { waitMs: 600, sttMs: 120, llmTtftMs: 380, toolMs: 0, ttsTtfbMs: 140, networkMs: 80, p50Ms: 1320, p95Ms: 1500 },
    fallbackModelUsed: false,
    policyBlocks: [],
    disclosurePresent: true,
    isTest: false,
    triggeredBy: "test",
    ...opts,
  };
}

describe("cost breakdown lines", () => {
  it("carries stable keys and unit economics that reproduce each amount", () => {
    const { config } = scene();
    const est = estimateVoiceCost(
      { ...config, voiceSetup: { ...config.voiceSetup, priorityProcessing: true, priorityMultiplier: 1.67 } },
      { secondsPerCall: 120 },
    );
    expect(est.breakdown.map((l) => l.key)).toEqual(["telephony", "stt", "llm", "tts", "platform"]);
    for (const line of est.breakdown) {
      expect(line.units * line.unitPrice * line.multiplier).toBeCloseTo(line.amount, 1);
    }
    const llm = est.breakdown.find((l) => l.key === "llm")!;
    expect(llm.unitType).toBe("token");
    expect(llm.units).toBe(est.llmTokens);
    expect(llm.multiplier).toBe(1.67);
  });

  it("keeps minute lines at the per-minute rate", () => {
    const { config } = scene();
    const est = estimateVoiceCost(config, { secondsPerCall: 60 });
    const telephony = est.breakdown.find((l) => l.key === "telephony")!;
    expect(telephony.units).toBeCloseTo(1, 3);
    expect(telephony.unitType).toBe("minute");
  });
});

describe("provider payload extras", () => {
  it("maps voicemail handling to Retell and silence timeout to Vapi", () => {
    const { config } = scene();
    const withVm: AgentConfig = {
      ...config,
      voiceSetup: { ...config.voiceSetup, voicemailDetect: true, voicemail: "message", voicemailMessage: "Hi, automated call from {business}.", silenceSeconds: 9 },
    };
    const retell = toProviderPayload("retell", withVm, null).payload.agent as Record<string, unknown>;
    expect(retell.enable_voicemail_detection).toBe(true);
    expect(retell.voicemail_message).toContain("automated call");

    const vapi = toProviderPayload("vapi", withVm, null).payload as Record<string, unknown>;
    expect(vapi.silenceTimeoutSeconds).toBe(9);
  });
});

describe("compatibility report counts what is actually lost", () => {
  it("does not flag settings the current provider never ran", () => {
    const { config } = scene();
    const wants: AgentConfig = {
      ...config,
      voiceSetup: { ...config.voiceSetup, priorityProcessing: true, recordingEnabled: true, voicemailDetect: true },
    };
    // Vapi runs priority + recording + voicemail → all three are lost on Bolna.
    expect(compatibilityReport("vapi", "bolna", wants).unsupported).toEqual(
      expect.arrayContaining(["priorityProcessing", "recording", "voicemail"]),
    );
    // Bolna never ran them, so switching Bolna → Retell loses nothing extra.
    expect(compatibilityReport("bolna", "retell", wants).unsupported).toEqual([]);
  });
});

describe("validation for the late-added sections", () => {
  it("requires a voicemail message when the behaviour leaves one", () => {
    const { config } = scene();
    const bad: AgentConfig = { ...config, voiceSetup: { ...config.voiceSetup, voicemail: "message", voicemailMessage: "   " } };
    expect(validateVoiceSetup(bad).find((i) => i.field === "voicemailMessage")?.severity).toBe("blocker");

    const good: AgentConfig = { ...config, voiceSetup: { ...config.voiceSetup, voicemail: "message", voicemailMessage: "Automated call from {business}." } };
    expect(validateVoiceSetup(good).some((i) => i.field === "voicemailMessage")).toBe(false);
  });

  it("blocks post-call SMS without an approved template", () => {
    const { config } = scene();
    const templates = [{ id: "t1", name: "Follow up", dltId: "", body: "Thanks!", status: "pending" as const, category: "follow_up" as const }];
    const bad: AgentConfig = {
      ...config,
      smsTemplates: templates,
      voiceSetup: { ...config.voiceSetup, postCallSmsEnabled: true, postCallSmsTemplateId: "t1" },
    };
    expect(validateVoiceSetup(bad).find((i) => i.field === "postCallSms")?.severity).toBe("blocker");

    const ok: AgentConfig = {
      ...config,
      smsTemplates: [{ ...templates[0], status: "approved" }],
      voiceSetup: { ...config.voiceSetup, postCallSmsEnabled: true, postCallSmsTemplateId: "t1" },
    };
    expect(validateVoiceSetup(ok).some((i) => i.field === "postCallSms")).toBe(false);
  });

  it("needs a listener role when recording is on and warns on thin monitoring", () => {
    const { config } = scene();
    const bad: AgentConfig = {
      ...config,
      voiceSetup: {
        ...config.voiceSetup,
        recordingEnabled: true,
        recordingAccess: [],
        webhookEvents: ["status"],
        logRetentionDays: 7,
      },
    };
    const issues = validateVoiceSetup(bad);
    expect(issues.find((i) => i.field === "recordingAccess")?.severity).toBe("blocker");
    expect(issues.find((i) => i.field === "webhookEvents")?.severity).toBe("warning");
    expect(issues.find((i) => i.field === "logRetentionDays")?.severity).toBe("warning");
  });

  it("fills the new settings with safe defaults", () => {
    const v = mergeVoiceSetup(undefined, "Acme");
    expect(v.recordingAccess).toEqual(["owner"]);
    expect(v.postCallSmsEnabled).toBe(false);
    expect(v.logLevel).toBe("standard");
    expect(v.webhookEvents).toContain("end_of_call");
    expect(v.alertLatencyMs).toBe(1000);
  });
});

describe("voice publish risks (§15)", () => {
  it("flags recording, priority processing, duration, concurrency and denoising changes", () => {
    const { config } = scene();
    const before = config;
    const after: AgentConfig = {
      ...config,
      voiceSetup: {
        ...config.voiceSetup,
        recordingEnabled: true,
        priorityProcessing: true,
        maxCallSeconds: config.voiceSetup.maxCallSeconds + 60,
        concurrency: config.voiceSetup.concurrency + 2,
        backgroundDenoising: false,
      },
    };
    const risks = publishRisks(before, after).join(" ");
    expect(risks).toMatch(/recording/i);
    expect(risks).toMatch(/priority processing/i);
    expect(risks).toMatch(/max call duration/i);
    expect(risks).toMatch(/concurrent calls/i);
    expect(risks).toMatch(/denoising/i);
  });

  it("stays quiet when nothing risky changed", () => {
    const { config } = scene();
    expect(publishRisks(config, { ...config, voiceSetup: { ...config.voiceSetup, promptNote: "typo fix" } })).toEqual([]);
  });
});

describe("call caps in the Policy Gate (§12.4)", () => {
  const live = (config: AgentConfig): AgentConfig => ({
    ...config,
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
    monthlyBudget: 100_000,
    dailyCaps: { sms: 50, call: 50, email: 50 },
    maxTouches: 10,
    voiceSetup: {
      ...config.voiceSetup,
      numberStatus: "verified",
      walletMinutes: 500,
      monthlyMinutesCap: 5000,
      dailyMinutesCap: 500,
      callingWindow: { enabled: false, start: "00:00", end: "23:59" },
    },
  });

  it("blocks the dial when the per-lead call cap is used up", () => {
    const { pipeline, lead } = scene();
    connect("vapi", pipeline.id);
    patch(pipeline.id, live(agentConfigOf(pipeline.id)!));
    const cfg = agentConfigOf(pipeline.id)!;

    recordVoiceCall(callSession(pipeline.id, { leadId: lead.id }));
    expect(voiceCallsTodayForLead(lead.id)).toBe(1);

    patch(pipeline.id, { voiceSetup: { ...cfg.voiceSetup, perLeadCallCap: 1 } });
    const res = policyGate({ config: agentConfigOf(pipeline.id)!, lead, channel: "call", simConsent: "granted" });
    expect(res.decision).toBe("blocked");
    expect(res.reason).toMatch(/per-lead call cap/i);
  });

  it("blocks when the concurrency limit is already in flight", () => {
    const { pipeline, lead } = scene();
    connect("vapi", pipeline.id);
    patch(pipeline.id, live(agentConfigOf(pipeline.id)!));
    const cfg = agentConfigOf(pipeline.id)!;
    patch(pipeline.id, { voiceSetup: { ...cfg.voiceSetup, concurrency: 2, perLeadCallCap: 20 } });

    recordVoiceCall(callSession(pipeline.id, {}));
    recordVoiceCall(callSession(pipeline.id, {}));
    expect(voiceCallsInFlight(pipeline.id)).toBe(2);

    const res = policyGate({ config: agentConfigOf(pipeline.id)!, lead, channel: "call", simConsent: "granted" });
    expect(res.decision).toBe("blocked");
    expect(res.reason).toMatch(/concurrency/i);
  });

  it("allows a call when caps have room", () => {
    const { pipeline, lead } = scene();
    connect("vapi", pipeline.id);
    patch(pipeline.id, live(agentConfigOf(pipeline.id)!));
    const res = policyGate({ config: agentConfigOf(pipeline.id)!, lead, channel: "call", simConsent: "granted" });
    expect(res).toEqual({ decision: "allowed" });
  });
});

describe("agent-placed calls land in the voice log (§14)", () => {
  it("records a session with cost lines and debits the wallet", () => {
    const { pipeline, lead } = scene();
    connect("vapi", pipeline.id);
    const cfg = agentConfigOf(pipeline.id)!;
    patch(pipeline.id, { voiceSetup: { ...cfg.voiceSetup, walletMinutes: 100, monthlyMinutesCap: 5000, dailyMinutesCap: 500 } });

    const session = recordAgentVoiceCall(lead.id, agentConfigOf(pipeline.id)!, "verified", Date.now());
    expect(session).not.toBeNull();
    expect(session!.leadId).toBe(lead.id);
    expect(session!.isTest).toBe(false);
    expect(session!.costs.map((c) => c.component).sort()).toEqual(["llm", "platform", "stt", "telephony", "tts"]);

    const used = voiceMinutesUsed(pipeline.id);
    expect(used.calls).toBe(1);
    // 45 s is 0.75 min; the usage roll-up keeps one decimal (0.8).
    expect(used.month).toBe(0.8);
    expect(agentConfigOf(pipeline.id)!.voiceSetup.walletMinutes).toBeCloseTo(99.25, 2);
  });

  it("does nothing without a provider connection", () => {
    const { config, lead } = scene();
    expect(recordAgentVoiceCall(lead.id, config, "verified", Date.now())).toBeNull();
  });
});

describe("erasure & retention (§12.3)", () => {
  it("deleting a lead deletes its voice calls, recordings and transcripts", () => {
    const { pipeline, lead } = scene();
    recordVoiceCall(callSession(pipeline.id, { leadId: lead.id, recordingUrl: "provider://rec/1" }));
    recordVoiceCall(callSession(pipeline.id, { leadId: lead.id, recordingUrl: "provider://rec/2" }));
    expect(voiceCallsTodayForLead(lead.id)).toBe(2);

    deleteLead(lead.id);
    expect(voiceCallsTodayForLead(lead.id)).toBe(0);
  });

  it("anonymising a lead redacts recordings, transcripts and numbers but keeps cost rows", () => {
    const { pipeline, lead } = scene();
    recordVoiceCall(
      callSession(pipeline.id, {
        leadId: lead.id,
        leadName: lead.name,
        toNumber: lead.phone,
        recordingUrl: "provider://rec/3",
        turns: [{ idx: 0, speaker: "agent", text: "Hello", atMs: 0, confidence: 1, sttMs: 0, llmTtftMs: 0, toolMs: 0, ttsTtfbMs: 0, totalMs: 0, interrupted: false }],
      }),
    );

    deleteLead(lead.id, { anonymize: true });
    const rows = voiceCallsFor(pipeline.id).filter((c) => c.leadId === lead.id);
    expect(rows).toHaveLength(1);
    expect(rows[0].leadName).toBe("Deleted lead");
    expect(rows[0].toNumber).toBe("");
    expect(rows[0].recordingUrl).toBeNull();
    expect(rows[0].turns).toEqual([]);
    expect(rows[0].costTotal).toBeGreaterThan(0); // cost rows survive for reports
  });

  it("retention purge drops expired recordings and redacts old transcripts", () => {
    const { pipeline, config } = scene();
    patch(pipeline.id, { voiceSetup: { ...config.voiceSetup, retentionDays: 30, logRetentionDays: 90 } });

    const old = Date.now() - 200 * 24 * 3600 * 1000;
    recordVoiceCall(callSession(pipeline.id, { startedAt: old, endedAt: old, recordingUrl: "provider://rec/old", turns: [{ idx: 0, speaker: "agent", text: "old", atMs: 0, confidence: 1, sttMs: 0, llmTtftMs: 0, toolMs: 0, ttsTtfbMs: 0, totalMs: 0, interrupted: false }] }));
    recordVoiceCall(callSession(pipeline.id, { recordingUrl: "provider://rec/new" }));

    const res = runVoiceRetention(pipeline.id);
    expect(res).toEqual({ recordingsPurged: 1, transcriptsRedacted: 1 });
  });
});

describe("cost reconciliation (§12.4)", () => {
  it("alerts when provider-reported cost deviates more than 5%", () => {
    const { pipeline } = scene();
    recordVoiceCall(callSession(pipeline.id, { costTotal: 10, providerCost: 10.1 })); // 1% — fine
    recordVoiceCall(callSession(pipeline.id, { costTotal: 12, providerCost: 10 })); // 20% — alert

    const before = unreadAlerts().length;
    const res = reconcileVoiceCosts(pipeline.id);
    expect(res.checked).toBe(2);
    expect(res.overTolerance).toBe(1);
    expect(res.worstVariancePct).toBeCloseTo(20, 1);
    expect(unreadAlerts().length).toBe(before + 1);
    expect(unreadAlerts().some((a) => /cost variance/i.test(a.title))).toBe(true);
  });

  it("stays silent when every call is within tolerance", () => {
    const { pipeline } = scene();
    recordVoiceCall(callSession(pipeline.id, { costTotal: 5, providerCost: 5.02 }));
    const before = unreadAlerts().length;
    const res = reconcileVoiceCosts(pipeline.id);
    expect(res.overTolerance).toBe(0);
    expect(unreadAlerts().length).toBe(before);
  });
});
