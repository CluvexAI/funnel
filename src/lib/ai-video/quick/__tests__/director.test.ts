// The AI Video Director: the built-in prompt help and quality check, the input checks, and the fallback when Claude is not available. No network.
import { describe, expect, it, vi } from "vitest";

vi.setConfig({ testTimeout: 90_000 });

async function load(canCall = false) {
  vi.resetModules();
  vi.doMock("@/lib/agents/keys", () => ({ agentCanCall: () => canCall, agentApiKey: () => "KEY" }));
  vi.doMock("@/lib/agents/use", () => ({ openAgentCall: () => ({ stopped: true }) }));
  vi.doMock("@/lib/agents/provider", () => ({ modelFetch: () => fetch, runTags: () => ({}) }));
  return import("../director");
}

describe("improving a prompt", () => {
  it("adds a camera move, movement, light and no-text guidance to a bare idea, and keeps the person's words first", async () => {
    const d = await load();
    const r = d.builtinImprove("a barista making coffee", "video");
    expect(r.prompt.startsWith("a barista making coffee")).toBe(true);
    expect(r.prompt).toMatch(/push-in/);
    expect(r.prompt).toMatch(/no text, no logos/);
    expect(r.notes.length).toBeGreaterThan(1);
    expect(r.planner).toBe("builtin");
  });
  it("does not add a camera move the prompt already has, and asks for no movement for a picture", async () => {
    const d = await load();
    expect(d.builtinImprove("Slow dolly shot of a barista pouring latte art in soft window light", "video").prompt).not.toMatch(/push-in/);
    expect(d.builtinImprove("a bowl of ramen", "image").prompt).not.toMatch(/push-in|movement/);
  });
  it("refuses a missing kind or a too-short prompt, and falls back to the built-in help without Claude", async () => {
    const d = await load();
    expect(await d.improvePrompt("ab", "video")).toMatchObject({ ok: false });
    expect(await d.improvePrompt("a bowl of ramen", "audio")).toMatchObject({ ok: false });
    const out = await d.improvePrompt("a bowl of ramen on a table", "image");
    expect(out.ok && out.result.planner).toBe("builtin");
  });
});

describe("the quality check", () => {
  const scenes = (...p: string[]) => p.map((prompt, i) => ({ id: `s${i}`, prompt }));
  it("passes good scenes with a high score", async () => {
    const d = await load();
    const r = d.builtinReview(scenes(
      "Slow push-in on a baker shaping dough on a floured wooden table, soft morning light",
      "Overhead shot of golden loaves sliding out of a brick oven, steam rising, warm glow",
    ));
    expect(r.issues).toEqual([]);
    expect(r.score).toBe(100);
  });
  it("flags a vague scene, text on screen, a trademark, too many steps and a repeated scene, each with a better prompt", async () => {
    const d = await load();
    const r = d.builtinReview(scenes(
      "a shop",
      "Close-up of a sign that says OPEN with the logo of the bakery, soft daylight, slow pan",
      "Wide shot of a customer drinking a Coca-Cola at the counter, slow pan, soft light, smiling",
      "A baker kneads dough then opens the oven then slices a loaf then serves a customer, slow push-in",
      "Slow push-in on a baker shaping dough on a floured wooden table, soft morning light",
      "Slow push-in on a baker shaping dough on a floured wooden table, soft morning light",
    ));
    const byScene = (id: string) => r.issues.filter((x) => x.sceneId === id);
    expect(byScene("s0")[0].problem).toMatch(/short/i);
    expect(byScene("s1").some((x) => /words or a logo/i.test(x.problem))).toBe(true);
    expect(byScene("s2").some((x) => /trademark/i.test(x.problem))).toBe(true);
    expect(byScene("s2")[0].better).not.toMatch(/Coca/i);
    expect(byScene("s3").some((x) => /one action/i.test(x.problem))).toBe(true);
    expect(byScene("s5").some((x) => /scene 5/i.test(x.problem))).toBe(true);
    expect(r.issues.every((x) => x.better.length >= 10)).toBe(true);
    expect(r.score).toBeLessThan(80);
  });
  it("reviews with the built-in rules when Claude is not available", async () => {
    const d = await load();
    const r = await d.reviewScenes(scenes("a shop", "A slow push-in on a baker shaping dough, soft morning light"), "Warm");
    expect(r.planner).toBe("builtin");
    expect(r.issues.some((x) => x.sceneId === "s0")).toBe(true);
  });
  it("uses Claude's answer when it comes back, and drops its issues for scenes that do not exist", async () => {
    const d = await load(true);
    vi.doMock("@/lib/agents/use", () => ({ openAgentCall: () => ({ stopped: false, model: "m", maxTokens: 10, system: (s: string) => s, log: () => {} }) }));
    const answer = { issues: [{ sceneId: "s1", severity: "fix", problem: "The mood clashes with the shared style.", better: "A calm, warm shot of the baker smiling at the counter" }, { sceneId: "ghost", severity: "fix", problem: "Not a scene", better: "Something else entirely here" }] };
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ content: [{ type: "text", text: JSON.stringify(answer) }], usage: { input_tokens: 5, output_tokens: 5 } }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.resetModules();
    vi.doMock("@/lib/agents/keys", () => ({ agentCanCall: () => true, agentApiKey: () => "KEY" }));
    vi.doMock("@/lib/agents/use", () => ({ openAgentCall: () => ({ stopped: false, model: "m", maxTokens: 10, system: (s: string) => s, log: () => {} }) }));
    vi.doMock("@/lib/agents/provider", () => ({ modelFetch: () => fetch, runTags: () => ({}) }));
    const d2 = await import("../director");
    const r = await d2.reviewScenes(scenes("A slow push-in on a baker shaping dough, soft morning light", "A slow pan across a busy bakery counter at dawn, soft light"), "Warm");
    vi.unstubAllGlobals();
    expect(r.planner).toBe("claude");
    expect(r.issues.map((x) => x.sceneId)).toEqual(["s1"]);
  });
});
