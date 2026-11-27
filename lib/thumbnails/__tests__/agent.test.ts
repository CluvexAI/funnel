import { describe, expect, it } from "vitest";
import { cleanHookText, rulesHooks, splitLines, validateHook, writeHooks, type Deps } from "../agent";
import type { Slot } from "../variants";

const ctx = { title: "7 mistakes new YouTubers make", description: "Beginner mistakes." };
const slots: Slot[] = ["curiosity", "number", "warning", "how-to"].map((angle) => ({ angle: angle as Slot["angle"], layout: "big-center", palette: "contrast", emphasis: "box" }));
const req = { ...ctx, niche: "", language: "English", slots };
const llm = (data: unknown, provider: "anthropic" | "builtin" = "anthropic"): Deps => ({ llm: (async () => ({ ok: true, data, provider, raw: "" })) as unknown as Deps["llm"] });

describe("hook cleaning", () => {
  it("strips markup, links and emojis", () => {
    expect(cleanHookText("<b>BIG</b> win 🔥 https://x.com now")).toBe("BIG win now");
  });
  it("spreads up to five words over balanced lines", () => {
    expect(splitLines(["A"])).toEqual(["A"]);
    expect(splitLines(["A", "B", "C"])).toEqual(["A", "B C"]);
    expect(splitLines(["A", "B", "C", "D", "E"])).toEqual(["A B", "C", "D E"]);
    expect(splitLines("A B C D E F G".split(" ")).join(" ").split(" ")).toHaveLength(5);
  });
  it("refuses more than five words, an empty hook, an invented number and a repeat of the title", () => {
    expect(validateHook("ONE TWO THREE FOUR FIVE SIX", ctx)).toBeNull();
    expect(validateHook("", ctx)).toBeNull();
    expect(validateHook("MAKE 10X MORE MONEY", ctx)).toBeNull();
    expect(validateHook("7 MISTAKES NEW", ctx)).toBeNull();
    expect(validateHook("STOP MAKING THESE", ctx)).toEqual(["STOP", "MAKING THESE"]);
    expect(validateHook("ALL 7 EXPLAINED", ctx)).not.toBeNull();
  });
});

describe("the rules (no model)", () => {
  it("write one different hook per slot, at most five words, built from the title", () => {
    const hooks = rulesHooks(req);
    expect(hooks).toHaveLength(4);
    expect(new Set(hooks.map((h) => h.hook.join(" "))).size).toBe(4);
    for (const h of hooks) { expect(h.hook.join(" ").split(" ").length).toBeLessThanOrEqual(5); expect(h.origin).toBe("rules"); }
    expect(hooks[1].hook.join(" ")).toContain("7");
  });
});

describe("the how-to hook", () => {
  const howTo = (title: string) => rulesHooks({ ...req, title, slots: [{ angle: "how-to", layout: "big-center", palette: "contrast", emphasis: "none" }] })[0].hook.join(" ");
  it("repeats the subject only when the title says how to, and never makes a broken sentence otherwise", () => {
    expect(howTo("How to grow on YouTube fast")).toBe("HOW TO GROW ON");
    expect(howTo("7 mistakes new YouTubers make")).not.toMatch(/^HOW TO/);
    expect(howTo("7 mistakes new YouTubers make")).toBe("MISTAKES YOUTUBERS EXPLAINED");
  });
});

describe("writeHooks", () => {
  it("uses the model's words when they are valid, and says so", async () => {
    const out = await writeHooks(req, llm({ variants: [0, 1, 2, 3].map((i) => ({ slot: i, hook: ["NOBODY TELLS YOU", "THE REAL STORY", "WATCH BEFORE POSTING", "AVOID THESE ERRORS"][i], highlight: "NOBODY", scenePrompt: "a desk", reason: "r" })) }));
    expect(out.engine).toBe("model");
    expect(out.hooks.every((h) => h.origin === "model")).toBe(true);
  });
  it("falls back to the rules for a slot whose hook is unusable, and for the whole run when there is no model", async () => {
    const mixed = await writeHooks(req, llm({ variants: [{ slot: 0, hook: "GOOD ONE HERE" }, { slot: 1, hook: "TOO MANY WORDS IN THIS ONE HERE" }] }));
    expect(mixed.hooks[0].origin).toBe("model");
    expect(mixed.hooks[1].origin).toBe("rules");
    const none = await writeHooks(req, llm(null, "builtin"));
    expect(none.engine).toBe("rules");
    const junk = await writeHooks(req, llm("not json"));
    expect(junk.engine).toBe("rules");
  });
  it("falls back when the model call throws", async () => {
    const out = await writeHooks(req, { llm: (async () => { throw new Error("down"); }) as unknown as Deps["llm"] });
    expect(out.engine).toBe("rules");
    expect(out.hooks).toHaveLength(4);
  });
  it("does not use the same words twice", async () => {
    const out = await writeHooks(req, llm({ variants: slots.map((_, i) => ({ slot: i, hook: "SAME WORDS" })) }));
    expect(new Set(out.hooks.map((h) => h.hook.join(" "))).size).toBe(4);
  });
});
