// @vitest-environment jsdom
// Store tests (plan §5.3 LC-3 idempotency, §6.2 undo, §8.2 guardrails / kill switch / audit):
// the mutation layer must be guardrail-checked, idempotent, reversible and hash-chained.

import { beforeEach, describe, expect, it } from "vitest";
import {
  applyRecommendation,
  connectPlatform,
  getAdsState,
  GuardrailError,
  launchDraft,
  resetToSeed,
  saveDraft,
  setCampaignBudget,
  setCampaignStatus,
  setKillSwitch,
  undoAction,
  verifyChain,
} from "../store";
import { defaultPlan } from "../catalog";
import type { CampaignDraft } from "../types";

function draft(): CampaignDraft {
  const plan = defaultPlan();
  plan.accountIds = ["acc-meta-1"];
  return {
    id: "draft-test-1",
    name: "test_launch_20260101",
    plan,
    status: "draft",
    createdBy: "u_admin",
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

beforeEach(() => {
  window.localStorage.clear();
  resetToSeed();
});

describe("seed + audit chain", () => {
  it("seeds Meta connected and Google pending, with a verifiable hash chain", () => {
    const state = getAdsState();
    expect(state.connections.find((c) => c.platform === "meta")?.status).toBe("connected");
    expect(state.connections.some((c) => c.platform === "google")).toBe(false);
    expect(state.campaigns.length).toBe(3);
    const verdict = verifyChain(state.actionLog);
    expect(verdict.ok).toBe(true);
    expect(verdict.checked).toBe(state.actionLog.length);
  });
});

describe("connectPlatform", () => {
  it("connects Google, imports existing campaigns read-only and seeds insights", () => {
    connectPlatform({
      platform: "google",
      authType: "mcc_link",
      readOnly: false,
      displayName: "Cluvex Google Ads (MCC)",
      selected: [{ externalId: "123-456-7890", name: "Cluvex Digital — Google Ads", currency: "INR", manager: "999-888-7777" }],
    });
    const state = getAdsState();
    const google = state.campaigns.filter((c) => c.platform === "google");
    expect(google).toHaveLength(1);
    expect(google[0].imported).toBe(true);
    expect(google[0].managedByAi).toBe(false);
    expect(state.insights.some((r) => r.campaignId === google[0].id)).toBe(true);
    expect(verifyChain(state.actionLog).ok).toBe(true);
  });

  it("is idempotent for the same selection", () => {
    const opts = {
      platform: "google" as const,
      authType: "mcc_link" as const,
      readOnly: false,
      displayName: "MCC",
      selected: [{ externalId: "123-456-7890", name: "A", currency: "INR" }],
    };
    connectPlatform(opts);
    const count = getAdsState().connections.length;
    connectPlatform(opts);
    expect(getAdsState().connections.length).toBe(count);
  });
});

describe("launchDraft", () => {
  it("creates campaign objects and is idempotent", () => {
    saveDraft(draft());
    const res1 = launchDraft("draft-test-1", { mode: "paused", approvedBy: "u_admin" });
    expect(res1.ok).toBe(true);
    expect(res1.campaignIds).toHaveLength(1);
    const after1 = getAdsState().campaigns.length;

    const res2 = launchDraft("draft-test-1", { mode: "paused", approvedBy: "u_admin" });
    expect(res2.campaignIds).toEqual(res1.campaignIds);
    expect(getAdsState().campaigns.length).toBe(after1);
    expect(verifyChain(getAdsState().actionLog).ok).toBe(true);
  });

  it("creates the campaign paused when mode is paused", () => {
    saveDraft(draft());
    const res = launchDraft("draft-test-1", { mode: "paused", approvedBy: "u_admin" });
    const camp = getAdsState().campaigns.find((c) => c.id === res.campaignIds[0]);
    expect(camp?.status).toBe("paused");
    expect(camp?.draftId).toBe("draft-test-1");
  });
});

describe("guardrails", () => {
  it("blocks budget changes above the max change percentage", () => {
    expect(() => setCampaignBudget("camp-1", 2000)).toThrow(GuardrailError);
    expect(getAdsState().campaigns.find((c) => c.id === "camp-1")?.dailyBudget).toBe(800);
  });

  it("blocks budget changes above the daily cap", () => {
    expect(() => setCampaignBudget("camp-1", 9999)).toThrow(GuardrailError);
  });

  it("allows budget changes within the guardrail", () => {
    setCampaignBudget("camp-1", 900);
    expect(getAdsState().campaigns.find((c) => c.id === "camp-1")?.dailyBudget).toBe(900);
  });
});

describe("undo", () => {
  it("restores the previous budget and marks the entry undone", () => {
    setCampaignBudget("camp-1", 900);
    const entry = getAdsState().actionLog.filter((e) => e.actionType === "campaign.budget").pop();
    expect(entry?.inverse).toEqual({ dailyBudget: 800 });
    const res = undoAction(entry!.id);
    expect(res.ok).toBe(true);
    expect(getAdsState().campaigns.find((c) => c.id === "camp-1")?.dailyBudget).toBe(800);
    expect(getAdsState().actionLog.find((e) => e.id === entry!.id)?.undone).toBe(true);
    expect(verifyChain(getAdsState().actionLog).ok).toBe(true);
  });

  it("refuses to undo entries without an inverse", () => {
    const entry = getAdsState().actionLog.find((e) => e.inverse === null);
    const res = undoAction(entry!.id);
    expect(res.ok).toBe(false);
    expect(res.error).toContain("not reversible");
  });
});

describe("kill switch", () => {
  it("blocks AI actions while on and logs the toggle", () => {
    setKillSwitch(true);
    const res = applyRecommendation("rec-1");
    expect(res.ok).toBe(false);
    expect(res.error).toContain("Kill switch");
    expect(getAdsState().recommendations.find((r) => r.id === "rec-1")?.status).toBe("pending");
    expect(getAdsState().actionLog.some((e) => e.actionType === "kill_switch.on")).toBe(true);
    setKillSwitch(false);
    const applied = applyRecommendation("rec-1");
    expect(applied.ok).toBe(true);
    expect(getAdsState().campaigns.find((c) => c.id === "camp-2")?.dailyBudget).toBe(330);
    expect(verifyChain(getAdsState().actionLog).ok).toBe(true);
  });
});

describe("campaign status", () => {
  it("records before/after and supports bulk changes", () => {
    setCampaignStatus(["camp-1", "camp-2"], "paused");
    const state = getAdsState();
    expect(state.campaigns.find((c) => c.id === "camp-1")?.status).toBe("paused");
    expect(state.campaigns.find((c) => c.id === "camp-2")?.status).toBe("paused");
    const logs = state.actionLog.filter((e) => e.actionType === "campaign.status").slice(-2);
    expect(logs).toHaveLength(2);
    expect(logs[0].after).toEqual({ status: "paused" });
  });
});
