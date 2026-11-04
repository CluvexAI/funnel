// @vitest-environment jsdom
// Campaign row actions (Ad Manager parity): Edit, Clone, Upload to template library,
// Delete — all logged and safe to run repeatedly.

import { beforeEach, describe, expect, it } from "vitest";
import {
  cloneCampaign,
  deleteCampaign,
  getAdsState,
  reconcileMetaCampaigns,
  resetToSeed,
  updateCampaign,
  uploadCampaignTemplate,
} from "../store";

const seedCampaign = () => {
  reconcileMetaCampaigns("acc-meta-1", [
    {
      externalId: "ext-1",
      name: "Dubai Sales campaign 21-08-26",
      status: "PAUSED",
      effectiveStatus: "PAUSED",
      objective: "sales",
      dailyBudget: 600,
      createdAt: 1700000000000,
      updatedAt: 1700000100000,
    },
  ]);
  return getAdsState().campaigns.find((c) => c.externalId === "ext-1")!;
};

describe("campaign row actions", () => {
  beforeEach(() => {
    resetToSeed();
  });

  it("edit changes name/objective and rejects an empty name", () => {
    const c = seedCampaign();
    expect(updateCampaign(c.id, { name: "Dubai Sales — v2", objective: "leads" }).ok).toBe(true);
    const updated = getAdsState().campaigns.find((x) => x.id === c.id)!;
    expect(updated.name).toBe("Dubai Sales — v2");
    expect(updated.objective).toBe("leads");
    expect(updateCampaign(c.id, { name: "   " }).ok).toBe(false);
  });

  it("clone creates a paused copy with the same objective and budget", () => {
    const c = seedCampaign();
    const r = cloneCampaign(c.id);
    expect(r.ok).toBe(true);
    const copy = getAdsState().campaigns.find((x) => x.id === r.newId)!;
    expect(copy.name).toBe("Dubai Sales campaign 21-08-26 (copy)");
    expect(copy.status).toBe("paused");
    expect(copy.objective).toBe("sales");
    expect(copy.dailyBudget).toBe(600);
    expect(copy.externalId).not.toBe(c.externalId);
  });

  it("upload to template library is idempotent per campaign", () => {
    const c = seedCampaign();
    const first = uploadCampaignTemplate(c.id);
    const second = uploadCampaignTemplate(c.id);
    expect(first.ok).toBe(true);
    expect(second.templateId).toBe(first.templateId);
    expect(getAdsState().templates.length).toBe(1);
    expect(getAdsState().templates[0].sourceExternalId).toBe("ext-1");
  });

  it("delete removes the campaign permanently", () => {
    const c = seedCampaign();
    expect(deleteCampaign(c.id).ok).toBe(true);
    expect(getAdsState().campaigns.some((x) => x.id === c.id)).toBe(false);
  });
});
