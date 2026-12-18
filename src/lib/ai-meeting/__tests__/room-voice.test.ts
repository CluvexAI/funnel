import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { langOfText, sentencePieces } from "../speech-text";

describe("how a line is read by a browser voice", () => {
  it("uses an English voice for a line in the Latin alphabet, even for a Hindi persona", () => {
    expect(langOfText("I will now show you Webzy Marketing, live.", "hi-IN")).toBe("en-IN");
    expect(langOfText("That is the end of the demo.", "hi-IN")).toBe("en-IN");
  });
  it("keeps the persona's language for its own text, for mixed text and for no letters", () => {
    expect(langOfText("नमस्ते, मैं जॉन हूँ।", "hi-IN")).toBe("hi-IN");
    expect(langOfText("अब हम SEO और AEO देखते हैं।", "hi-IN")).toBe("hi-IN");
    expect(langOfText("1234 ...", "hi-IN")).toBe("hi-IN");
    expect(langOfText("Hello there", "en-US")).toBe("en-US");
  });
  it("cuts a long line into short pieces at sentence ends, in English and Hindi", () => {
    const en = "First point is the niche. Second point is the offer! Is that clear? Yes.";
    expect(sentencePieces(en)).toEqual(["First point is the niche. Second point is the offer! Is that clear? Yes."]);
    const long = Array.from({ length: 12 }, (_, i) => `Sentence number ${i + 1} is here.`).join(" ");
    const pieces = sentencePieces(long);
    expect(pieces.length).toBeGreaterThan(1);
    expect(pieces.every((p) => p.length <= 180)).toBe(true);
    expect(pieces.join(" ")).toBe(long);
    expect(sentencePieces("पहला बिंदु। दूसरा बिंदु? तीसरा बिंदु!").join(" ")).toBe("पहला बिंदु। दूसरा बिंदु? तीसरा बिंदु!");
  });
  it("cuts a sentence with no end mark at spaces, and gives nothing for empty text", () => {
    const run = "word ".repeat(120).trim();
    const pieces = sentencePieces(run);
    expect(pieces.length).toBeGreaterThan(1);
    expect(pieces.every((p) => p.length <= 260)).toBe(true);
    expect(sentencePieces("   ")).toEqual([]);
  });
});

describe("the room knows when a browser is still speaking", () => {
  const load = async () => { vi.resetModules(); process.env.AI_MEETING_STORE_PATH = join(mkdtempSync(join(tmpdir(), "aimeet-voice-")), "s.json"); return import("../room"); };
  it("is busy from the report until it says it is done, and stops waiting for a browser that went quiet", async () => {
    const room = await load();
    room.openRoom("m1", "Mira", 1000);
    expect(room.speechBusy("m1", 1000)).toBe(false);
    room.setSpeech("m1", true, 2000);
    expect(room.speechBusy("m1", 3000)).toBe(true);
    expect(room.speechBusy("m1", 2000 + 19_000)).toBe(true);
    expect(room.speechBusy("m1", 2000 + 21_000)).toBe(false); // no repeat report: it vanished
    room.setSpeech("m1", true, 30_000);
    room.setSpeech("m1", false, 31_000);
    expect(room.speechBusy("m1", 31_500)).toBe(false);
  });
  it("is never busy for a room that is closed or unknown", async () => {
    const room = await load();
    expect(room.speechBusy("nope")).toBe(false);
    room.openRoom("m2", "Mira", 1000);
    room.setSpeech("m2", true, 2000);
    room.close("m2");
    expect(room.speechBusy("m2", 2500)).toBe(false);
  });
});

describe("the public address Meet and Zoom load the shared screen from", () => {
  const load = async () => { vi.resetModules(); return import("../meeting-bot"); };
  it("is checked first: an address that does not answer, or answers with an error, gives a plain reason", async () => {
    const bot = await load();
    const down = (async () => { throw new Error("getaddrinfo ENOTFOUND"); }) as never;
    const gone = (async () => new Response("", { status: 530 })) as never;
    const fine = (async () => new Response("<html></html>", { status: 200 })) as never;
    expect(await bot.addressProblem("https://old-tunnel.trycloudflare.com/ai-stage/x/y", down)).toMatch(/old-tunnel\.trycloudflare\.com cannot be reached/);
    expect(await bot.addressProblem("https://old-tunnel.trycloudflare.com/ai-stage/x/y", gone)).toMatch(/error \(530\)/);
    expect(await bot.addressProblem("https://good.example.com/ai-stage/x/y", fine)).toBeNull();
    expect(await bot.addressProblem("not a url", fine)).toMatch(/not a valid/);
  });
  it("uses the tunnel that is running now, and ignores one whose script has stopped", async () => {
    const { writeFileSync } = await import("node:fs");
    const dir = mkdtempSync(join(tmpdir(), "aimeet-tunnel-"));
    process.env.TUNNEL_FILE_PATH = join(dir, "tunnel.json");
    try {
      const bot = await load();
      const stale = { MEETING_WEBHOOK_BASE_URL: "https://env.example.com" };
      writeFileSync(process.env.TUNNEL_FILE_PATH, JSON.stringify({ url: "https://live-one.trycloudflare.com", pid: process.pid }));
      expect(bot.webhookBase(process.env)).toBe("https://live-one.trycloudflare.com");
      expect(bot.webhookBase(stale)).toBe("https://env.example.com"); // an explicit environment object is never overridden
      writeFileSync(process.env.TUNNEL_FILE_PATH, JSON.stringify({ url: "https://dead-one.trycloudflare.com", pid: 2_147_483_000 }));
      expect(bot.liveTunnel()).toBe("");
      writeFileSync(process.env.TUNNEL_FILE_PATH, "not json");
      expect(bot.liveTunnel()).toBe("");
      writeFileSync(process.env.TUNNEL_FILE_PATH, JSON.stringify({ url: "http://insecure.example.com", pid: process.pid }));
      expect(bot.liveTunnel()).toBe("");
    } finally { delete process.env.TUNNEL_FILE_PATH; }
  });
});
