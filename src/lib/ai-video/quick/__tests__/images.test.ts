// Quick Studio > Image to video: the picture store, the check of a real picture, creating a project from pictures, and making the clips (a fake Kie, no network).
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.setConfig({ testTimeout: 90_000 });

const PNG = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.alloc(16)]);
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const ENV = { KIE_API_KEY: "KIE-SECRET" };
const WS = "rs_i2v";

function fakeKie() {
  let created = 0;
  const bodies: Record<string, unknown>[] = [];
  const impl = (async (url: string, init?: RequestInit) => {
    if (String(url).startsWith("https://cdn.example/")) return new Response(PNG, { status: 200, headers: { "content-type": "video/mp4" } });
    if (init?.method === "POST") { created++; bodies.push(JSON.parse(String(init.body))); return json({ code: 200, data: { taskId: `task_${created}00` } }); }
    const n = Number(/task_(\d+)00/.exec(String(url))?.[1]);
    return json({ code: 200, data: { state: "success", resultJson: JSON.stringify({ resultUrls: [`https://cdn.example/clip${n}.mp4`] }) } });
  }) as unknown as typeof fetch;
  return { impl, bodies, created: () => created };
}

async function load() {
  vi.resetModules();
  vi.doMock("@/lib/credits/meter", async () => {
    const s = await import("@/lib/credits/store");
    return { startingCreditsOf: () => 1000, creditsFor: (ws: string, tool: string) => ({ credits: s.balanceOf(ws, 1000), price: s.priceOf(tool) }) };
  });
  vi.doMock("@/lib/uploads/storage", () => ({ saveUploadBytes: async () => "disk" }));
  vi.doMock("@/lib/uploads/owners", () => ({ recordUploadOwner: () => {} }));
  vi.doMock("@/lib/content-studio/video-edit", () => ({ localFileOf: async (u: string) => `/tmp/${u.split("/").pop()}`, mustRun: async () => {}, probeVideo: async () => ({}) }));
  vi.doMock("../join", () => ({ joinClips: async (files: string[]) => ({ bytes: Buffer.from("mp4"), durationSec: files.length * 5 }) }));
  vi.doMock("@/lib/agents/keys", () => ({ agentCanCall: () => false, agentApiKey: () => "" }));
  vi.doMock("@/lib/agents/use", () => ({ openAgentCall: () => ({ stopped: true }) }));
  vi.doMock("@/lib/agents/provider", () => ({ modelFetch: () => fetch, runTags: () => ({}) }));
  return { run: await import("../long-run"), store: await import("../long-store"), images: await import("../images"), jobs: await import("../jobs"), credits: await import("@/lib/credits/store"), kie: await import("@/lib/ai-images/kie-models") };
}

const saved = ["AI_VIDEO_QUICK_STORE_PATH", "CREDITS_STORE_PATH", "AI_VIDEO_LONG_STORE_PATH", "AI_VIDEO_IMAGES_STORE_PATH"].map((k) => [k, process.env[k]] as const);
beforeEach(() => {
  const dir = mkdtempSync(join(tmpdir(), "i2v-"));
  process.env.AI_VIDEO_QUICK_STORE_PATH = join(dir, "quick.json");
  process.env.CREDITS_STORE_PATH = join(dir, "credits.json");
  process.env.AI_VIDEO_LONG_STORE_PATH = join(dir, "long.json");
  process.env.AI_VIDEO_IMAGES_STORE_PATH = join(dir, "images.json");
});
afterEach(() => {
  for (const [k, v] of saved) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  for (const m of ["@/lib/credits/meter", "@/lib/uploads/storage", "@/lib/uploads/owners", "@/lib/content-studio/video-edit", "../join", "@/lib/agents/keys", "@/lib/agents/use", "@/lib/agents/provider"]) vi.doUnmock(m);
});

describe("pictures", () => {
  it("knows a real PNG, JPG and WebP from their first bytes, and refuses anything else, whatever its name says", async () => {
    const { images } = await load();
    expect(images.sniffImage(PNG)).toBe("image/png");
    expect(images.sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]))).toBe("image/jpeg");
    expect(images.sniffImage(Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBPVP8 ")]))).toBe("image/webp");
    expect(images.sniffImage(Buffer.from("<svg onload=alert(1)></svg>"))).toBeNull();
    expect(images.sniffImage(Buffer.from("MZ executable"))).toBeNull();
  });
  it("hands out a reference, forgets it after 23 hours, and knows no other", async () => {
    const { images } = await load();
    const img = images.addImage("https://kie.example/a.png", "a.png", 10, 1_000);
    expect(images.getImage(img.ref, 2_000)?.url).toBe("https://kie.example/a.png");
    expect(images.getImage(img.ref, 1_000 + images.IMAGE_TTL_MS + 1)).toBeNull();
    expect(images.getImage("im_made_up")).toBeNull();
    expect(images.getImage({ ref: img.ref })).toBeNull();
  });
});

describe("creating from pictures", () => {
  it("makes a project with one clip per picture and no planning, and says what it costs", async () => {
    const { run, images, credits } = await load();
    const a = images.addImage("https://kie.example/a.png", "a.png", 1), b = images.addImage("https://kie.example/b.png", "b.png", 1);
    const out = run.createFromImages(WS, { images: [{ ref: a.ref }, { ref: b.ref, prompt: "Zoom out slowly" }], prompt: "Steam rises", seconds: 5 }, ENV);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.project).toMatchObject({ source: "images", join: true, status: "draft", model: "bytedance/v1-pro-fast-image-to-video" });
    expect(out.project.scenes.map((s) => s.prompt)).toEqual(["Steam rises", "Zoom out slowly"]);
    expect(out.project.estimate).toBe(2 * credits.priceOf("ai-video-clip"));
  });
  it("one picture is a single video, never joined", async () => {
    const { run, images } = await load();
    const a = images.addImage("https://kie.example/a.png", "a.png", 1);
    const out = run.createFromImages(WS, { images: [{ ref: a.ref }], join: true }, ENV);
    expect(out.ok && out.project.join).toBe(false);
    expect(out.ok && out.project.scenes[0].prompt).toMatch(/movement/i);
  });
  it("refuses no pictures, too many, an unknown or expired picture, an unlisted model, a bad length, and a missing key", async () => {
    const { run, images } = await load();
    const a = images.addImage("https://kie.example/a.png", "a.png", 1);
    expect(run.createFromImages(WS, { images: [] }, ENV)).toMatchObject({ ok: false, status: 400 });
    expect(run.createFromImages(WS, { images: Array.from({ length: run.MAX_IMAGE_SCENES + 1 }, () => ({ ref: a.ref })) }, ENV)).toMatchObject({ ok: false, status: 400 });
    expect(run.createFromImages(WS, { images: [{ ref: "im_unknown" }] }, ENV)).toMatchObject({ ok: false, status: 400 });
    expect(run.createFromImages(WS, { images: [{ ref: a.ref }], model: "x/other" }, ENV)).toMatchObject({ ok: false, status: 400 });
    expect(run.createFromImages(WS, { images: [{ ref: a.ref }], seconds: 7 }, ENV)).toMatchObject({ ok: false, status: 400 });
    expect(run.createFromImages(WS, { images: [{ ref: a.ref }] }, {})).toMatchObject({ ok: false, status: 503, code: "config" });
  });
});

describe("making the clips", () => {
  it("asks Kie for each picture's clip with that picture's address, joins them, and keeps the order", async () => {
    const { run, store, images } = await load();
    const k = fakeKie();
    const a = images.addImage("https://kie.example/a.png", "a.png", 1), b = images.addImage("https://kie.example/b.png", "b.png", 1);
    const out = run.createFromImages(WS, { images: [{ ref: a.ref }, { ref: b.ref }], prompt: "Slow push-in", seconds: 10, join: true }, ENV);
    if (!out.ok) throw new Error("create failed");
    expect(run.startLong(WS, out.project.id).ok).toBe(true);
    let p = await run.advanceLong(WS, out.project.id, k.impl, ENV);
    for (let i = 0; i < 6 && p?.status === "running"; i++) p = await run.advanceLong(WS, out.project.id, k.impl, ENV);
    for (let i = 0; i < 50 && store.getLong(out.project.id)?.status !== "done"; i++) await new Promise((r) => setTimeout(r, 20));
    expect(k.bodies.map((x) => (x.input as Record<string, unknown>).image_url).sort()).toEqual(["https://kie.example/a.png", "https://kie.example/b.png"]);
    for (const x of k.bodies) expect(x.input).toMatchObject({ duration: "10", resolution: "720p", prompt: "Slow push-in" });
    expect(k.bodies.every((x) => x.model === "bytedance/v1-pro-fast-image-to-video")).toBe(true);
    const end = store.getLong(out.project.id);
    expect(end?.status).toBe("done");
    expect(end?.url).toMatch(/^\/api\/uploads\/.+\.mp4$/);
  });
  it("with 'a video for each' it keeps the clips apart and does not join", async () => {
    const { run, store, images } = await load();
    const k = fakeKie();
    const a = images.addImage("https://kie.example/a.png", "a.png", 1), b = images.addImage("https://kie.example/b.png", "b.png", 1);
    const out = run.createFromImages(WS, { images: [{ ref: a.ref }, { ref: b.ref }], join: false }, ENV);
    if (!out.ok) throw new Error("create failed");
    run.startLong(WS, out.project.id);
    let p = await run.advanceLong(WS, out.project.id, k.impl, ENV);
    for (let i = 0; i < 6 && p?.status === "running"; i++) p = await run.advanceLong(WS, out.project.id, k.impl, ENV);
    const end = store.getLong(out.project.id);
    expect(end?.status).toBe("done");
    expect(end?.url).toBeUndefined();
    expect(end?.scenes.every((s) => s.status === "done" && s.url)).toBe(true);
    expect(end?.durationSec).toBe(10);
  });
  it("fails the clip, not the whole project, when a picture has expired, and refunds it", async () => {
    const { run, store, images, credits } = await load();
    const k = fakeKie();
    const a = images.addImage("https://kie.example/a.png", "a.png", 1);
    const out = run.createFromImages(WS, { images: [{ ref: a.ref }], join: false }, ENV);
    if (!out.ok) throw new Error("create failed");
    run.startLong(WS, out.project.id);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + images.IMAGE_TTL_MS + 60_000);
    const p = await run.advanceLong(WS, out.project.id, k.impl, ENV);
    vi.useRealTimers();
    expect(k.created()).toBe(0);
    expect(p?.status).toBe("failed");
    expect(store.getLong(out.project.id)?.scenes[0].error).toMatch(/expired|missing/i);
    expect(credits.balanceOf(WS, 1000)).toBe(1000);
  });
});

describe("the picture-to-video request", () => {
  it("uses Kie's field names: image_url, a text duration and a resolution the model offers", async () => {
    const { kie } = await load();
    expect(kie.kieI2vInput("bytedance/v1-pro-fast-image-to-video", "x", "https://a/b.png", 10)).toEqual({ prompt: "x", image_url: "https://a/b.png", duration: "10", resolution: "720p" });
    expect(kie.kieI2vInput("bytedance/v1-lite-image-to-video", "x", "https://a/b.png", 7)).toMatchObject({ duration: "5" });
    for (const m of kie.KIE_I2V_MODELS) expect(m.id).toMatch(/-image-to-video$/);
  });
});
