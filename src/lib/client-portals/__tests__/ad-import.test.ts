import { describe, expect, it } from "vitest";
import { fromGoogle, fromMeta, googleStatus, metaStatus, pickToImport } from "../ad-import";

describe("status mapping", () => {
  it("maps Meta statuses", () => {
    expect(metaStatus("ACTIVE")).toBe("active");
    expect(metaStatus("paused")).toBe("paused");
    expect(metaStatus("CAMPAIGN_PAUSED")).toBe("paused");
    expect(metaStatus("WITH_ISSUES")).toBe("other");
  });

  it("maps Google statuses", () => {
    expect(googleStatus("ENABLED")).toBe("active");
    expect(googleStatus("PAUSED")).toBe("paused");
    expect(googleStatus("REMOVED")).toBe("other");
  });
});

describe("fromMeta", () => {
  const meta = (over: Partial<{ id: string; name: string; status: string; effectiveStatus: string }> = {}) => ({
    id: "1", name: "Spring sale", status: "ACTIVE", effectiveStatus: "ACTIVE", objective: "OUTCOME_TRAFFIC", dailyBudget: 500, ...over,
  });

  it("keeps real campaigns and drops deleted / archived ones", () => {
    const out = fromMeta([meta(), meta({ id: "2", status: "DELETED", effectiveStatus: "DELETED" }), meta({ id: "3", effectiveStatus: "ARCHIVED" }), meta({ id: "" })]);
    expect(out.map((c) => c.id)).toEqual(["1"]);
    expect(out[0]).toMatchObject({ name: "Spring sale", status: "active", dailyBudget: 500 });
  });

  it("names an unnamed campaign after its id and uses effective status", () => {
    const [c] = fromMeta([meta({ name: "", status: "ACTIVE", effectiveStatus: "PAUSED" })]);
    expect(c.name).toBe("Campaign 1");
    expect(c.status).toBe("paused");
  });
});

describe("fromGoogle", () => {
  it("reads campaign rows and converts the budget from micros", () => {
    const out = fromGoogle([
      { campaign: { id: "123", name: "Search — agency", status: "ENABLED", advertisingChannelType: "SEARCH" }, campaignBudget: { amountMicros: "750000000" } },
      { campaign: { id: 456, status: "PAUSED" } },
      { campaign: {} },
      {},
    ]);
    expect(out).toEqual([
      { id: "123", name: "Search — agency", status: "active", objective: "SEARCH", dailyBudget: 750 },
      { id: "456", name: "Campaign 456", status: "paused", objective: "SEARCH", dailyBudget: null },
    ]);
  });
});

describe("pickToImport", () => {
  const all = ["a", "b", "c"].map((id) => ({ id, name: id, status: "active" as const, objective: "X", dailyBudget: null }));

  it("imports everything that isn't already imported", () => {
    expect(pickToImport(all, "all", new Set(["b"])).map((c) => c.id)).toEqual(["a", "c"]);
  });

  it("imports only the chosen ones, ignoring ids that don't exist in the account", () => {
    expect(pickToImport(all, ["c", "zzz", "b"], new Set()).map((c) => c.id)).toEqual(["b", "c"]);
  });

  it("imports nothing twice", () => {
    expect(pickToImport(all, ["a"], new Set(["a"]))).toEqual([]);
  });
});
