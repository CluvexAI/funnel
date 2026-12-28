import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.setConfig({ testTimeout: 60_000 }); // the AI Meeting store is large: its first import can be slow

const voice = (id: string, name: string, description: string) => ({ id, name, description, previewUrl: "" });
const VOICES = [
  voice("v_deep001", "Brock", "male, american, deep, intense"),
  voice("v_kid0001", "Lily", "female, young, excited"),
  voice("v_calm001", "Rachel", "female, american, calm, clear narration"),
  voice("v_warm001", "Sarah", "female, british, warm, professional"),
  voice("v_plain01", "Dan", "male, plain"),
];

async function load() {
  vi.resetModules();
  process.env.AI_MEETING_STORE_PATH = join(mkdtempSync(join(tmpdir(), "vsl-presenter-")), "store.json");
  return { p: await import("../presenter"), store: await import("@/lib/ai-meeting/store"), voice: await import("../voice") };
}
const deps = (over: Partial<import("../presenter").PresenterDeps> = {}): import("../presenter").PresenterDeps => ({ configured: () => true, voices: async () => ({ ok: true, voices: VOICES }), ...over });

describe("choosing the voice", () => {
  it("prefers a calm, clear voice for narration and avoids loud or young ones", async () => {
    const m = await load();
    expect(m.p.pickVoice(VOICES)!.name).toBe("Rachel");
    expect(m.p.scoreVoice(VOICES[0])).toBeLessThan(m.p.scoreVoice(VOICES[2]));
    expect(m.p.scoreVoice(VOICES[1])).toBeLessThan(m.p.scoreVoice(VOICES[3]));
  });
  it("gives the same voice for the same list, and null for an empty one", async () => {
    const m = await load();
    expect(m.p.pickVoice([...VOICES].reverse())!.id).toBe(m.p.pickVoice(VOICES)!.id);
    expect(m.p.pickVoice([])).toBeNull();
  });
});

describe("the ready-made presenter", () => {
  it("is made as an original character with the best voice, and can then present a video", async () => {
    const m = await load();
    const r = await m.p.ensurePresenter("o", deps());
    expect(r).toMatchObject({ ok: true, created: true, voice: "Rachel" });
    if (!r.ok) return;
    expect(r.persona).toMatchObject({ kind: "fictional", status: "active", role: m.p.PRESENTER_ROLE, voiceChoice: { mode: "library", id: "v_calm001" } });
    expect(r.persona.neverCommit).toEqual(expect.arrayContaining(["prices", "guarantees"]));
    expect(m.voice.voiceIdOf(r.persona)).toBe("v_calm001");
    expect(m.store.listPersonas().filter((x) => x.role === m.p.PRESENTER_ROLE)).toHaveLength(1);
  });

  it("is not made twice", async () => {
    const m = await load();
    const a = await m.p.ensurePresenter("o", deps());
    const b = await m.p.ensurePresenter("o", deps({ voices: async () => { throw new Error("must not be asked again"); } }));
    expect(b).toMatchObject({ ok: true, created: false });
    expect(a.ok && b.ok && a.persona.id === b.persona.id).toBe(true);
    expect(m.store.listPersonas()).toHaveLength(1);
  });

  it("says why when it cannot be made, and makes nothing", async () => {
    const m = await load();
    expect(await m.p.ensurePresenter("o", deps({ configured: () => false }))).toMatchObject({ ok: false, error: expect.stringContaining("ElevenLabs key") });
    expect(await m.p.ensurePresenter("o", deps({ voices: async () => ({ ok: false, error: "Could not reach ElevenLabs." }) }))).toMatchObject({ ok: false, error: "Could not reach ElevenLabs." });
    expect(await m.p.ensurePresenter("o", deps({ voices: async () => ({ ok: true, voices: [] }) }))).toMatchObject({ ok: false });
    expect(m.store.listPersonas()).toEqual([]);
  });

  it("uses Voice Studio's own voice when it is set up, without asking ElevenLabs", async () => {
    const m = await load();
    const r = await m.p.ensurePresenter("o", deps({
      studio: () => true,
      studioVoices: async () => ({ ok: true, voices: [{ id: "vs-default", name: "Default", cloned: false }, { id: "vs-demo0001", name: "Demo Voice", cloned: true }] }),
      voices: async () => { throw new Error("ElevenLabs must not be asked"); },
      configured: () => false,
    }));
    expect(r).toMatchObject({ ok: true, created: true, voice: "Voice Studio" });
    if (!r.ok) return;
    expect(r.persona.voiceChoice).toMatchObject({ mode: "library", id: "vs-default" }); // never a saved profile: that is somebody's cloned voice
    expect(m.voice.voiceIdOf(r.persona)).toBe("vs-default");
  });

  it("says why Voice Studio cannot be used, instead of falling back silently", async () => {
    const m = await load();
    const down = await m.p.ensurePresenter("o", deps({ studio: () => true, studioVoices: async () => ({ ok: false, error: "Voice Studio is not running or can not be reached from this server." }) }));
    expect(down).toMatchObject({ ok: false, error: expect.stringContaining("not running") });
    const noDefault = await m.p.ensurePresenter("o", deps({ studio: () => true, studioVoices: async () => ({ ok: true, voices: [] }) }));
    expect(noDefault).toMatchObject({ ok: false, error: expect.stringContaining("default voice") });
    expect(m.store.listPersonas()).toEqual([]);
  });

  it("lets a Voice Studio presenter speak without an ElevenLabs key, and asks for the address when it is missing", async () => {
    const m = await load();
    const made = await m.p.ensurePresenter("o", deps({ studio: () => true, studioVoices: async () => ({ ok: true, voices: [{ id: "vs-default", name: "Default", cloned: false }] }), configured: () => false }));
    if (!made.ok) throw new Error(made.error);
    delete process.env.ELEVENLABS_API_KEY;
    process.env.VOICESTUDIO_URL = "http://127.0.0.1:3900";
    expect(m.voice.loadPresenter(made.persona.id)).toMatchObject({ ok: true, presenter: { voiceId: "vs-default" } });
    delete process.env.VOICESTUDIO_URL;
    expect(m.voice.loadPresenter(made.persona.id)).toMatchObject({ ok: false, error: expect.stringContaining("VOICESTUDIO_URL") });
  });

  it("finishes a half-made one instead of making another", async () => {
    const m = await load();
    const half = m.store.createPersona({ ...m.p.PRESENTER_SPEC, neverCommit: [...m.p.PRESENTER_SPEC.neverCommit] }, "o");
    expect(half.ok).toBe(true);
    const r = await m.p.ensurePresenter("o", deps());
    expect(r).toMatchObject({ ok: true, created: false });
    expect(m.store.listPersonas()).toHaveLength(1);
    expect(m.voice.voiceIdOf(m.store.listPersonas()[0])).toBe("v_calm001");
  });
});
