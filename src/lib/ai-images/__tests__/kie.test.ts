// Kie AI image and video generation: create a task, poll it, download the result, and a clear reason for every way it can fail. No network, no real key.
import { describe, expect, it } from "vitest";
import { KIE_IMAGE_MODEL, KIE_VIDEO_MODEL, kieCheck, kieConfigured, kieCreate, kieDownload, kieImage, kieTask, kieUpload, kieVideo, lastKieError } from "../kie";

const PNG = Buffer.from("89504e470d0a1a0a", "hex");
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
type Call = { url: string; method: string; auth: string | null; body?: Record<string, unknown> };

/** A fake Kie: POST createTask answers `start`, GET recordInfo answers from `states` in order, the result URL serves `file`. */
function fake(states: unknown[], opts: { start?: unknown; startStatus?: number; file?: Response } = {}) {
  const calls: Call[] = [];
  let n = 0;
  const impl = (async (url: URL | string, init?: RequestInit) => {
    const u = String(url);
    calls.push({ url: u, method: init?.method ?? "GET", auth: new Headers(init?.headers).get("authorization"), body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (u.startsWith("https://cdn.example/")) return opts.file ?? new Response(PNG, { status: 200, headers: { "content-type": "image/png" } });
    if (init?.method === "POST") return json(opts.start ?? { code: 200, msg: "success", data: { taskId: "task_abc123" } }, opts.startStatus ?? 200);
    return json(states[Math.min(n++, states.length - 1)]);
  }) as typeof fetch;
  return { impl, calls };
}
const ok = (data: Record<string, unknown>) => ({ code: 200, msg: "success", data });
const success = ok({ taskId: "task_abc123", state: "success", resultJson: JSON.stringify({ resultUrls: ["https://cdn.example/out.png"] }) });

describe("kieConfigured", () => {
  it("is true only when a key is set", () => {
    expect(kieConfigured({ KIE_API_KEY: "k" })).toBe(true);
    expect(kieConfigured({ KIE_API_KEY: "  " })).toBe(false);
    expect(kieConfigured({})).toBe(false);
  });
});

describe("kieImage", () => {
  it("creates a task with the key as a bearer token, waits for it, downloads the picture", async () => {
    const f = fake([ok({ state: "waiting" }), ok({ state: "generating" }), success]);
    const out = await kieImage({ prompt: "Noodles on a table", key: "KIE-KEY", aspect: "16:9" }, {}, f.impl, 1);
    expect(out).toMatchObject({ mime: "image/png", model: KIE_IMAGE_MODEL });
    expect(out!.bytes.equals(PNG)).toBe(true);
    expect(f.calls[0]).toMatchObject({ method: "POST", url: "https://api.kie.ai/api/v1/jobs/createTask", auth: "Bearer KIE-KEY" });
    expect(f.calls[0].body).toEqual({ model: KIE_IMAGE_MODEL, input: { prompt: "Noodles on a table", aspect_ratio: "16:9" } });
    expect(f.calls.every((c) => !c.url.includes("KIE-KEY"))).toBe(true);
    expect(f.calls.filter((c) => c.url.includes("recordInfo?taskId=task_abc123")).length).toBe(3);
  });
  it("uses the model the admin names", async () => {
    const f = fake([success]);
    await kieImage({ prompt: "p", key: "k" }, { KIE_IMAGE_MODEL: "google/imagen4" }, f.impl, 1);
    expect(f.calls[0].body?.model).toBe("google/imagen4");
  });
  it("reads an error that Kie sends with HTTP 200 and does not poll", async () => {
    const f = fake([success], { start: { code: 402, msg: "Insufficient credits", data: null } });
    expect(await kieImage({ prompt: "p", key: "k" }, {}, f.impl, 1)).toBeNull();
    expect(lastKieError()).toMatch(/credits are used up/);
    expect(f.calls.length).toBe(1);
  });
  it.each([[401, /refused the key/], [422, /did not accept/], [429, /too many requests/], [455, /maintenance/]])("explains code %i", async (code, re) => {
    const f = fake([success], { start: { code, msg: "x", data: null } });
    expect(await kieImage({ prompt: "p", key: "k" }, {}, f.impl, 1)).toBeNull();
    expect(lastKieError()).toMatch(re);
  });
  it("gives up with the reason Kie names when the task fails", async () => {
    const f = fake([ok({ state: "generating" }), ok({ state: "fail", failMsg: "Content policy violation" })]);
    expect(await kieImage({ prompt: "p", key: "k" }, {}, f.impl, 1)).toBeNull();
    expect(lastKieError()).toMatch(/Content policy violation/);
  });
  it("stops waiting at the deadline", async () => {
    const f = fake([ok({ state: "generating" })]);
    expect(await kieImage({ prompt: "p", key: "k", timeoutMs: 20 }, {}, f.impl, 5)).toBeNull();
    expect(lastKieError()).toMatch(/did not finish in time/);
  });
  it("refuses a result address that is not https", async () => {
    const f = fake([ok({ state: "success", resultJson: JSON.stringify({ resultUrls: ["http://cdn.example/out.png"] }) })]);
    expect(await kieImage({ prompt: "p", key: "k" }, {}, f.impl, 1)).toBeNull();
    expect(lastKieError()).toMatch(/no download address/);
  });
  it("copes with a result that is not valid JSON, an empty file and a failed download", async () => {
    expect(await kieImage({ prompt: "p", key: "k" }, {}, fake([ok({ state: "success", resultJson: "not json" })]).impl, 1)).toBeNull();
    expect(lastKieError()).toMatch(/no download address/);
    expect(await kieImage({ prompt: "p", key: "k" }, {}, fake([success], { file: new Response(new Uint8Array(0), { status: 200 }) }).impl, 1)).toBeNull();
    expect(lastKieError()).toMatch(/empty file/);
    expect(await kieImage({ prompt: "p", key: "k" }, {}, fake([success], { file: new Response("", { status: 404 }) }).impl, 1)).toBeNull();
    expect(lastKieError()).toMatch(/could not be downloaded \(404\)/);
  });
  it("needs a key and a task id", async () => {
    expect(await kieImage({ prompt: "p", key: "  " }, {}, fake([success]).impl, 1)).toBeNull();
    expect(lastKieError()).toMatch(/No Kie AI key/);
    expect(await kieImage({ prompt: "p", key: "k" }, {}, fake([success], { start: ok({}) }).impl, 1)).toBeNull();
    expect(lastKieError()).toMatch(/task id/);
  });
  it("reports a network failure without throwing", async () => {
    const boom = (async () => { throw new Error("offline"); }) as unknown as typeof fetch;
    expect(await kieImage({ prompt: "p", key: "k" }, {}, boom, 1)).toBeNull();
    expect(lastKieError()).toBe("Could not reach Kie AI.");
  });
  it("clears the last error on a good run", async () => {
    await kieImage({ prompt: "p", key: "" }, {}, fake([success]).impl, 1);
    expect(lastKieError()).not.toBe("");
    await kieImage({ prompt: "p", key: "k" }, {}, fake([success]).impl, 1);
    expect(lastKieError()).toBe("");
  });
});

describe("kieVideo", () => {
  it("asks for a 720p clip of the length given and downloads the file", async () => {
    const mp4 = new Response(Buffer.from("000000186674797069736f6d", "hex"), { status: 200, headers: { "content-type": "video/mp4" } });
    const f = fake([ok({ state: "success", resultJson: JSON.stringify({ resultUrls: ["https://cdn.example/clip.mp4"] }) })], { file: mp4 });
    const out = await kieVideo({ prompt: "A slow pan across a bakery", key: "k", aspect: "9:16", seconds: 10 }, {}, f.impl, 1);
    expect(out).toMatchObject({ mime: "video/mp4", model: KIE_VIDEO_MODEL });
    expect(f.calls[0].body).toEqual({ model: KIE_VIDEO_MODEL, input: { prompt: "A slow pan across a bakery", aspect_ratio: "9:16", resolution: "720p", duration: "10" } });
  });
  it("defaults to 16:9 and 5 seconds, and honours a model override", async () => {
    const f = fake([success]);
    await kieVideo({ prompt: "p", key: "k" }, { KIE_VIDEO_MODEL: "kling/v2-5-turbo-text-to-video-pro" }, f.impl, 1);
    expect(f.calls[0].body).toMatchObject({ model: "kling/v2-5-turbo-text-to-video-pro", input: { aspect_ratio: "16:9", duration: "5" } });
  });
});

describe("kieTask", () => {
  it("returns the first result address and sends the task as given", async () => {
    const f = fake([ok({ state: "generating" }), ok({ state: "success", resultJson: JSON.stringify({ resultUrls: ["https://cdn.example/lip.mp4"] }) })]);
    const url = await kieTask("KIE-KEY", "volcengine/video-to-video-lip-sync", { mode: "lite", video_url: "https://v", audio_url: "https://a" }, { pollMs: 1, totalMs: 5000 }, f.impl);
    expect(url).toBe("https://cdn.example/lip.mp4");
    expect(f.calls[0].body).toEqual({ model: "volcengine/video-to-video-lip-sync", input: { mode: "lite", video_url: "https://v", audio_url: "https://a" } });
  });
  it("returns null and says why when the task fails", async () => {
    const f = fake([ok({ state: "fail", failMsg: "No face found" })]);
    expect(await kieTask("k", "m", {}, { pollMs: 1, totalMs: 5000 }, f.impl)).toBeNull();
    expect(lastKieError()).toMatch(/No face found/);
  });
});

describe("kieUpload", () => {
  const UP = "https://kieai.redpandaai.co/api/file-stream-upload";
  it("posts the file with the key as a bearer token and returns the download address", async () => {
    const seen: { url: string; auth: string | null; form?: FormData }[] = [];
    const impl = (async (url: URL | string, init?: RequestInit) => { seen.push({ url: String(url), auth: new Headers(init?.headers).get("authorization"), form: init?.body as FormData }); return json({ success: true, code: 200, data: { downloadUrl: "https://tempfile.example/a.mp3" } }); }) as typeof fetch;
    const url = await kieUpload(Buffer.from("abc"), "audio/mpeg", "line.mp3", "KIE-KEY", impl);
    expect(url).toBe("https://tempfile.example/a.mp3");
    expect(seen[0]).toMatchObject({ url: UP, auth: "Bearer KIE-KEY" });
    expect(seen[0].form?.get("uploadPath")).toBe("cluvex");
    expect(seen[0].form?.get("fileName")).toBe("line.mp3");
  });
  it("explains a refusal sent with HTTP 200 and rejects an address that is not https", async () => {
    const refuse = (async () => json({ code: 401, msg: "bad key" })) as typeof fetch;
    expect(await kieUpload(Buffer.from("a"), "audio/mpeg", "x.mp3", "k", refuse)).toBeNull();
    expect(lastKieError()).toMatch(/refused the key/);
    const plain = (async () => json({ code: 200, data: { downloadUrl: "http://x/a.mp3" } })) as typeof fetch;
    expect(await kieUpload(Buffer.from("a"), "audio/mpeg", "x.mp3", "k", plain)).toBeNull();
    expect(lastKieError()).toMatch(/did not accept the upload/);
  });
});

import { KIE_IMAGE_MODELS, KIE_VIDEO_MODELS, kieImageInput, kieVideoInput } from "../kie-models";
describe("Kie model catalogue", () => {
  it("sends each listed model the input its page documents", () => {
    expect(kieImageInput("flux-2/pro-text-to-image", "p", "16:9")).toEqual({ prompt: "p", aspect_ratio: "16:9", resolution: "1K" });
    expect(kieImageInput("z-image", "p", "3:2")).toEqual({ prompt: "p", aspect_ratio: "4:3" });
    expect(kieImageInput("google/imagen4", "p", "2:3")).toEqual({ prompt: "p", aspect_ratio: "3:4" });
    expect(kieImageInput("qwen/text-to-image", "p", "16:9")).toEqual({ prompt: "p", image_size: "landscape_16_9" });
    expect(kieImageInput("some/new-model", "p", "1:1")).toEqual({ prompt: "p", aspect_ratio: "1:1" });
    expect(kieVideoInput("grok-imagine/text-to-video", "p", "16:9", 5)).toMatchObject({ mode: "normal", duration: 6, resolution: "720p" });
    expect(KIE_IMAGE_MODELS.length).toBeGreaterThanOrEqual(5);
    expect(KIE_VIDEO_MODELS.length).toBeGreaterThanOrEqual(2);
  });
  it("uses the model passed in, and falls back to the default model once when it fails", async () => {
    const calls: string[] = [];
    const impl = (async (url: string, init?: RequestInit) => {
      if (String(url).endsWith("/createTask")) {
        const m = JSON.parse(String(init?.body)).model as string; calls.push(m);
        return new Response(JSON.stringify(m === "z-image" ? { code: 500, msg: "model busy", data: null } : { code: 200, data: { taskId: "task_abc123" } }), { status: 200 });
      }
      if (String(url).includes("recordInfo")) return new Response(JSON.stringify({ code: 200, data: { state: "success", resultJson: JSON.stringify({ resultUrls: ["https://cdn.example/a.png"] }) } }), { status: 200 });
      return new Response(Buffer.from("89504e47", "hex"), { status: 200, headers: { "content-type": "image/png" } });
    }) as unknown as typeof fetch;
    const out = await kieImage({ prompt: "p", key: "k", model: "z-image" }, {}, impl, 1);
    expect(calls).toEqual(["z-image", "grok-imagine/text-to-image"]);
    expect(out?.model).toBe("grok-imagine/text-to-image");
  });
});

describe("full Kie catalogue", () => {
  it("lists the models from the Market with unique ids, and every one builds a prompt input", () => {
    const ids = [...KIE_IMAGE_MODELS, ...KIE_VIDEO_MODELS].map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(KIE_IMAGE_MODELS.length).toBeGreaterThanOrEqual(30);
    expect(KIE_VIDEO_MODELS.length).toBeGreaterThanOrEqual(25);
    for (const m of KIE_IMAGE_MODELS) for (const a of ["1:1", "16:9", "9:16", "3:2", "2:3"] as const) expect(kieImageInput(m.id, "p", a).prompt).toBe("p");
    for (const m of KIE_VIDEO_MODELS) for (const a of ["16:9", "9:16", "1:1"] as const) expect(kieVideoInput(m.id, "p", a, 5).prompt).toBe("p");
  });
  it("only sends values a model page allows", () => {
    expect(kieImageInput("gpt-image/1.5-text-to-image", "p", "16:9")).toMatchObject({ aspect_ratio: "3:2", quality: "medium" });
    expect(kieImageInput("4o-image-api", "p", "9:16")).toEqual({ prompt: "p", size: "2:3" });
    expect(kieImageInput("seedream/4.5-text-to-image", "p", "16:9")).toEqual({ prompt: "p", aspect_ratio: "16:9", quality: "basic" });
    expect(kieImageInput("ideogram/v3-text-to-image", "p", "9:16")).toMatchObject({ image_size: "portrait_16_9" });
    expect(kieVideoInput("kling-2.6/text-to-video", "p", "1:1", 5)).toEqual({ prompt: "p", aspect_ratio: "1:1", sound: false, duration: "5" });
    expect(kieVideoInput("kling/v2-5-turbo-text-to-video-pro", "p", "16:9", 10)).toMatchObject({ duration: "10" });
    expect(kieVideoInput("wan/2-7-text-to-video", "p", "9:16", 5)).toMatchObject({ ratio: "9:16", duration: 5 });
    expect(kieVideoInput("pixverse-v6/text-to-video", "p", "16:9", 5)).toMatchObject({ aspect_ratio: "16:9", quality: "720p", duration: 5 });
    expect(kieVideoInput("veo-3-1", "p", "1:1", 5)).toMatchObject({ aspect_ratio: "16:9", model: "veo3_lite", duration: 4 });
    expect(kieVideoInput("hailuo/02-text-to-video-pro", "p", "16:9", 5)).toEqual({ prompt: "p" });
  });
});

describe("kieCreate and kieCheck (one step at a time, for background jobs)", () => {
  it("creates a task without waiting and returns its id", async () => {
    const f = fake([success]);
    expect(await kieCreate("KIE-KEY", "z-image", { prompt: "p" }, f.impl)).toBe("task_abc123");
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]).toMatchObject({ method: "POST", auth: "Bearer KIE-KEY" });
  });
  it("explains a refusal and needs a key", async () => {
    expect(await kieCreate("k", "m", {}, fake([success], { start: { code: 402, msg: "x", data: null } }).impl)).toBeNull();
    expect(lastKieError()).toMatch(/credits are used up/);
    expect(await kieCreate(" ", "m", {}, fake([success]).impl)).toBeNull();
    expect(lastKieError()).toMatch(/No Kie AI key/);
  });
  it("reports pending, done, failed, and a problem with asking (which is not a failure of the task)", async () => {
    expect(await kieCheck("k", "task_abc123", fake([ok({ state: "queuing" })]).impl)).toEqual({ state: "pending" });
    expect(await kieCheck("k", "task_abc123", fake([success]).impl)).toEqual({ state: "done", url: "https://cdn.example/out.png" });
    expect(await kieCheck("k", "task_abc123", fake([ok({ state: "fail", failMsg: "Bad prompt" })]).impl)).toMatchObject({ state: "failed", error: expect.stringMatching(/Bad prompt/) });
    expect(await kieCheck("k", "task_abc123", fake([{ code: 429, msg: "slow down", data: null }]).impl)).toMatchObject({ state: "error", error: expect.stringMatching(/too many requests/) });
    const boom = (async () => { throw new Error("offline"); }) as unknown as typeof fetch;
    expect(await kieCheck("k", "task_abc123", boom)).toMatchObject({ state: "error", error: "Could not reach Kie AI." });
    expect(await kieCheck("k", "../evil", fake([success]).impl)).toMatchObject({ state: "failed" });
  });
  it("downloads a result and says why when it cannot", async () => {
    const f = fake([success]);
    expect((await kieDownload("https://cdn.example/out.png", "image", f.impl))?.bytes.equals(PNG)).toBe(true);
    expect(await kieDownload("https://cdn.example/out.png", "image", fake([success], { file: new Response("", { status: 404 }) }).impl)).toBeNull();
    expect(lastKieError()).toMatch(/could not be downloaded \(404\)/);
  });
});
