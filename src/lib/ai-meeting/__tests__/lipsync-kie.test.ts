// AI Meeting lip-sync through Kie AI: which engine is chosen, and the whole job (speak, upload both files, lip-sync task, result address). No network.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { lipsyncConfigured, lipsyncEngine, lipsyncJob, startLipsync } from "../lipsync";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const saved: Record<string, string | undefined> = {};
const KEYS = ["KIE_API_KEY", "MUAPI_API_KEY", "ELEVENLABS_API_KEY"];
beforeEach(() => { for (const k of KEYS) { saved[k] = process.env[k]; delete process.env[k]; } });
afterEach(() => { for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } });

describe("lipsyncEngine", () => {
  it("is Kie AI when its key is set, even if MuAPI is set too; MuAPI when only that is set; none otherwise", () => {
    expect(lipsyncEngine()).toBeNull();
    expect(lipsyncConfigured()).toBe(false);
    process.env.MUAPI_API_KEY = "m";
    expect(lipsyncEngine()).toBe("muapi");
    process.env.KIE_API_KEY = "k";
    expect(lipsyncEngine()).toBe("kie");
    expect(lipsyncConfigured()).toBe(true);
  });
  it("says which keys are missing when neither is set", () => {
    const r = startLipsync({ id: "p1", name: "John" }, "voice_abc123", "Hello", { bytes: Buffer.from("v"), mime: "video/mp4", at: 1 });
    expect(r).toMatchObject({ ok: false, status: 503 });
    expect((r as { error: string }).error).toMatch(/KIE_API_KEY/);
  });
});

describe("a lip-synced reply through Kie AI", () => {
  it("speaks the line, uploads the face video and the audio, runs the lip-sync model and returns the clip", async () => {
    process.env.KIE_API_KEY = "KIE-KEY";
    process.env.ELEVENLABS_API_KEY = "XI-KEY";
    const calls: { url: string; auth: string | null; xi: string | null; body?: Record<string, unknown> }[] = [];
    let uploads = 0;
    const f = (async (url: URL | string, init?: RequestInit) => {
      const u = String(url);
      const h = new Headers(init?.headers);
      calls.push({ url: u, auth: h.get("authorization"), xi: h.get("xi-api-key"), body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined });
      if (u.includes("elevenlabs.io")) return new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "content-type": "audio/mpeg" } });
      if (u.includes("file-stream-upload")) return json({ success: true, code: 200, data: { downloadUrl: `https://tempfile.example/f${++uploads}` } });
      if (u.endsWith("/createTask")) return json({ code: 200, data: { taskId: "task_lip123" } });
      if (u.includes("/recordInfo")) return json({ code: 200, data: { state: "success", resultJson: JSON.stringify({ resultUrls: ["https://cdn.example/clip.mp4"] }) } });
      throw new Error(`unexpected ${u}`);
    }) as typeof fetch;
    const started = startLipsync({ id: "persona_1", name: "John" }, "voice_abc123", "Hello everyone", { bytes: Buffer.from("video"), mime: "video/mp4", at: 7 }, f);
    expect(started.ok).toBe(true);
    const jobId = (started as { jobId: string }).jobId;
    let job = lipsyncJob(jobId, "persona_1");
    for (let i = 0; i < 100 && job?.status === "working"; i++) { await new Promise((r) => setTimeout(r, 100)); job = lipsyncJob(jobId, "persona_1"); }
    expect(job).toMatchObject({ status: "done", url: "https://cdn.example/clip.mp4" });
    const create = calls.find((c) => c.url.endsWith("/createTask"))!;
    expect(create.auth).toBe("Bearer KIE-KEY");
    expect(create.body).toEqual({ model: "volcengine/video-to-video-lip-sync", input: { mode: "lite", video_url: "https://tempfile.example/f1", audio_url: "https://tempfile.example/f2", align_audio: true } });
    expect(calls.some((c) => c.url.includes("muapi"))).toBe(false);
    expect(lipsyncJob(jobId, "someone_else")).toBeNull();
  }, 20_000);
});
