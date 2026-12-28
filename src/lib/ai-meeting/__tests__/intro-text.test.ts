import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

async function load() {
  vi.resetModules();
  process.env.AI_MEETING_STORE_PATH = join(mkdtempSync(join(tmpdir(), "aimeet-intro-")), "store.json");
  return { store: await import("../store"), types: await import("../types") };
}

describe("an owner's own introduction", () => {
  it("is used as written when it already says it is an AI and that the meeting is recorded", async () => {
    const { types } = await load();
    const text = "Hi all, I'm Mira (AI). Heads up: this meeting is recorded. Ask me anything.";
    expect(types.introLine({ name: "Mira", introText: text }, true)).toBe(text);
  });

  it("always adds the AI disclosure and the recording notice when the text leaves them out", async () => {
    const { types } = await load();
    const out = types.introLine({ name: "Mira", introText: "Welcome everyone, glad you could join." }, true);
    expect(out.startsWith("Welcome everyone, glad you could join.")).toBe(true);
    expect(out).toMatch(/AI assistant/);
    expect(out).toMatch(/recorded and transcribed/);
  });

  it("does not mention a recording when the meeting is not recorded, but still says it is an AI", async () => {
    const { types } = await load();
    const out = types.introLine({ name: "Mira", introText: "Hello team." }, false);
    expect(out).toMatch(/AI assistant/);
    expect(out).not.toMatch(/record/i);
  });

  it("accepts Hindi text that says it in Hindi, and cuts anything past the limit", async () => {
    const { types } = await load();
    const hi = "नमस्ते, मैं जॉन (AI) हूँ। यह मीटिंग रिकॉर्ड हो रही है।";
    expect(types.introLine({ name: "John", introText: hi }, true)).toBe(hi);
    expect(types.introLine({ name: "John", introText: "x".repeat(2000) + " AI recorded" }, true).length).toBeLessThan(types.MAX_INTRO_CHARS + 200);
  });

  it("adds the missing notices in the persona's own language, never in English", async () => {
    const { types } = await load();
    const out = types.introLine({ name: "Mira", language: "Hindi", introText: "सभी का स्वागत है।" }, true);
    expect(out.startsWith("सभी का स्वागत है।")).toBe(true);
    expect(out).toContain("AI");
    expect(out).toContain("रिकॉर्ड");
    expect(out).not.toMatch(/\bI'm\b|recorded and transcribed|assistant\./);
  });

  it("falls back to the standard line when there is no text", async () => {
    const { types } = await load();
    expect(types.introLine({ name: "Mira", introText: "   " }, true)).toBe(types.introLine({ name: "Mira" }, true));
  });

  it("is saved with the persona, trimmed, and removed again when emptied", async () => {
    const { store } = await load();
    const made = store.createPersona({ name: "Mira", kind: "fictional", introText: "  Hello from Mira, an AI, this is recorded.  " }, "o");
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    expect(made.value.introText).toBe("Hello from Mira, an AI, this is recorded.");
    const cleared = store.updatePersona(made.value.id, { introText: "" }, "o");
    expect(cleared.ok && cleared.value.introText).toBeUndefined();
  });
});
