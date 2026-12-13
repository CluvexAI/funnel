// Quick Studio jobs: checked input, credits charged before the task and given back on failure, the result saved once. No network: Kie is a fake fetch.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The first import loads the credits and auth modules, which is slow on a cold start.
vi.setConfig({ testTimeout: 90_000 });

const PNG = Buffer.from("89504e470d0a1a0a", "hex");
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const ENV = { KIE_API_KEY: "KIE-SECRET" };
const WS = "rs_test";

type Mode = { create?: unknown; info: unknown[] };
/** A fake Kie: createTask answers `create`, recordInfo answers from `info` in order (the last one repeats), the result address serves a PNG. */
function fakeKie(m: Mode) {
  let n = 0;
  const calls: string[] = [];
  const impl = (async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? "GET"} ${url}`);
    if (String(url).startsWith("https://cdn.example/")) return new Response(PNG, { status: 200, headers: { "content-type": "image/png" } });
    if (init?.method === "POST") return json(m.create ?? { code: 200, data: { taskId: "task_abc123" } });
    const next = m.info[Math.min(n++, m.info.length - 1)];
    if (next instanceof Error) throw next;
    return json(next);
  }) as unknown as typeof fetch;
  return { impl, calls };
}
const waiting = { code: 200, data: { state: "generating" } };
const success = { code: 200, data: { state: "success", resultJson: JSON.stringify({ resultUrls: ["https://cdn.example/out.png"] }) } };

let saved: { name: string; type: string }[] = [];
async function load() {
  vi.resetModules();
  saved = [];
  vi.doMock("@/lib/credits/meter", () => ({ startingCreditsOf: () => 25 }));
  vi.doMock("@/lib/uploads/storage", () => ({ saveUploadBytes: async (name: string, _b: Uint8Array, type: string) => { saved.push({ name, type }); return "disk"; } }));
  vi.doMock("@/lib/uploads/owners", () => ({ recordUploadOwner: () => {} }));
  const run = await import("../run");
  const jobs = await import("../jobs");
  const credits = await import("@/lib/credits/store");
  return { run, jobs, credits };
}

const saveEnv = { a: process.env.AI_VIDEO_QUICK_STORE_PATH, b: process.env.CREDITS_STORE_PATH };
beforeEach(() => {
  const dir = mkdtempSync(join(tmpdir(), "quick-studio-"));
  process.env.AI_VIDEO_QUICK_STORE_PATH = join(dir, "quick.json");
  process.env.CREDITS_STORE_PATH = join(dir, "credits.json");
});
afterEach(() => {
  for (const [k, v] of [["AI_VIDEO_QUICK_STORE_PATH", saveEnv.a], ["CREDITS_STORE_PATH", saveEnv.b]] as const) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  vi.doUnmock("@/lib/credits/meter"); vi.doUnmock("@/lib/uploads/storage"); vi.doUnmock("@/lib/uploads/owners");
});

describe("cleanInput", () => {
  it("accepts a listed model and shape, and fills the defaults", async () => {
    const { run } = await load();
    expect(run.cleanInput({ kind: "image", prompt: "  A red   door " })).toMatchObject({ ok: true, kind: "image", prompt: "A red door", model: "grok-imagine/text-to-image", aspect: "1:1" });
    expect(run.cleanInput({ kind: "video", prompt: "A pan", aspect: "9:16", seconds: 10 })).toMatchObject({ ok: true, kind: "video", aspect: "9:16", seconds: 10 });
  });
  it("refuses what the browser should not choose", async () => {
    const { run } = await load();
    expect(run.cleanInput({ kind: "audio", prompt: "hello there" })).toMatchObject({ ok: false });
    expect(run.cleanInput({ kind: "image", prompt: "hi" })).toMatchObject({ ok: false });
    expect(run.cleanInput({ kind: "image", prompt: "x".repeat(2001) })).toMatchObject({ ok: false });
    expect(run.cleanInput({ kind: "image", prompt: "a fine prompt", model: "some/unlisted-model" })).toMatchObject({ ok: false, error: "That model is not available." });
    expect(run.cleanInput({ kind: "image", prompt: "a fine prompt", model: "z-image", aspect: "7:3" })).toMatchObject({ ok: true, aspect: "1:1" });
    expect(run.cleanInput({ kind: "video", prompt: "a fine prompt", seconds: 9999 })).toMatchObject({ ok: true, seconds: 30 });
  });
});

describe("startJob", () => {
  it("charges first, starts the task and keeps the job without its task id in the public shape", async () => {
    const { run, jobs, credits } = await load();
    const k = fakeKie({ info: [waiting] });
    const out = await run.startJob(WS, { kind: "image", prompt: "A red door" }, k.impl, ENV);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(credits.balanceOf(WS, 25)).toBe(25 - run.priceFor("image"));
    expect(jobs.listJobs()).toHaveLength(1);
    const pub = jobs.publicJob(out.job);
    expect(JSON.stringify(pub)).not.toContain("task_abc123");
    expect(JSON.stringify(pub)).not.toContain("KIE-SECRET");
    expect(k.calls[0]).toMatch(/^POST .*createTask/);
  });
  it("gives the credits back when Kie does not accept the task, and keeps no job", async () => {
    const { run, jobs, credits } = await load();
    const k = fakeKie({ info: [waiting], create: { code: 402, msg: "no credits", data: null } });
    const out = await run.startJob(WS, { kind: "video", prompt: "A slow pan" }, k.impl, ENV);
    expect(out).toMatchObject({ ok: false, status: 502, code: "kie" });
    expect(credits.balanceOf(WS, 25)).toBe(25);
    expect(jobs.listJobs()).toHaveLength(0);
  });
  it("refuses with 402 when the workspace cannot pay, and never calls Kie", async () => {
    const { run, credits } = await load();
    credits.balanceOf(WS, 1);
    const k = fakeKie({ info: [waiting] });
    const out = await run.startJob(WS, { kind: "video", prompt: "A slow pan" }, k.impl, ENV);
    expect(out).toMatchObject({ ok: false, status: 402, code: "credits" });
    expect(k.calls).toHaveLength(0);
  });
  it("says it is not set up without a key, and rejects bad input before charging", async () => {
    const { run, credits } = await load();
    expect(await run.startJob(WS, { kind: "image", prompt: "A red door" }, fakeKie({ info: [] }).impl, {})).toMatchObject({ ok: false, status: 503, code: "config" });
    expect(await run.startJob(WS, { kind: "image", prompt: "" }, fakeKie({ info: [] }).impl, ENV)).toMatchObject({ ok: false, status: 400, code: "invalid" });
    expect(credits.balanceOf(WS, 25)).toBe(25);
  });
  it("allows only a few running jobs at once", async () => {
    const { run } = await load();
    const k = fakeKie({ info: [waiting] });
    for (let i = 0; i < run.MAX_RUNNING; i++) expect((await run.startJob(WS, { kind: "image", prompt: `picture ${i}` }, k.impl, ENV)).ok).toBe(true);
    expect(await run.startJob(WS, { kind: "image", prompt: "one more" }, k.impl, ENV)).toMatchObject({ ok: false, status: 429, code: "busy" });
  });
});

describe("advanceJob", () => {
  it("keeps waiting while Kie works, then saves the result once", async () => {
    const { run, jobs } = await load();
    const k = fakeKie({ info: [waiting, success] });
    const out = await run.startJob(WS, { kind: "image", prompt: "A red door" }, k.impl, ENV);
    if (!out.ok) throw new Error("start failed");
    expect((await run.advanceJob(WS, out.job.id, k.impl, ENV))?.status).toBe("running");
    const done = await run.advanceJob(WS, out.job.id, k.impl, ENV);
    expect(done?.status).toBe("done");
    expect(done?.url).toMatch(/^\/api\/uploads\/.+\.png$/);
    expect(saved).toHaveLength(1);
    await run.advanceJob(WS, out.job.id, k.impl, ENV); // asking again changes nothing
    expect(saved).toHaveLength(1);
    expect(jobs.getJob(out.job.id)?.status).toBe("done");
  });
  it("refunds a task Kie gives up on, once", async () => {
    const { run, credits } = await load();
    const k = fakeKie({ info: [{ code: 200, data: { state: "fail", failMsg: "Content policy violation" } }] });
    const out = await run.startJob(WS, { kind: "image", prompt: "A red door" }, k.impl, ENV);
    if (!out.ok) throw new Error("start failed");
    const failed = await run.advanceJob(WS, out.job.id, k.impl, ENV);
    expect(failed).toMatchObject({ status: "failed" });
    expect(failed?.error).toMatch(/Content policy violation/);
    await run.advanceJob(WS, out.job.id, k.impl, ENV);
    expect(credits.balanceOf(WS, 25)).toBe(25);
  });
  it("is not failed by a hiccup in asking, but gives up and refunds after the limit", async () => {
    const { run, credits } = await load();
    const k = fakeKie({ info: [new Error("offline")] });
    const out = await run.startJob(WS, { kind: "image", prompt: "A red door" }, k.impl, ENV);
    if (!out.ok) throw new Error("start failed");
    expect((await run.advanceJob(WS, out.job.id, k.impl, ENV))?.status).toBe("running");
    const late = await run.advanceJob(WS, out.job.id, k.impl, ENV, Date.now() + run.GIVE_UP_MS.image + 1000);
    expect(late?.status).toBe("failed");
    expect(credits.balanceOf(WS, 25)).toBe(25);
  });
  it("answers null for a job that is not there", async () => {
    const { run } = await load();
    expect(await run.advanceJob(WS, "qj_nope", fakeKie({ info: [] }).impl, ENV)).toBeNull();
  });
});

describe("jobs store", () => {
  it("never drops a running job when it trims the list", async () => {
    const { jobs } = await load();
    const mk = (i: number, status: "running" | "done") => ({ id: `j${i}`, kind: "image" as const, prompt: "p", model: "m", aspect: "1:1", status, taskId: "t", creditKey: null, credits: 0, createdAt: i, updatedAt: i });
    const list = [mk(0, "running"), ...Array.from({ length: 5 }, (_, i) => mk(i + 1, "done"))];
    const kept = jobs.prune(list, 3);
    expect(kept).toHaveLength(3);
    expect(kept.some((j) => j.id === "j0")).toBe(true);
  });
});
