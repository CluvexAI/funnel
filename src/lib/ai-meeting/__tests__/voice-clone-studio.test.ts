import { describe, expect, it } from "vitest";
import { cloneVoice, deleteVoice, speakLine, studioBase, studioConfigured, studioVoices, transcribeClip } from "../voice-clone";

const ENV = { VOICESTUDIO_URL: "http://127.0.0.1:3900", VOICESTUDIO_API_KEY: "studio-secret-1" };
const wav = Buffer.from("RIFFxxxxWAVE");
type Call = { url: string; method: string; headers: Record<string, string> };

function fake(routes: (url: string, init: RequestInit) => Response | Promise<Response>): { f: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  const f = (async (u: string | URL | Request, init: RequestInit = {}) => {
    const url = String(u);
    calls.push({ url, method: init.method ?? "GET", headers: (init.headers ?? {}) as Record<string, string> });
    return routes(url, init);
  }) as typeof fetch;
  return { f, calls };
}
const json = (b: unknown, status = 200): Response => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

describe("Voice Studio address", () => {
  it("is off without VOICESTUDIO_URL and only accepts http(s)", () => {
    expect(studioConfigured({})).toBe(false);
    expect(studioBase({ VOICESTUDIO_URL: "ftp://x" })).toBeNull();
    expect(studioBase({ VOICESTUDIO_URL: "not a url" })).toBeNull();
    expect(studioBase({ VOICESTUDIO_URL: "http://127.0.0.1:3900/" })).toBe("http://127.0.0.1:3900/elevenlabs/v1");
  });
});

describe("cloning with a fallback", () => {
  it("uses ElevenLabs first and does not touch Voice Studio when it works", async () => {
    const { f, calls } = fake(() => json({ voice_id: "eleven12345" }));
    expect(await cloneVoice("Ada", wav, "audio/wav", "wav", "xi-key", f, ENV)).toEqual({ ok: true, voiceId: "eleven12345" });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain("api.elevenlabs.io");
  });

  it("falls back to Voice Studio when ElevenLabs refuses, and marks the voice as Voice Studio's", async () => {
    const { f, calls } = fake((url) => (url.includes("elevenlabs.io") ? json({ detail: { message: "needs subscription" } }, 402) : json({ voice_id: "abc123def" })));
    const r = await cloneVoice("Ada", wav, "audio/wav", "wav", "xi-key", f, ENV);
    expect(r).toEqual({ ok: true, voiceId: "vs-abc123def" });
    expect(calls[1].url).toBe("http://127.0.0.1:3900/elevenlabs/v1/voices/add");
    expect(calls[1].headers["xi-api-key"]).toBe("studio-secret-1");
  });

  it("goes straight to Voice Studio when there is no ElevenLabs key", async () => {
    const { f, calls } = fake(() => json({ voice_id: "abc123def" }));
    expect(await cloneVoice("Ada", wav, "audio/wav", "wav", "", f, ENV)).toEqual({ ok: true, voiceId: "vs-abc123def" });
    expect(calls).toHaveLength(1);
  });

  it("shows both reasons when both fail, and never the keys", async () => {
    const { f } = fake((url) => (url.includes("elevenlabs.io") ? json({}, 402) : json({}, 500)));
    const r = await cloneVoice("Ada", wav, "audio/wav", "wav", "xi-key", f, ENV);
    expect(r.ok).toBe(false);
    if (!r.ok) { expect(r.error).toContain("ElevenLabs"); expect(r.error).toContain("Voice Studio"); expect(r.error).not.toContain("xi-key"); expect(r.error).not.toContain("studio-secret-1"); }
  });

  it("says Voice Studio is not running when it can not be reached", async () => {
    const f = (async (u: string | URL | Request) => { if (String(u).includes("elevenlabs.io")) return json({}, 402); throw new TypeError("fetch failed"); }) as typeof fetch;
    const r = await cloneVoice("Ada", wav, "audio/wav", "wav", "xi-key", f, ENV);
    expect(!r.ok && r.error).toContain("not running");
  });

  it("without Voice Studio, behaves as before", async () => {
    const { f } = fake(() => json({}, 402));
    const r = await cloneVoice("Ada", wav, "audio/wav", "wav", "xi-key", f, {});
    expect(!r.ok && r.error).toContain("cannot clone voices");
  });
});

describe("speaking and deleting go to the service that made the voice", () => {
  it("speaks a Voice Studio voice through Voice Studio with the id unprefixed", async () => {
    const { f, calls } = fake(() => new Response(new Uint8Array([1, 2, 3]), { status: 200 }));
    const r = await speakLine("vs-abc123def", "Hello there", "xi-key", f, ENV);
    expect(r.ok && r.bytes.byteLength).toBe(3);
    expect(calls[0].url).toContain("http://127.0.0.1:3900/elevenlabs/v1/text-to-speech/abc123def");
    expect(calls[0].headers["xi-api-key"]).toBe("studio-secret-1");
  });
  it("still speaks an ElevenLabs voice through ElevenLabs", async () => {
    const { f, calls } = fake(() => new Response(new Uint8Array([9]), { status: 200 }));
    await speakLine("eleven12345", "Hello", "xi-key", f, ENV);
    expect(calls[0].url).toContain("api.elevenlabs.io");
  });
  it("gives a plain message for a Voice Studio voice when it is not set up", async () => {
    const { f } = fake(() => json({}));
    const r = await speakLine("vs-abc123def", "Hello", "xi-key", f, {});
    expect(!r.ok && r.error).toContain("VOICESTUDIO_URL");
  });
  it("deletes on the right side", async () => {
    const { f, calls } = fake(() => json({}));
    expect(await deleteVoice("vs-abc123def", "xi-key", f, ENV)).toBe(true);
    expect(calls[0]).toMatchObject({ method: "DELETE", url: "http://127.0.0.1:3900/elevenlabs/v1/voices/abc123def" });
    expect(await deleteVoice("vs-abc123def", "xi-key", f, {})).toBe(false);
  });
});

describe("speech to text fallback", () => {
  it("uses Voice Studio when ElevenLabs has no key", async () => {
    const { f, calls } = fake(() => json({ text: " hello " }));
    expect(await transcribeClip(Buffer.from("x"), "audio/webm", "", f, ENV)).toEqual({ ok: true, text: "hello" });
    expect(calls[0].url).toContain("/elevenlabs/v1/speech-to-text");
  });
  it("keeps the old message when neither is set up", async () => {
    const { f } = fake(() => json({}));
    const r = await transcribeClip(Buffer.from("x"), "audio/webm", "", f, {});
    expect(!r.ok && r.status).toBe(503);
  });
});

describe("Voice Studio voice list", () => {
  it("lists its default voice and saved profiles with the vs- prefix, sending the key", async () => {
    const { f, calls } = fake(() => json({ voices: [{ voice_id: "default", name: "Default", category: "premade" }, { voice_id: "demo0001", name: "Demo Voice", category: "cloned" }, { name: "no id" }] }));
    const r = await studioVoices(ENV, f);
    expect(r).toEqual({ ok: true, voices: [{ id: "vs-default", name: "Default", cloned: false }, { id: "vs-demo0001", name: "Demo Voice", cloned: true }] });
    expect(calls[0].url).toBe("http://127.0.0.1:3900/elevenlabs/v1/voices");
    expect(calls[0].headers["xi-api-key"]).toBe("studio-secret-1");
  });
  it("says it is still starting (503), not running, or not set up, in plain words", async () => {
    expect(await studioVoices(ENV, fake(() => json({ detail: "[starting]" }, 503)).f)).toMatchObject({ ok: false, error: expect.stringContaining("still starting") });
    expect(await studioVoices(ENV, (async () => { throw new TypeError("fetch failed"); }) as unknown as typeof fetch)).toMatchObject({ ok: false, error: expect.stringContaining("not running") });
    expect(await studioVoices({}, fake(() => json({})).f)).toMatchObject({ ok: false, error: expect.stringContaining("VOICESTUDIO_URL") });
    const out = JSON.stringify(await studioVoices(ENV, fake(() => json({}, 401)).f));
    expect(out).not.toContain("studio-secret-1");
  });
});
