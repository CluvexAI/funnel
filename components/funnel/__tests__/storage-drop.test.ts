// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { dropFunnelKeys, getFunnelsRaw, saveFunnel } from "../storage";
import { DEFAULT_PAGE_STATE } from "../state";

const keys = (): string[] => Object.keys(JSON.parse(getFunnelsRaw() ?? "{}") as object).sort();

describe("dropFunnelKeys", () => {
  beforeEach(() => window.localStorage.clear());

  it("does not bring a dropped page name back on the next save", () => {
    saveFunnel(["lm1", "new-customer-offer"], DEFAULT_PAGE_STATE);
    expect(keys()).toEqual(["lm1", "new-customer-offer"]);
    dropFunnelKeys(["new-customer-offer"]);
    expect(keys()).toEqual(["lm1"]);
    saveFunnel(["lm1", "my-page-ab12"], { ...DEFAULT_PAGE_STATE, headline: "Mine" });
    expect(keys()).toEqual(["lm1", "my-page-ab12"]);
  });
});
