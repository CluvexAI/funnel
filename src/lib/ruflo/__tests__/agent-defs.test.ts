import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

let defs: typeof import("../agent-defs");
beforeEach(async () => {
  const dir = mkdtempSync(join(tmpdir(), "sa-"));
  process.env.RUFLO_SUBAGENTS_PATH = join(dir, "a.json");
  process.env.RUFLO_POLICY_PATH = join(dir, "p.json");
  vi.resetModules();
  defs = await import("../agent-defs");
});

const body = { description: "Reviews code", prompt: "Review it.", model: "inherit", tools: ["Read", "Grep"] };

describe("subagent definitions", () => {
  it("a draft is not sent to runs until it is published", () => {
    expect(defs.saveDraft("reviewer", body, "a@x").ok).toBe(true);
    expect(defs.liveAgentsForRun()).toEqual([]);
    expect(defs.publish("reviewer", "a@x").ok).toBe(true);
    expect(defs.liveAgentsForRun()).toEqual([{ name: "reviewer", description: "Reviews code", prompt: "Review it.", tools: ["Read", "Grep"] }]);
  });

  it("later edits stay in the draft; the live version only changes on publish, and the old one is kept", () => {
    defs.saveDraft("reviewer", body, "a@x");
    defs.publish("reviewer", "a@x");
    defs.saveDraft("reviewer", { ...body, prompt: "Review it harder." }, "a@x");
    expect(defs.liveAgentsForRun()[0].prompt).toBe("Review it.");
    expect(defs.listAgentDefs()[0].unpublished).toBe(true);
    defs.publish("reviewer", "a@x");
    expect(defs.liveAgentsForRun()[0].prompt).toBe("Review it harder.");
    const a = defs.listAgentDefs()[0];
    expect(a.history).toHaveLength(1);
    expect(a.published!.version).toBeGreaterThan(a.history[0] ? (a.history[0] as { version: number }).version : 0);
  });

  it("retiring takes it off runs; bringing it back restores the published version", () => {
    defs.saveDraft("reviewer", body, "a@x");
    defs.publish("reviewer", "a@x");
    defs.setRetired("reviewer", true, "a@x");
    expect(defs.liveAgentsForRun()).toEqual([]);
    expect(defs.listAgentDefs()[0].status).toBe("retired");
    defs.setRetired("reviewer", false, "a@x");
    expect(defs.liveAgentsForRun()).toHaveLength(1);
  });

  it("a live agent cannot be deleted, and a draft can", () => {
    defs.saveDraft("reviewer", body, "a@x");
    defs.publish("reviewer", "a@x");
    expect(defs.deleteDef("reviewer").ok).toBe(false);
    defs.setRetired("reviewer", true, "a@x");
    expect(defs.deleteDef("reviewer").ok).toBe(true);
    expect(defs.listAgentDefs()).toEqual([]);
  });

  it("refuses a shell, nesting, odd names, built-in names, unknown models and empty text", () => {
    expect(defs.saveDraft("reviewer", { ...body, tools: ["Read", "Bash"] }, "a").ok).toBe(false);
    expect(defs.saveDraft("reviewer", { ...body, tools: ["Agent"] }, "a").ok).toBe(false);
    expect(defs.saveDraft("Bad Name", body, "a").ok).toBe(false);
    expect(defs.saveDraft("general-purpose", body, "a").ok).toBe(false);
    expect(defs.saveDraft("reviewer", { ...body, model: "gpt-9" }, "a").ok).toBe(false);
    expect(defs.saveDraft("reviewer", { ...body, prompt: "  " }, "a").ok).toBe(false);
    expect(defs.saveDraft("reviewer", { ...body, description: "" }, "a").ok).toBe(false);
    expect(defs.listAgentDefs()).toEqual([]);
  });

  it("at most 8 can be live", () => {
    for (let i = 0; i < 9; i++) defs.saveDraft(`agent-${i}`, body, "a");
    for (let i = 0; i < 8; i++) expect(defs.publish(`agent-${i}`, "a").ok).toBe(true);
    expect(defs.publish("agent-8", "a")).toMatchObject({ ok: false });
    expect(defs.liveAgentsForRun()).toHaveLength(8);
  });

  it("a model the policy switched off is dropped so the run's own model is used", () => {
    defs.saveDraft("deep", { ...body, model: "claude-opus-5-6" }, "a");
    defs.publish("deep", "a");
    expect(defs.liveAgentsForRun(["claude-opus-5-6"])[0].model).toBe("claude-opus-5-6");
    expect(defs.liveAgentsForRun(["claude-haiku-5-5"])[0]).not.toHaveProperty("model");
  });

  it("the starter agents are drafts, are file-tools-only, and are added once", () => {
    expect(defs.seedDefaults("a").added.sort()).toEqual(["architect", "coder", "reviewer", "tester"]);
    expect(defs.seedDefaults("a").added).toEqual([]);
    expect(defs.liveAgentsForRun()).toEqual([]);
    for (const a of defs.listAgentDefs()) expect(a.draft.tools.every((t) => (defs.SUBAGENT_TOOLS as readonly string[]).includes(t) && t !== "Bash")).toBe(true);
    expect(defs.listAgentDefs().find((a) => a.name === "reviewer")!.draft.tools).toEqual(["Read", "Glob", "Grep"]);
  });
});
