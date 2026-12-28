import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

let mod: typeof import("../policy");
beforeEach(async () => {
  process.env.RUFLO_POLICY_PATH = join(mkdtempSync(join(tmpdir(), "rp-")), "p.json");
  vi.resetModules();
  mod = await import("../policy");
});

describe("coding policy", () => {
  it("starts on, with every model", () => {
    const p = mod.getPolicy();
    expect(p.enabled).toBe(true);
    expect(p.models).toEqual([...mod.ALL_MODELS]);
    expect(p.web).toBe(false);
  });
  it("saves the kill switch and limits", () => {
    expect(mod.setPolicy({ enabled: false, maxTurns: 10, runSeconds: 120 }, "admin@x").ok).toBe(true);
    expect(mod.getPolicy()).toMatchObject({ enabled: false, maxTurns: 10, runSeconds: 120, updatedBy: "admin@x" });
  });
  it("refuses values outside the limits and unknown models", () => {
    expect(mod.setPolicy({ maxTurns: 500 }, "a").ok).toBe(false);
    expect(mod.setPolicy({ runSeconds: 5 }, "a").ok).toBe(false);
    expect(mod.setPolicy({ models: ["gpt-9"] }, "a").ok).toBe(false);
    expect(mod.setPolicy({ models: [] }, "a").ok).toBe(false);
    expect(mod.setPolicy({ enabled: "no" }, "a").ok).toBe(false);
    expect(mod.getPolicy().maxTurns).toBe(mod.DEFAULT_POLICY.maxTurns);
  });
  it("keeps the live preview and GitHub off until the admin switches them on", () => {
    expect(mod.getPolicy()).toMatchObject({ livePreview: false, github: false });
    expect(mod.setPolicy({ livePreview: true }, "a").ok).toBe(true);
    expect(mod.getPolicy()).toMatchObject({ livePreview: true, github: false });
    expect(mod.setPolicy({ github: "yes" }, "a").ok).toBe(false);
    expect(mod.setPolicy({ livePreview: 1 }, "a").ok).toBe(false);
    expect(mod.getPolicy().github).toBe(false);
  });
  it("keeps commands in the sandbox off until the admin switches them on", () => {
    expect(mod.getPolicy().commands).toBe(false);
    expect(mod.setPolicy({ commands: 1 }, "a").ok).toBe(false);
    expect(mod.getPolicy().commands).toBe(false);
    expect(mod.setPolicy({ commands: true }, "a").ok).toBe(true);
    expect(mod.getPolicy()).toMatchObject({ commands: true, userMcp: false, github: false });
  });
  it("keeps resellers' own MCP servers off until the admin switches them on", () => {
    expect(mod.getPolicy().userMcp).toBe(false);
    expect(mod.setPolicy({ userMcp: "yes" }, "a").ok).toBe(false);
    expect(mod.getPolicy().userMcp).toBe(false);
    expect(mod.setPolicy({ userMcp: true }, "a").ok).toBe(true);
    expect(mod.getPolicy().userMcp).toBe(true);
  });
});
