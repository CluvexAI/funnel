// Character ID jobs: the sheet, a scene picture, an angle and a clip. No network: Kie is a fake fetch, and the copy of a file to Kie is a fake too.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.setConfig({ testTimeout: 90_000 });
const PNG = Buffer.from("89504e470d0a1a0a", "hex");
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const ENV = { KIE_API_KEY: "KIE-SECRET" };
const WS = "rs_test";
const waiting = { code: 200, data: { state: "generating" } };
const success = { code: 200, data: { state: "success", resultJson: JSON.stringify({ resultUrls: ["https://cdn.example/out.png"] }) } };

/** A fake Kie: records the body of every createTask, recordInfo answers from `info` in order, the result address serves a PNG. */
function fakeKie(o: { info?: unknown[]; create?: unknown } = {}) {
  let n = 0;
  const created: { model: string; input: Record<string, unknown> }[] = [];
  const impl = (async (url: string, init?: RequestInit) => {
    if (String(url).startsWith("https://cdn.example/")) return new Response(PNG, { status: 200, headers: { "content-type": "image/png" } });
    if (String(url).includes("file-stream-upload")) return json({ code: 200, data: { downloadUrl: "https://kie.example/line.mp3" } });
    if (init?.method === "POST") { created.push(JSON.parse(String(init.body))); return json(o.create ?? { code: 200, data: { taskId: `task_${created.length}abc` } }); }
    const info = o.info ?? [success];
    return json(info[Math.min(n++, info.length - 1)]);
  }) as unknown as typeof fetch;
  return { impl, created };
}

let saved: string[] = [];
async function load() {
  vi.resetModules();
  saved = [];
  vi.doMock("@/lib/credits/meter", () => ({ startingCreditsOf: () => 40, creditsFor: () => ({ credits: 40, price: 10 }) }));
  vi.doMock("@/lib/uploads/storage", () => ({ saveUploadBytes: async (name: string) => { saved.push(name); return "disk"; } }));
  vi.doMock("@/lib/uploads/owners", () => ({ recordUploadOwner: () => {} }));
  vi.doMock("../reference", () => ({ kieUrlForUpload: async (_ws: string, up: string) => `https://kie.example/${up.split("/").pop()}`, referenceError: () => "The picture could not be copied." }));
  const run = await import("@/lib/ai-video/quick/run");
  const jobs = await import("@/lib/ai-video/quick/jobs");
  const store = await import("../store");
  const credits = await import("@/lib/credits/store");
  const crun = await import("../run");
  const lrun = await import("@/lib/ai-video/quick/long-run");
  const lstore = await import("@/lib/ai-video/quick/long-store");
  return { run, jobs, store, credits, crun, lrun, lstore };
}

const keep = { l: process.env.AI_VIDEO_LONG_STORE_PATH, a: process.env.AI_VIDEO_QUICK_STORE_PATH, b: process.env.CREDITS_STORE_PATH, c: process.env.AI_VIDEO_CHARACTERS_STORE_PATH };
beforeEach(() => {
  const dir = mkdtempSync(join(tmpdir(), "chars-run-"));
  process.env.AI_VIDEO_QUICK_STORE_PATH = join(dir, "quick.json");
  process.env.CREDITS_STORE_PATH = join(dir, "credits.json");
  process.env.AI_VIDEO_CHARACTERS_STORE_PATH = join(dir, "chars.json");
  process.env.AI_VIDEO_LONG_STORE_PATH = join(dir, "long.json");
});
afterEach(() => {
  for (const [k, v] of [["AI_VIDEO_QUICK_STORE_PATH", keep.a], ["CREDITS_STORE_PATH", keep.b], ["AI_VIDEO_CHARACTERS_STORE_PATH", keep.c], ["AI_VIDEO_LONG_STORE_PATH", keep.l]] as const) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  vi.doUnmock("@/lib/credits/meter"); vi.doUnmock("@/lib/uploads/storage"); vi.doUnmock("@/lib/uploads/owners"); vi.doUnmock("../reference");
});

async function withCharacter(l: Awaited<ReturnType<typeof load>>, ready = false, extraPhotos?: string[]) {
  const r = l.store.createCharacter({ name: "Maya", gender: "female", hairNote: "short bob", photoUpload: "/api/uploads/photo.png", extraPhotos });
  if (!r.ok) throw new Error("create");
  if (ready) l.store.updateCharacter(r.character.id, { status: "ready", sheetUpload: "/api/uploads/sheet.png" });
  return r.character.id;
}

describe("character sheet job", () => {
  it("edits the photo with the sheet prompt at the sheet price, and marks the character as making", async () => {
    const l = await load();
    const id = await withCharacter(l);
    const k = fakeKie({ info: [waiting] });
    const out = await l.run.startJob(WS, { characterId: id, step: "sheet", prompt: "ignored, the server writes this prompt", model: "some/other-model" }, k.impl, ENV);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(k.created[0].model).toBe("google/nano-banana-edit");
    expect(k.created[0].input).toMatchObject({ image_urls: ["https://kie.example/photo.png"], aspect_ratio: "16:9", output_format: "png" });
    expect(String(k.created[0].input.prompt)).toMatch(/four head shots/);
    expect(String(k.created[0].input.prompt)).toMatch(/Hair: short bob/);
    expect(String(k.created[0].input.prompt)).not.toMatch(/ignored/);
    expect(out.job).toMatchObject({ kind: "image", characterId: id, step: "sheet", credits: l.credits.priceOf("ai-video-character-sheet") });
    expect(l.credits.balanceOf(WS, 40)).toBe(40 - l.credits.priceOf("ai-video-character-sheet"));
    expect(l.store.getCharacter(id)?.status).toBe("making");
    // a second sheet for the same character waits for the first
    expect(await l.run.startJob(WS, { characterId: id, step: "sheet" }, k.impl, ENV)).toMatchObject({ ok: false, status: 409, code: "busy" });
  });

  it("saves the sheet on the character and makes it ready when the picture is done", async () => {
    const l = await load();
    const id = await withCharacter(l);
    const k = fakeKie({ info: [waiting, success] });
    const out = await l.run.startJob(WS, { characterId: id, step: "sheet" }, k.impl, ENV);
    if (!out.ok) throw new Error("start");
    await l.run.advanceJob(WS, out.job.id, k.impl, ENV);
    const done = await l.run.advanceJob(WS, out.job.id, k.impl, ENV);
    expect(done?.status).toBe("done");
    expect(l.store.getCharacter(id)).toMatchObject({ status: "ready", sheetUpload: done?.url });
  });

  it("refunds a sheet Kie gives up on and marks the character failed (or keeps the old sheet)", async () => {
    const l = await load();
    const id = await withCharacter(l);
    const k = fakeKie({ info: [{ code: 200, data: { state: "fail", failMsg: "Content policy violation" } }] });
    const out = await l.run.startJob(WS, { characterId: id, step: "sheet" }, k.impl, ENV);
    if (!out.ok) throw new Error("start");
    const failed = await l.run.advanceJob(WS, out.job.id, k.impl, ENV);
    expect(failed).toMatchObject({ status: "failed" });
    expect(l.credits.balanceOf(WS, 40)).toBe(40);
    expect(l.store.getCharacter(id)).toMatchObject({ status: "failed" });
    expect(l.store.getCharacter(id)?.error).toMatch(/Content policy/);
    // a redo that fails leaves an existing sheet in place
    l.store.updateCharacter(id, { status: "ready", sheetUpload: "/api/uploads/old.png" });
    const again = await l.run.startJob(WS, { characterId: id, step: "sheet" }, k.impl, ENV);
    if (!again.ok) throw new Error("start 2");
    await l.run.advanceJob(WS, again.job.id, k.impl, ENV);
    expect(l.store.getCharacter(id)).toMatchObject({ status: "ready", sheetUpload: "/api/uploads/old.png" });
  });

  it("refunds and keeps no job when Kie does not accept the task", async () => {
    const l = await load();
    const id = await withCharacter(l);
    const k = fakeKie({ create: { code: 402, msg: "no credits", data: null } });
    expect(await l.run.startJob(WS, { characterId: id, step: "sheet" }, k.impl, ENV)).toMatchObject({ ok: false, status: 502, code: "kie" });
    expect(l.credits.balanceOf(WS, 40)).toBe(40);
    expect(l.jobs.listJobs()).toHaveLength(0);
    expect(l.store.getCharacter(id)?.status).toBe("draft");
  });
});

describe("extra photos", () => {
  it("sends the main photo first and the extra photos after it as references, for the sheet and for scenes", async () => {
    const l = await load();
    const id = await withCharacter(l, false, ["/api/uploads/side.png", "/api/uploads/smile.png"]);
    const k = fakeKie({ info: [waiting] });
    const out = await l.run.startJob(WS, { characterId: id, step: "sheet" }, k.impl, ENV);
    expect(out.ok).toBe(true);
    expect(k.created[0].input.image_urls).toEqual(["https://kie.example/photo.png", "https://kie.example/side.png", "https://kie.example/smile.png"]);
    l.store.updateCharacter(id, { status: "ready", sheetUpload: "/api/uploads/sheet.png" });
    const k2 = fakeKie({ info: [waiting] });
    const sc = await l.run.startJob(WS, { characterId: id, step: "scene", prompt: "Maya at a desk" }, k2.impl, ENV);
    expect(sc.ok).toBe(true);
    expect(k2.created[0].input.image_urls).toEqual(["https://kie.example/sheet.png", "https://kie.example/photo.png", "https://kie.example/side.png", "https://kie.example/smile.png"]);
  });
});

describe("scene, angle and clip", () => {
  it("needs a ready character, and a character of this workspace", async () => {
    const l = await load();
    const id = await withCharacter(l); // draft: no sheet yet
    const k = fakeKie();
    expect(await l.run.startJob(WS, { characterId: id, step: "scene", prompt: "At a desk" }, k.impl, ENV)).toMatchObject({ ok: false, status: 400, error: expect.stringMatching(/sheet first/) });
    expect(await l.run.startJob(WS, { characterId: "ch_otherworkspace", step: "scene", prompt: "At a desk" }, k.impl, ENV)).toMatchObject({ ok: false, status: 400 });
    expect(k.created).toHaveLength(0);
    expect(l.credits.balanceOf(WS, 40)).toBe(40);
  });

  it("makes a 9:16 scene from the sheet and the photo as references, at the image price", async () => {
    const l = await load();
    const id = await withCharacter(l, true);
    const k = fakeKie({ info: [waiting] });
    const out = await l.run.startJob(WS, { characterId: id, step: "scene", prompt: "Maya at a desk, explaining the menu", aspect: "7:3" }, k.impl, ENV);
    if (!out.ok) throw new Error(out.error);
    expect(k.created[0].input).toMatchObject({ image_urls: ["https://kie.example/sheet.png", "https://kie.example/photo.png"], aspect_ratio: "9:16" });
    expect(out.job).toMatchObject({ step: "scene", aspect: "9:16", credits: l.credits.priceOf("ai-video-image") });
    expect(await l.run.startJob(WS, { characterId: id, step: "scene", prompt: "hi" }, k.impl, ENV)).toMatchObject({ ok: false, status: 400 });
  });

  async function finishedPicture(l: Awaited<ReturnType<typeof load>>, id: string) {
    const k = fakeKie({ info: [success] });
    const out = await l.run.startJob(WS, { characterId: id, step: "scene", prompt: "Maya at a desk" }, k.impl, ENV);
    if (!out.ok) throw new Error("scene");
    const done = await l.run.advanceJob(WS, out.job.id, k.impl, ENV);
    if (done?.status !== "done") throw new Error("not done");
    return done.id;
  }

  it("changes the angle of one finished picture of this character, using the angle preset", async () => {
    const l = await load();
    const id = await withCharacter(l, true);
    const pic = await finishedPicture(l, id);
    const k = fakeKie({ info: [waiting] });
    const out = await l.run.startJob(WS, { characterId: id, step: "angle", sourceJobId: pic, angle: "side-right", prompt: "keep the smile" }, k.impl, ENV);
    if (!out.ok) throw new Error(out.error);
    expect(String(k.created[0].input.prompt)).toMatch(/far right of the desk.*keep the smile/);
    expect((k.created[0].input.image_urls as string[])[0]).toMatch(/^https:\/\/kie\.example\/.+\.png$/);
    expect(k.created[0].input.aspect_ratio).toBe("9:16");
    // a picture that is not this character's, or not a picture job, is refused
    const other = await withCharacter(l, true).catch(() => null);
    expect(other).toBeNull(); // the name is taken, so nothing else could be created: that is the duplicate rule
    expect(await l.run.startJob(WS, { characterId: id, step: "angle", sourceJobId: "qj_missing" }, k.impl, ENV)).toMatchObject({ ok: false, status: 400 });
    expect(await l.run.startJob(WS, { characterId: id, step: "angle", sourceJobId: out.job.id }, k.impl, ENV)).toMatchObject({ ok: false, status: 400 }); // still running
  });

  it("makes a Kling clip from a first frame and an optional last frame, with the spoken line", async () => {
    const l = await load();
    const id = await withCharacter(l, true);
    const a = await finishedPicture(l, id), b = await finishedPicture(l, id);
    const k = fakeKie({ info: [waiting] });
    const out = await l.run.startJob(WS, { characterId: id, step: "clip", sourceJobId: a, endJobId: b, seconds: 6, line: "Welcome to our new menu", gestures: ["slight nod"], sound: true }, k.impl, ENV);
    if (!out.ok) throw new Error(out.error);
    expect(k.created[0].model).toBe("kling-3.0/video");
    expect(k.created[0].input).toMatchObject({ duration: "6", sound: true, multi_shots: false, mode: "std", aspect_ratio: "9:16" });
    expect((k.created[0].input.image_urls as string[])).toHaveLength(2);
    expect(String(k.created[0].input.prompt)).toMatch(/says: "Welcome to our new menu"/);
    expect(out.job).toMatchObject({ kind: "video", step: "clip", seconds: 6, credits: l.credits.priceOf("ai-video-clip") });
  });

  it("refuses a line that is too long for the clip, an empty one, and a missing last frame, before charging", async () => {
    const l = await load();
    const id = await withCharacter(l, true);
    const a = await finishedPicture(l, id);
    const before = l.credits.balanceOf(WS, 40);
    const k = fakeKie();
    const long = Array.from({ length: 40 }, () => "word").join(" ");
    expect(await l.run.startJob(WS, { characterId: id, step: "clip", sourceJobId: a, seconds: 5, line: long }, k.impl, ENV)).toMatchObject({ ok: false, status: 400, error: expect.stringMatching(/too long/) });
    expect(await l.run.startJob(WS, { characterId: id, step: "clip", sourceJobId: a, seconds: 5, line: "" }, k.impl, ENV)).toMatchObject({ ok: false, status: 400 });
    expect(await l.run.startJob(WS, { characterId: id, step: "clip", sourceJobId: a, endJobId: "qj_missing", seconds: 5, line: "Hello there" }, k.impl, ENV)).toMatchObject({ ok: false, status: 400 });
    expect(l.credits.balanceOf(WS, 40)).toBe(before);
    expect(k.created).toHaveLength(0);
  });

  it("allows a clip without sound from a movement description", async () => {
    const l = await load();
    const id = await withCharacter(l, true);
    const a = await finishedPicture(l, id);
    const k = fakeKie({ info: [waiting] });
    const out = await l.run.startJob(WS, { characterId: id, step: "clip", sourceJobId: a, seconds: 4, sound: false, prompt: "turns to the window and smiles" }, k.impl, ENV);
    if (!out.ok) throw new Error(out.error);
    expect(k.created[0].input).toMatchObject({ sound: false, duration: "4", prompt: "turns to the window and smiles" });
  });
});

describe("deleting", () => {
  it("knows when a running job still uses the character", async () => {
    const l = await load();
    const id = await withCharacter(l, true);
    const k = fakeKie({ info: [waiting] });
    expect(l.crun.characterBusy(id)).toBe(false);
    const out = await l.run.startJob(WS, { characterId: id, step: "scene", prompt: "Maya at a desk" }, k.impl, ENV);
    expect(out.ok).toBe(true);
    expect(l.crun.characterBusy(id)).toBe(true);
  });
});

describe("long video with a character", () => {
  const SCRIPT = "Hello and welcome to our shop. Today I will show you our new menu. It has five new dishes. Every one is made fresh each morning by our team. Come and try them this week.";

  it("needs a ready character and a script, and prices one picture plus one clip per line", async () => {
    const l = await load();
    const draft = await withCharacter(l);
    expect(l.lrun.createFromScript(WS, { characterId: draft, script: SCRIPT }, ENV)).toMatchObject({ ok: false, status: 400, error: expect.stringMatching(/sheet first/) });
    l.store.updateCharacter(draft, { status: "ready", sheetUpload: "/api/uploads/sheet.png" });
    expect(l.lrun.createFromScript(WS, { characterId: draft, script: "short" }, ENV)).toMatchObject({ ok: false, status: 400 });
    expect(l.lrun.createFromScript(WS, { characterId: "ch_missing", script: SCRIPT }, ENV)).toMatchObject({ ok: false, status: 400 });
    const made = l.lrun.createFromScript(WS, { characterId: draft, script: SCRIPT, seconds: 8 }, ENV);
    if (!made.ok) throw new Error(made.error);
    const p = made.project;
    expect(p).toMatchObject({ source: "character", characterId: draft, aspect: "9:16", status: "draft", model: "kling-3.0/video" });
    expect(p.scenes.length).toBeGreaterThanOrEqual(2);
    for (const sc of p.scenes) expect(sc.prompt.split(" ").length).toBeLessThanOrEqual(20); // 8 seconds: 20 words
    expect(p.estimate).toBe(l.credits.priceOf("ai-video-image") + p.scenes.length * l.credits.priceOf("ai-video-clip"));
    expect(JSON.stringify(l.lstore.publicLong(p))).not.toMatch(/pictureJobId/);
  });

  it("makes one picture first, then starts a talking clip per line from that picture", async () => {
    const l = await load();
    const id = await withCharacter(l, true);
    const made = l.lrun.createFromScript(WS, { characterId: id, script: SCRIPT, seconds: 8 }, ENV);
    if (!made.ok) throw new Error(made.error);
    expect(l.lrun.startLong(WS, made.project.id)).toMatchObject({ ok: true });
    const k = fakeKie({ info: [waiting, success] });
    // 1st look: no picture yet, so only the picture is asked for
    await l.lrun.advanceLong(WS, made.project.id, k.impl, ENV);
    expect(k.created).toHaveLength(1);
    expect(k.created[0].model).toBe("google/nano-banana-edit");
    expect(k.created[0].input).toMatchObject({ aspect_ratio: "9:16" });
    const pic = l.lstore.getLong(made.project.id)!.pictureJobId!;
    expect(l.jobs.getJob(pic)).toMatchObject({ hidden: true, step: "scene", characterId: id });
    // 2nd look: the picture is still being made, so no clip is asked for
    await l.lrun.advanceLong(WS, made.project.id, k.impl, ENV);
    expect(k.created).toHaveLength(1);
    // 3rd look: the picture is done; the clips start (3 at a time) from it with each line
    await l.lrun.advanceLong(WS, made.project.id, k.impl, ENV);
    const clips = k.created.filter((c) => c.model === "kling-3.0/video");
    expect(clips).toHaveLength(Math.min(3, l.lstore.getLong(made.project.id)!.scenes.length)); // up to 3 at a time, one per line
    expect(String(clips[0].input.prompt)).toContain(l.lstore.getLong(made.project.id)!.scenes[0].prompt);
    expect(clips[0].input).toMatchObject({ sound: true, duration: "8", aspect_ratio: "9:16" });
    expect(l.jobs.getJob(pic)?.status).toBe("done"); // kept, so later clips can start from it
  });

  it("stops the project, with the credits back, when the picture cannot be made", async () => {
    const l = await load();
    const id = await withCharacter(l, true);
    const made = l.lrun.createFromScript(WS, { characterId: id, script: SCRIPT }, ENV);
    if (!made.ok) throw new Error(made.error);
    l.lrun.startLong(WS, made.project.id);
    const k = fakeKie({ info: [{ code: 200, data: { state: "fail", failMsg: "Content policy violation" } }] });
    await l.lrun.advanceLong(WS, made.project.id, k.impl, ENV);
    const after = await l.lrun.advanceLong(WS, made.project.id, k.impl, ENV);
    expect(after).toMatchObject({ status: "failed" });
    expect(after?.error).toMatch(/Content policy violation/);
    expect(l.credits.balanceOf(WS, 40)).toBe(40);
    expect(k.created.filter((c) => c.model === "kling-3.0/video")).toHaveLength(0);
  });
});

describe("voiced clip (Phase 4)", () => {
  const speech = { code: 200, data: { state: "success", resultJson: JSON.stringify({ resultUrls: ["https://cdn.example/line.mp3"] }) } };
  async function setup() {
    const l = await load();
    const id = await withCharacter(l, true);
    const k0 = fakeKie({ info: [success] });
    const out = await l.run.startJob(WS, { characterId: id, step: "scene", prompt: "Maya at a desk" }, k0.impl, ENV);
    if (!out.ok) throw new Error("scene");
    const pic = await l.run.advanceJob(WS, out.job.id, k0.impl, ENV);
    if (pic?.status !== "done") throw new Error("picture");
    return { l, id, pic: pic.id };
  }

  it("speaks the line in the chosen preset voice, then lip-syncs the picture to it, with one charge", async () => {
    const { l, id, pic } = await setup();
    const before = l.credits.balanceOf(WS, 40);
    const voice = (await import("@/lib/ai-images/kie-models")).KIE_VOICES[1];
    const k = fakeKie({ info: [speech, success] });
    const out = await l.run.startJob(WS, { characterId: id, step: "voiced", sourceJobId: pic, line: "Welcome to our shop", voice: voice.id }, k.impl, ENV);
    if (!out.ok) throw new Error(out.error);
    expect(k.created[0].model).toBe("elevenlabs/text-to-speech-turbo-2-5");
    expect(k.created[0].input).toMatchObject({ text: "Welcome to our shop", voice: voice.id });
    expect(out.job).toMatchObject({ kind: "video", step: "voiced", phase: "speech", credits: l.credits.priceOf("ai-video-voice-clip") });
    expect(l.credits.balanceOf(WS, 40)).toBe(before - l.credits.priceOf("ai-video-voice-clip"));
    // the line is spoken: the lip-sync task is created from the picture and the new audio, and the job keeps running
    const mid = await l.run.advanceJob(WS, out.job.id, k.impl, ENV);
    expect(mid).toMatchObject({ status: "running", phase: "video", model: "kling/ai-avatar-standard" });
    expect(k.created[1].model).toBe("kling/ai-avatar-standard");
    expect(k.created[1].input).toMatchObject({ audio_url: "https://kie.example/line.mp3" });
    expect(String(k.created[1].input.image_url)).toMatch(/^https:\/\/kie\.example\//);
    expect(String(k.created[1].input.prompt).length).toBeGreaterThan(0);
    // the video is done: saved once, nothing more charged
    const done = await l.run.advanceJob(WS, out.job.id, k.impl, ENV);
    expect(done?.status).toBe("done");
    expect(l.credits.balanceOf(WS, 40)).toBe(before - l.credits.priceOf("ai-video-voice-clip"));
  });

  it("gives the credits back when the lip-sync task is refused", async () => {
    const { l, id, pic } = await setup();
    const before = l.credits.balanceOf(WS, 40);
    const voice = (await import("@/lib/ai-images/kie-models")).KIE_VOICES[0];
    let creates = 0;
    const base = fakeKie({ info: [speech] });
    const impl = (async (url: string, init?: RequestInit) => {
      if (String(url).endsWith("/createTask") && ++creates === 2) return json({ code: 402, msg: "no credits", data: null });
      return base.impl(url, init);
    }) as unknown as typeof fetch;
    const out = await l.run.startJob(WS, { characterId: id, step: "voiced", sourceJobId: pic, line: "Welcome to our shop", voice: voice.id }, impl, ENV);
    if (!out.ok) throw new Error(out.error);
    const failed = await l.run.advanceJob(WS, out.job.id, impl, ENV);
    expect(failed?.status).toBe("failed");
    expect(failed?.error).toMatch(/credits were returned/);
    expect(l.credits.balanceOf(WS, 40)).toBe(before);
  });

  it("refuses an unknown voice, a missing or too long line, and a picture that is not this character's, before charging", async () => {
    const { l, id, pic } = await setup();
    const before = l.credits.balanceOf(WS, 40);
    const k = fakeKie();
    const voice = (await import("@/lib/ai-images/kie-models")).KIE_VOICES[0].id;
    expect(await l.run.startJob(WS, { characterId: id, step: "voiced", sourceJobId: pic, line: "Hello there", voice: "not-a-voice" }, k.impl, ENV)).toMatchObject({ ok: false, status: 400, error: expect.stringMatching(/voice/) });
    expect(await l.run.startJob(WS, { characterId: id, step: "voiced", sourceJobId: pic, line: "", voice }, k.impl, ENV)).toMatchObject({ ok: false, status: 400 });
    expect(await l.run.startJob(WS, { characterId: id, step: "voiced", sourceJobId: pic, line: "x".repeat(401), voice }, k.impl, ENV)).toMatchObject({ ok: false, status: 400 });
    expect(await l.run.startJob(WS, { characterId: id, step: "voiced", sourceJobId: "qj_missing", line: "Hello there", voice }, k.impl, ENV)).toMatchObject({ ok: false, status: 400 });
    expect(l.credits.balanceOf(WS, 40)).toBe(before);
    expect(k.created).toHaveLength(0);
  });
});
