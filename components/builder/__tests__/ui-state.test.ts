import { describe, expect, it } from "vitest";
import { computeScale, DEFAULT_UI_STATE, LOGICAL_WIDTH, mergeUiState } from "../ui-state";

describe("workspace UI state (plan §7.1)", () => {
  it("falls back to defaults for empty or invalid payloads", () => {
    expect(mergeUiState(null)).toEqual(DEFAULT_UI_STATE);
    expect(mergeUiState({ mode: "banana", device: "watch", zoom: "9000" })).toMatchObject({
      mode: "design",
      device: "desktop",
      zoom: "fit",
    });
  });

  it("merges partial payloads and clamps panel widths", () => {
    const merged = mergeUiState({
      leftPanel: { collapsed: true, width: 9999, tab: "layers" },
      rightPanel: { width: 120 },
      mode: "preview",
      device: "mobile",
      zoom: "75",
      unknownKey: true,
    });
    expect(merged.leftPanel).toEqual({ collapsed: true, width: 420, tab: "layers" });
    expect(merged.rightPanel.width).toBe(280);
    expect(merged.rightPanel.tab).toBe("inspector");
    expect(merged.mode).toBe("preview");
    expect(merged.device).toBe("mobile");
    expect(merged.zoom).toBe("75");
  });

  it("keeps panel defaults when only some fields are set", () => {
    const merged = mergeUiState({ rightPanel: { tab: "globals" } });
    expect(merged.rightPanel).toEqual({ ...DEFAULT_UI_STATE.rightPanel, tab: "globals" });
  });
});

describe("canvas scaling (plan §4.4)", () => {
  it("fits the logical width into the available space, never above 100%", () => {
    expect(computeScale("fit", LOGICAL_WIDTH.desktop, 900)).toBeCloseTo(900 / 1280);
    expect(computeScale("fit", LOGICAL_WIDTH.desktop, 2000)).toBe(1);
  });

  it("honours fixed zoom percentages", () => {
    expect(computeScale("50", LOGICAL_WIDTH.mobile, 2000)).toBe(0.5);
    expect(computeScale("75", LOGICAL_WIDTH.tablet, 400)).toBe(0.75);
    expect(computeScale("100", LOGICAL_WIDTH.desktop, 400)).toBe(1);
    expect(computeScale("125", LOGICAL_WIDTH.desktop, 400)).toBe(1.25);
  });

  it("uses true device widths (Desktop 1280, Tablet 768, Mobile 390)", () => {
    expect(LOGICAL_WIDTH).toEqual({ desktop: 1280, tablet: 768, mobile: 390 });
  });
});
