// @vitest-environment jsdom
// Meta campaign sync — the Campaigns tab must show what Ad Manager shows: Ads
// Manager-side changes (rename, pause/resume, budget edit, delete) flow back into the
// store, portal-owned fields survive reconciliation, and partial listings never delete
// rows (only an authoritative full listing may).

import { beforeEach, describe, expect, it } from "vitest";
import {
  adoptCampaign,
  getAdsState,
  reconcileMetaCampaigns,
  resetToSeed,
  type SyncCampaignOption,
} from "../store";
import { applyConnectCampaigns, toSyncCampaign } from "../fb-sync";

const campaign = (
  id: string,
  name: string,
  status = "ACTIVE",
  extra: Partial<SyncCampaignOption> = {},
): SyncCampaignOption => ({
  externalId: id,
  name,
  status,
  effectiveStatus: status,
  objective: "sales",
  dailyBudget: 600,
  ...extra,
});

describe("reconcileMetaCampaigns", () => {
  beforeEach(() => {
    resetToSeed();
  });

  it("imports existing campaigns once and is idempotent on re-sync", () => {
    const first = reconcileMetaCampaigns("acc-meta-1", [campaign("101", "23rd Sept"), campaign("102", "Dubai Sales")]);
    expect(first).toEqual({ added: 2, updated: 0, removed: 0 });

    const second = reconcileMetaCampaigns("acc-meta-1", [campaign("101", "23rd Sept"), campaign("102", "Dubai Sales")]);
    expect(second).toEqual({ added: 0, updated: 0, removed: 0 });

    const names = getAdsState()
      .campaigns.filter((c) => c.externalId === "101" || c.externalId === "102")
      .map((c) => c.name);
    expect(names.sort()).toEqual(["23rd Sept", "Dubai Sales"]);
  });

  it("merges newly appearing campaigns", () => {
    reconcileMetaCampaigns("acc-meta-1", [campaign("101", "23rd Sept")]);
    const diff = reconcileMetaCampaigns("acc-meta-1", [campaign("101", "23rd Sept"), campaign("103", "New launch")]);
    expect(diff).toEqual({ added: 1, updated: 0, removed: 0 });
    expect(getAdsState().campaigns.some((c) => c.externalId === "103")).toBe(true);
  });

  it("updates rows changed on Meta (rename / status / budget / objective)", () => {
    reconcileMetaCampaigns("acc-meta-1", [campaign("101", "23rd Sept")]);
    const row = getAdsState().campaigns.find((c) => c.externalId === "101")!;
    adoptCampaign(row.id); // portal-owned flag — must survive the reconcile

    const diff = reconcileMetaCampaigns("acc-meta-1", [
      campaign("101", "23rd Sept — Diwali", "PAUSED", { dailyBudget: 900, objective: "leads" }),
    ]);
    expect(diff).toEqual({ added: 0, updated: 1, removed: 0 });

    const updated = getAdsState().campaigns.find((c) => c.externalId === "101")!;
    expect(updated.id).toBe(row.id); // same row, updated in place
    expect(updated.name).toBe("23rd Sept — Diwali");
    expect(updated.status).toBe("paused");
    expect(updated.dailyBudget).toBe(900);
    expect(updated.objective).toBe("leads");
    expect(updated.managedByAi).toBe(true); // portal-owned preserved
  });

  it("takes Meta's updated_time when Meta really moved, and never churns on echo", () => {
    reconcileMetaCampaigns("acc-meta-1", [campaign("101", "23rd Sept", "ACTIVE", { updatedAt: 1_700_000_000_000 })]);
    const row = getAdsState().campaigns.find((c) => c.externalId === "101")!;
    expect(row.updatedAt).toBe(1_700_000_000_000);

    // Sub-second drift = the local write's echo → no update.
    const echo = reconcileMetaCampaigns("acc-meta-1", [
      campaign("101", "23rd Sept", "ACTIVE", { updatedAt: 1_700_000_000_400 }),
    ]);
    expect(echo.updated).toBe(0);

    // A real Meta-side change hours later syncs the timestamp.
    const moved = reconcileMetaCampaigns("acc-meta-1", [
      campaign("101", "23rd Sept", "ACTIVE", { updatedAt: 1_700_003_600_000 }),
    ]);
    expect(moved.updated).toBe(1);
    expect(getAdsState().campaigns.find((c) => c.externalId === "101")!.updatedAt).toBe(1_700_003_600_000);
  });

  it("removes campaigns deleted on Meta", () => {
    reconcileMetaCampaigns("acc-meta-1", [campaign("101", "Kept"), campaign("102", "Deleted on Meta")]);
    const diff = reconcileMetaCampaigns("acc-meta-1", [campaign("101", "Kept")]);
    expect(diff).toEqual({ added: 0, updated: 0, removed: 1 });
    expect(getAdsState().campaigns.some((c) => c.externalId === "102")).toBe(false);
    expect(getAdsState().campaigns.some((c) => c.externalId === "101")).toBe(true);
  });

  it("never removes portal-local rows or other accounts' campaigns", () => {
    reconcileMetaCampaigns("acc-meta-1", [campaign("101", "Kept"), campaign("local-xyz", "Portal-only draft")]);
    reconcileMetaCampaigns("acc-meta-2", [campaign("201", "Other account")]);

    const diff = reconcileMetaCampaigns("acc-meta-1", [campaign("101", "Kept")]);
    expect(diff.removed).toBe(0); // local-xyz is not a Meta id → never removed
    expect(getAdsState().campaigns.some((c) => c.externalId === "local-xyz")).toBe(true);
    expect(getAdsState().campaigns.some((c) => c.externalId === "201")).toBe(true);
  });

  it("partial listings (connect picker subset) upsert but never delete", () => {
    reconcileMetaCampaigns("acc-meta-1", [campaign("101", "A"), campaign("102", "B")]);
    const diff = reconcileMetaCampaigns("acc-meta-1", [campaign("101", "A — renamed")], { removeMissing: false });
    expect(diff.removed).toBe(0);
    expect(diff.updated).toBe(1);
    expect(getAdsState().campaigns.some((c) => c.externalId === "102")).toBe(true);
    expect(getAdsState().campaigns.find((c) => c.externalId === "101")!.name).toBe("A — renamed");
  });

  it("imports Graph campaigns via toSyncCampaign with real status mapping", () => {
    reconcileMetaCampaigns("acc-meta-1", [
      toSyncCampaign({ id: "12025", name: "Paused one", status: "PAUSED", effectiveStatus: "PAUSED", objective: "OUTCOME_LEADS", dailyBudget: null, createdAt: 1700000000000, updatedAt: 1700000100000 }),
    ]);
    const imported = getAdsState().campaigns.find((c) => c.externalId === "12025");
    expect(imported?.status).toBe("paused");
    expect(imported?.objective).toBe("leads");
    expect(imported?.imported).toBe(true);
  });
});

describe("applyConnectCampaigns", () => {
  beforeEach(() => {
    resetToSeed();
  });

  const accounts = [
    { id: "acc-meta-1", externalId: "act_1" },
    { id: "acc-meta-2", externalId: "act_2" },
  ];

  it("skips accounts whose listing is absent (fetch failed = unknown, not empty)", () => {
    reconcileMetaCampaigns("acc-meta-1", [campaign("101", "A")]);
    reconcileMetaCampaigns("acc-meta-2", [campaign("201", "B")]);

    // act_2 missing from the response — its campaign must survive untouched.
    const totals = applyConnectCampaigns(accounts, {
      act_1: [{ id: "101", name: "A", status: "ACTIVE", effectiveStatus: "ACTIVE", objective: "OUTCOME_SALES", dailyBudget: 600, createdAt: null, updatedAt: null }],
    });
    expect(totals.removed).toBe(0);
    expect(getAdsState().campaigns.some((c) => c.externalId === "201")).toBe(true);
  });

  it("reconciles every account whose listing is present", () => {
    reconcileMetaCampaigns("acc-meta-2", [campaign("201", "Deleted on Meta")]);

    const totals = applyConnectCampaigns(accounts, {
      act_1: [{ id: "101", name: "A", status: "ACTIVE", effectiveStatus: "ACTIVE", objective: "OUTCOME_SALES", dailyBudget: 600, createdAt: null, updatedAt: null }],
      act_2: [], // authoritative: the account really has no campaigns left
    });
    expect(totals).toEqual({ added: 1, updated: 0, removed: 1 });
    expect(getAdsState().campaigns.some((c) => c.externalId === "201")).toBe(false);
    expect(getAdsState().campaigns.some((c) => c.externalId === "101")).toBe(true);
  });
});
