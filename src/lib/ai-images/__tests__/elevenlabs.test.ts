// ElevenLabs image and video generation: start, poll, download, and a clear reason for every way it can fail. No network, no real key.
import { describe, expect, it } from "vitest";
import { ELEVEN_IMAGE_MODEL, ELEVEN_VIDEO_MODEL, elevenImage, elevenVideo, lastElevenError } from "../elevenlabs";

const PNG = Buffer.from("89504e470d0a1a0a", "hex");
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
type Call = { url: string; method: string; key: string | null; body?: Record<string, unknown> };

/** A fake ElevenLabs: POST starts, the GET answers from `states` in order, the signed URL serves `file`. */
function fake(states: unknown[], opts: { startStatus?: number; startBody?: unknown; file?: Response } = {}) {
  const calls: Call[] = [];
  let n = 0;
  const impl = (async (url: URL | string, init?: RequestInit) => {
    const u = String(url);
    calls.push({ url: u, method: init?.method ?? "GET", key: new Headers(init?.headers).get("xi-api-key"), body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (u.startsWith("https://cdn.example/")) return opts.file ?? new Response(PNG, { status: 200, headers: { "content-type": "image/png" } });
    if (init?.method === "POST") return json(opts.startBody ?? { id: "gen_abc123", status: "pending" }, opts.startStatus ?? 200);
    return json(states[Math.min(n++, states.length - 1)]);
  }) as typeof fetch;
  return { impl, calls };
}
const done = { id: "gen_abc123", status: "completed", content_url: "https://cdn.example/out.png", content_mime_type: "image/png" };

describe("elevenImage", () => {
  it("starts a generation with the key in a header, waits for it, downloads the picture", async () => {
    const f = fake([{ id: "gen_abc123", status: "pending" }, { id: "gen_abc123", status: "generating" }, done]);
    const out = await elevenImage({ prompt: "Noodles on a table", key: "XI-KEY", aspect: "16:9" }, {}, f.impl, 1);
    expect(out).toMatchObject({ mime: "image/png", model: ELEVEN_IMAGE_MODEL });
    expect(out!.bytes.equals(PNG)).toBe(true);
    expect(f.calls[0]).toMatchObject({ method: "POST", url: "https://api.elevenlabs.io/v1/flows/image", key: "XI-KEY" });
    expect(f.calls[0].body).toEqual({ model_id: ELEVEN_IMAGE_MODEL, prompt: "Noodles on a table", aspect_ratio: "16:9", resolution: "1K" });
    expect(f.calls.every((c) => !c.url.includes("XI-KEY"))).toBe(true);
    expect(f.calls.filter((c) => c.url.endsWith("/gen_abc123")).length).toBe(3);
  });
  it("uses the model the admin names", async () => {
    const f = fake([done]);
    await elevenImage({ prompt: "p", key: "k" }, { ELEVENLABS_IMAGE_MODEL: "gpt-image-1.5" }, f.impl, 1);
    expect(f.calls[0].body?.model_id).toBe("gpt-image-1.5");
  });
  it("says to upgrade when the plan is too small (402) and does not poll", async () => {
    const f = fake([], { startStatus: 402, startBody: { detail: { code: "paid_plan_required", message: "This endpoint requires a Pro plan or above." } } });
    expect(await elevenImage({ prompt: "p", key: "k" }, {}, f.impl, 1)).toBeNull();
    expect(lastElevenError()).toMatch(/Pro plan or above/);
    expect(f.calls).toHaveLength(1);
  });
  it("reports a refused key, a failed generation and a moderated prompt", async () => {
    expect(await elevenImage({ prompt: "p", key: "k" }, {}, fake([], { startStatus: 401, startBody: { detail: "bad" } }).impl, 1)).toBeNull();
    expect(lastElevenError()).toMatch(/refused the key \(401\)/);
    expect(await elevenImage({ prompt: "p", key: "k" }, {}, fake([{ id: "gen_abc123", status: "failed", failure_reason: "moderated", error_message: "no" }]).impl, 1)).toBeNull();
    expect(lastElevenError()).toMatch(/moderation/);
    expect(await elevenImage({ prompt: "p", key: "k" }, {}, fake([{ id: "gen_abc123", status: "failed", failure_reason: "model_error", error_message: "boom" }]).impl, 1)).toBeNull();
    expect(lastElevenError()).toMatch(/could not make it/);
  });
  it("gives up when it never finishes, refuses a non-https download address, an empty or missing key", async () => {
    expect(await elevenImage({ prompt: "p", key: "k", timeoutMs: 30 }, {}, fake([{ id: "gen_abc123", status: "generating" }]).impl, 5)).toBeNull();
    expect(lastElevenError()).toMatch(/did not finish in time/);
    expect(await elevenImage({ prompt: "p", key: "k" }, {}, fake([{ ...done, content_url: "http://cdn.example/out.png" }]).impl, 1)).toBeNull();
    expect(lastElevenError()).toMatch(/no download address/);
    expect(await elevenImage({ prompt: "p", key: "k" }, {}, fake([done], { file: new Response("", { status: 200 }) }).impl, 1)).toBeNull();
    expect(lastElevenError()).toMatch(/empty file/);
    expect(await elevenImage({ prompt: "p", key: " " })).toBeNull();
    expect(lastElevenError()).toMatch(/No ElevenLabs key/);
  });
  it("reports an unreachable ElevenLabs", async () => {
    expect(await elevenImage({ prompt: "p", key: "k" }, {}, (async () => { throw new Error("offline"); }) as typeof fetch, 1)).toBeNull();
    expect(lastElevenError()).toMatch(/Could not reach ElevenLabs/);
  });
});

describe("elevenVideo", () => {
  it("asks for a silent 6-second 720p clip with Veo and returns the mp4", async () => {
    const f = fake([{ id: "gen_abc123", status: "completed", content_url: "https://cdn.example/out.mp4", content_mime_type: "video/mp4" }], { file: new Response(Buffer.from("mp4data"), { status: 200, headers: { "content-type": "video/mp4" } }) });
    const out = await elevenVideo({ prompt: "Slow pan across a kitchen" , key: "k" }, {}, f.impl, 1);
    expect(out).toMatchObject({ mime: "video/mp4", model: ELEVEN_VIDEO_MODEL });
    expect(f.calls[0].url).toBe("https://api.elevenlabs.io/v1/flows/video");
    expect(f.calls[0].body).toEqual({ model_id: ELEVEN_VIDEO_MODEL, prompt: "Slow pan across a kitchen", aspect_ratio: "16:9", duration_secs: 6, resolution: "720p", generate_audio: false });
  });
  it("refuses a file bigger than the limit", async () => {
    const big = new Response(new Uint8Array(81 * 1024 * 1024), { status: 200 });
    const f = fake([{ id: "gen_abc123", status: "completed", content_url: "https://cdn.example/out.mp4", content_mime_type: "video/mp4" }], { file: big });
    expect(await elevenVideo({ prompt: "p", key: "k" }, {}, f.impl, 1)).toBeNull();
    expect(lastElevenError()).toMatch(/too large/);
  });
});
