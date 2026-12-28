// AI Meeting animated face: the mouth maths and the voice feed the face page reads.
import { describe, expect, it } from "vitest";
import { DEFAULT_MOUTH, cleanEyes, cleanMouth, faceMotion, jawDrop, levelFromSamples, mouthParts, nextOpening } from "../face-math";
import { FACE_ALIVE_MS, clipMs, faceAlive, faceClip, faceClose, faceFeed, faceSay } from "../face";

const quiet = new Uint8Array(512).fill(128);
const loud = Uint8Array.from({ length: 512 }, (_, i) => (i % 2 ? 228 : 28));

describe("mouth maths", () => {
  it("reads silence and room noise as closed, and a loud voice as open", () => {
    expect(levelFromSamples(quiet)).toBe(0);
    expect(levelFromSamples(Uint8Array.from({ length: 512 }, (_, i) => 128 + (i % 2 ? 1 : -1)))).toBe(0);
    expect(levelFromSamples(loud)).toBeGreaterThan(0.9);
    expect(levelFromSamples([])).toBe(0);
  });
  it("opens faster than it closes, and stays between 0 and 1", () => {
    const opened = nextOpening(0, 1, 40);
    const closed = 1 - nextOpening(1, 0, 40);
    expect(opened).toBeGreaterThan(closed);
    expect(nextOpening(0.5, 5, 1000)).toBeLessThanOrEqual(1);
    expect(nextOpening(0.5, -3, 1000)).toBeGreaterThanOrEqual(0);
    expect(nextOpening(0.4, 0.4, 100)).toBeCloseTo(0.4);
  });
  it("drops the jaw a little, never more than a few percent of the picture", () => {
    expect(jawDrop(0, 720)).toBe(0);
    expect(jawDrop(1, 720)).toBeLessThan(720 * 0.05);
    expect(jawDrop(9, 720)).toBe(jawDrop(1, 720));
  });
  it("keeps a placed mouth inside the picture and falls back to the default", () => {
    expect(cleanMouth({ x: 5, y: -2 })).toEqual({ x: 0.8, y: 0.15 });
    expect(cleanMouth({ x: 0.45, y: 0.7 })).toEqual({ x: 0.45, y: 0.7 });
    expect(cleanMouth(null)).toEqual(DEFAULT_MOUTH);
    expect(cleanMouth({ x: "nope", y: NaN })).toEqual(DEFAULT_MOUTH);
  });
});

describe("the face page's voice feed", () => {
  const mp3 = (n: number) => ({ bytes: Buffer.alloc(n, 1), mime: "audio/mpeg" });

  it("hands each clip over once, in order, and keeps the audio for the page to fetch", () => {
    faceClose("m1");
    expect(faceSay("m1", mp3(16_000), 1000)).toBe(2000);
    faceSay("m1", mp3(8_000), 1000);
    const first = faceFeed("m1", 0, 1000);
    expect(first.items.map((i) => i.seq)).toEqual([1, 2]);
    expect(faceFeed("m1", 1, 1000).items.map((i) => i.seq)).toEqual([2]);
    expect(faceFeed("m1", 2, 1000).items).toEqual([]);
    expect(faceClip("m1", first.items[0].clip)?.mime).toBe("audio/mpeg");
    expect(faceClip("m1", "nope")).toBeNull();
    expect(faceClip("other", first.items[0].clip)).toBeNull();
  });
  it("refuses an empty or oversized clip", () => {
    expect(faceSay("m2", mp3(0))).toBeNull();
    expect(faceSay("m2", mp3(5 * 1024 * 1024))).toBeNull();
  });
  it("counts the page as present only while it keeps asking", () => {
    faceClose("m3");
    expect(faceAlive("m3", 1000)).toBe(false); // never asked
    faceFeed("m3", 0, 1000);
    expect(faceAlive("m3", 1000 + FACE_ALIVE_MS - 1)).toBe(true);
    expect(faceAlive("m3", 1000 + FACE_ALIVE_MS + 1)).toBe(false);
  });
  it("works out a clip's length from its size, at least one second", () => {
    expect(clipMs(80_000)).toBe(10_000);
    expect(clipMs(10)).toBe(1000);
  });
  it("forgets a meeting that is closed", () => {
    faceSay("m4", mp3(8000));
    faceClose("m4");
    expect(faceFeed("m4", 0).items).toEqual([]);
  });
});

describe("the bot's animated-face camera", () => {
  it("joins with the face page as the camera, on the bigger bot, and no still picture", async () => {
    const { joinMeeting } = await import("../recall");
    let body: Record<string, unknown> = {};
    const f = (async (_u: string, init: RequestInit) => { body = JSON.parse(String(init.body)); return new Response(JSON.stringify({ id: "bot_1" }), { status: 200 }); }) as unknown as typeof fetch;
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
    await joinMeeting({ url: "https://meet.google.com/a-b-c", name: "Mira (AI)", intro: "hi", faceUrl: "https://app.example.com/ai-stage/m1/tok/face", cameraJpeg: jpeg }, { RECALL_API_KEY: "k" }, f);
    expect(body.output_media).toEqual({ camera: { kind: "webpage", config: { url: "https://app.example.com/ai-stage/m1/tok/face" } } });
    expect(body.variant).toMatchObject({ zoom: "web_4_core", google_meet: "web_4_core", microsoft_teams: "web_4_core" });
    expect(body.automatic_video_output).toBeUndefined(); // Recall does not allow a still picture together with a webpage camera
    expect(body.automatic_audio_output).toBeDefined(); // the silent track that keeps the audio endpoint available as a fallback
  });
  it("without a face page, nothing about the camera changes", async () => {
    const { joinMeeting } = await import("../recall");
    let body: Record<string, unknown> = {};
    const f = (async (_u: string, init: RequestInit) => { body = JSON.parse(String(init.body)); return new Response(JSON.stringify({ id: "bot_2" }), { status: 200 }); }) as unknown as typeof fetch;
    await joinMeeting({ url: "https://meet.google.com/a-b-c", name: "Mira (AI)", intro: "hi" }, { RECALL_API_KEY: "k" }, f);
    expect(body.output_media).toBeUndefined();
    expect(body.variant).toBeUndefined();
  });
});

describe("when the animated face can be used", () => {
  const photo = { mime: "image/jpeg", size: 10, at: 1 };
  const persona = (withPhoto: boolean) => ({ id: "p1", name: "Mira", media: withPhoto ? { photo } : {} }) as never;
  const meeting = (over: object = {}) => ({ id: "m1", face: true, platform: "meet", ...over }) as never;
  const RECALL = { MEETING_BOT_PROVIDER: "recall", RECALL_API_KEY: "k", APP_BASE_URL: "https://app.example.com" };

  it("gives the face page address (under the signed stage address) when everything is in place", async () => {
    const { faceCamera } = await import("../store");
    const r = faceCamera(meeting(), persona(true), RECALL);
    expect(r.note).toBeUndefined();
    expect(r.url).toMatch(/^https:\/\/app\.example\.com\/ai-stage\/m1\/\d+\.[\w-]+\/face$/);
  });
  it("says why not: off, own room, no Recall, no photo, no public address", async () => {
    const { faceCamera } = await import("../store");
    expect(faceCamera(meeting({ face: false }), persona(true), RECALL)).toEqual({});
    expect(faceCamera(meeting({ platform: "cluvex" }), persona(true), RECALL)).toEqual({});
    expect(faceCamera(meeting(), persona(true), { ...RECALL, MEETING_BOT_PROVIDER: "meetingbaas", MEETING_BAAS_API_KEY: "b" }).note).toMatch(/Recall/);
    expect(faceCamera(meeting(), persona(false), RECALL).note).toMatch(/photo/);
    expect(faceCamera(meeting(), persona(true), { ...RECALL, APP_BASE_URL: "http://localhost:3000" }).note).toMatch(/public https/);
  });
});

describe("faceMotion", () => {
  const sweep = (speaking: boolean, level: number) => Array.from({ length: 4000 }, (_, i) => faceMotion(i * 25, speaking, level));
  const range = (xs: number[]) => Math.max(...xs) - Math.min(...xs);

  it("stays small enough to look like a person, never a puppet", () => {
    for (const m of [...sweep(true, 1), ...sweep(false, 0)]) {
      expect(Math.abs(m.dx)).toBeLessThan(16);
      expect(Math.abs(m.dy)).toBeLessThan(20);
      expect(Math.abs(m.rot)).toBeLessThan(0.04);
      expect(m.scale).toBeGreaterThan(0.99);
      expect(m.scale).toBeLessThan(1.012);
      expect(m.blink).toBeGreaterThanOrEqual(0);
      expect(m.blink).toBeLessThanOrEqual(1);
    }
  });

  it("moves its head more while it speaks than when it is idle", () => {
    expect(range(sweep(true, 0.8).map((m) => m.dx))).toBeGreaterThan(range(sweep(false, 0).map((m) => m.dx)) * 1.5);
    expect(range(sweep(true, 0.8).map((m) => m.dy))).toBeGreaterThan(range(sweep(false, 0).map((m) => m.dy)));
  });

  it("blinks now and then, for a fraction of a second, at uneven times", () => {
    const m = sweep(false, 0);
    const shut = m.filter((x) => x.blink > 0.5).length;
    expect(shut).toBeGreaterThan(0);
    expect(shut / m.length).toBeLessThan(0.08);
    const starts = m.map((x, i) => (x.blink > 0.05 && (i === 0 || m[i - 1].blink <= 0.05) ? i * 25 : -1)).filter((v) => v >= 0);
    const gaps = starts.slice(1).map((v, i) => v - starts[i]);
    expect(new Set(gaps).size).toBeGreaterThan(1);
    expect(Math.min(...gaps)).toBeGreaterThan(800);
  });

  it("is the same on every run", () => {
    expect(faceMotion(12345, true, 0.4)).toEqual(faceMotion(12345, true, 0.4));
  });
});

describe("cleanEyes", () => {
  it("keeps placed eyes inside sensible limits", () => {
    expect(cleanEyes({ x: 0.5, y: 0.4, gap: 0.08 })).toEqual({ x: 0.5, y: 0.4, gap: 0.08 });
    expect(cleanEyes({ x: 5, y: -3, gap: 1 })).toEqual({ x: 0.8, y: 0.1, gap: 0.2 });
    expect(cleanEyes({ x: 0.5, y: 0.4, gap: 0 })?.gap).toBe(0.02);
  });
  it("gives null for anything unreadable, so the estimate from the mouth is used", () => {
    expect(cleanEyes(null)).toBeNull();
    expect(cleanEyes({ x: "a", y: 0.4, gap: 0.08 })).toBeNull();
    expect(cleanEyes({ x: 0.5, y: 0.4 })).toBeNull();
  });
});

describe("mouthParts", () => {
  it("shows nothing but a dark gap when the mouth is almost shut", () => {
    expect(mouthParts(0)).toEqual({ upperTeeth: 0, tongue: 0, lowerTeeth: 0 });
    expect(mouthParts(0.05).upperTeeth).toBe(0);
  });
  it("shows the upper teeth first, then the tongue, then the lower teeth as it opens", () => {
    const a = mouthParts(0.3), b = mouthParts(0.6), c = mouthParts(1);
    expect(a.upperTeeth).toBeGreaterThan(0.3);
    expect(a.lowerTeeth).toBe(0);
    expect(b.tongue).toBeGreaterThan(a.tongue);
    expect(b.lowerTeeth).toBeGreaterThan(0);
    expect(c).toEqual({ upperTeeth: 1, tongue: 1, lowerTeeth: 1 });
    expect(mouthParts(9)).toEqual(c);
  });
});
