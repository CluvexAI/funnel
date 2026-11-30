import { describe, expect, it } from "vitest";
import { createPipeline, agentConfigOf, connectVoiceProvider, upsertAgentConfig } from "../store";
import { initAgentConfig } from "../agent";
import { invalidateReadinessCache, readinessBlockers, runReadiness } from "../readiness";
import { enabledLanguages } from "../voice-adapters";
import type { AgentConfig, ReadinessCheck } from "../types";

function fresh() {
  const pipeline = createPipeline(`Readiness ${Math.random().toString(36).slice(2)}`);
  initAgentConfig(pipeline.id);
  return { pipeline, config: agentConfigOf(pipeline.id)! };
}

/** runReadiness caches for 60s; every read in a test must invalidate first. */
const checked = (pipelineId: string) => {
  invalidateReadinessCache();
  return runReadiness(pipelineId);
};

const byId = (checks: ReadinessCheck[]) => Object.fromEntries(checks.map((c) => [c.id, c]));
const patch = (config: AgentConfig, p: Partial<AgentConfig>) => upsertAgentConfig({ ...config, ...p });

describe("readiness engine (R1–R17)", () => {
  it("returns the full check list", () => {
    const { pipeline } = fresh();
    const ids = checked(pipeline.id).map((c) => c.id);
    for (const id of ["R1", "R2", "R3", "R4", "R5", "R6", "R7", "R8", "R9", "R10", "R11", "R12", "R13", "R14", "R15", "R16", "R17"]) {
      expect(ids, `missing ${id}`).toContain(id);
    }
  });

  it("blocks a fresh agent from launching (AC3)", () => {
    const { pipeline } = fresh();
    const blockers = readinessBlockers(checked(pipeline.id));
    expect(blockers.length).toBeGreaterThan(0);
    expect(blockers.map((b) => b.id)).toContain("R3");
  });

  it("R3 passes once a channel is connected and enabled", () => {
    const { pipeline, config } = fresh();
    expect(byId(checked(pipeline.id)).R3.status).toBe("fail");
    patch(config, {
      channels: { ...config.channels, sms: { enabled: true, senderId: "CLVXTE" } },
      channelStatus: { ...config.channelStatus, sms: "verified" },
    });
    expect(byId(checked(pipeline.id)).R3.status).toBe("pass");
  });

  it("R5 fails until SMS templates are approved", () => {
    const { pipeline, config } = fresh();
    patch(config, { channels: { ...config.channels, sms: { enabled: true, senderId: "CLVXTE" } }, smsTemplatesApproved: false });
    expect(byId(checked(pipeline.id)).R5.status).toBe("fail");
    patch(agentConfigOf(pipeline.id)!, { smsTemplatesApproved: true });
    expect(byId(checked(pipeline.id)).R5.status).toBe("pass");
  });

  it("R6 fails until SPF, DKIM, DMARC and the footer are in place", () => {
    const { pipeline, config } = fresh();
    patch(config, {
      channels: { ...config.channels, email: { enabled: true, from: "sales@example.com" } },
      emailAuth: { spf: false, dkim: false, dmarc: false },
      emailFooter: { ...config.emailFooter, businessName: "" },
    });
    expect(byId(checked(pipeline.id)).R6.status).toBe("fail");
    patch(agentConfigOf(pipeline.id)!, {
      emailAuth: { spf: true, dkim: true, dmarc: true },
      emailFooter: { businessName: "Cluvex", address: "1 Main St", unsubscribe: true },
    });
    expect(byId(checked(pipeline.id)).R6.status).toBe("pass");
  });

  it("R4 fails when voice is enabled without a verified number or recording notice", () => {
    const { pipeline, config } = fresh();
    patch(config, {
      channels: { ...config.channels, voice: { enabled: true, number: "+91 80 4000 1111" } },
      voiceSetup: { ...config.voiceSetup, numberStatus: "pending", recordingEnabled: true, recordingNotice: "" },
    });
    const check = byId(checked(pipeline.id)).R4;
    expect(check.status).toBe("fail");
    expect(check.message).toMatch(/not verified/);
    expect(check.message).toMatch(/recording/);

    patch(agentConfigOf(pipeline.id)!, { voiceSetup: { ...config.voiceSetup, numberStatus: "verified", recordingEnabled: true, recordingNotice: "This call may be recorded." } });
    expect(byId(checked(pipeline.id)).R4.status).toBe("pass");
  });

  it("R17 passes while voice is off and gates until provider, push and language tests are done", () => {
    const { pipeline, config } = fresh();
    expect(byId(checked(pipeline.id)).R17.status).toBe("pass");

    patch(config, { channels: { ...config.channels, voice: { enabled: true, number: "+91 80 4000 1111" } } });
    let r17 = byId(checked(pipeline.id)).R17;
    expect(r17.status).toBe("fail");
    expect(r17.fix).toBe("voice");
    expect(r17.detail).toMatch(/connect a voice provider/);

    const conn = connectVoiceProvider({ provider: "vapi", apiKey: "sk_live_abcdef123456" }).connection!;
    const ready = agentConfigOf(pipeline.id)!;
    patch(ready, {
      voiceSetup: { ...ready.voiceSetup, connectionId: conn.id, pushedAt: Date.now(), testedLanguages: enabledLanguages(ready.voiceSetup) },
    });
    r17 = byId(checked(pipeline.id)).R17;
    expect(r17.status).toBe("pass");

    const pushed = agentConfigOf(pipeline.id)!;
    patch(pushed, { voiceSetup: { ...pushed.voiceSetup, pushedAt: null } });
    r17 = byId(checked(pipeline.id)).R17;
    expect(r17.status).toBe("fail");
    expect(r17.detail).toMatch(/publish settings/);
  });

  it("every failing check points at a fixable tab", () => {
    const { pipeline } = fresh();
    for (const c of checked(pipeline.id)) {
      if (c.status === "fail" && c.severity === "blocker") expect(c.fix, `${c.id} has no fix link`).toBeTruthy();
    }
  });
});
