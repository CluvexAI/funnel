// Quick Studio > Long video: planning limits, the scene plan, the join command, and a whole project run with a fake Kie and a fake join. No network, no ffmpeg.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The first import loads the credits and auth modules, which is slow on a cold start.
vi.setConfig({ testTimeout: 90_000 });

const PNG = Buffer.from("89504e470d0a1a0a", "hex");
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const ENV = { KIE_API_KEY: "KIE-SECRET" };
const WS = "rs_long";
const IDEA = "A day at our bakery: opening at dawn, kneading dough, loaves from the oven, customers choosing pastries.";

/** A fake Kie where every task succeeds at once, except the tasks whose number is in `failTasks`. */
function fakeKie(failTasks: number[] = []) {
  let created = 0;
  const calls: string[] = [];
  const impl = (async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? "GET"} ${String(url).split("?")[0]}`);
    if (String(url).startsWith("https://cdn.example/")) return new Response(PNG, { status: 200, headers: { "content-type": "video/mp4" } });
    if (init?.method === "POST") { created++; return json({ code: 200, data: { taskId: `task_${created}00` } }); }
    const n = Number(/task_(\d+)00/.exec(String(url))?.[1]);
    if (failTasks.includes(n)) return json({ code: 200, data: { state: "fail", failMsg: "Content policy" } });
    return json({ code: 200, data: { state: "success", resultJson: JSON.stringify({ resultUrls: [`https://cdn.example/clip${n}.mp4`] }) } });
  }) as unknown as typeof fetch;
  return { impl, calls, created: () => created };
}

async function load() {
  vi.resetModules();
  vi.doMock("@/lib/credits/meter", async () => {
    const s = await import("@/lib/credits/store");
    return { startingCreditsOf: () => 1000, creditsFor: (ws: string, tool: string) => ({ credits: s.balanceOf(ws, 1000), price: s.priceOf(tool) }) };
  });
  vi.doMock("@/lib/uploads/storage", () => ({ saveUploadBytes: async () => "disk" }));
  vi.doMock("@/lib/uploads/owners", () => ({ recordUploadOwner: () => {} }));
  vi.doMock("@/lib/content-studio/video-edit", () => ({ localFileOf: async (u: string) => `/tmp/${u.split("/").pop()}`, mustRun: async () => {}, probeVideo: async () => ({ durationSec: 10, hasAudio: true, width: 1280, height: 720 }) }));
  vi.doMock("../join", () => ({ joinClips: async (files: string[]) => ({ bytes: Buffer.from("mp4"), durationSec: files.length * 10 }) }));
  vi.doMock("@/lib/agents/keys", () => ({ agentCanCall: () => false, agentApiKey: () => "" }));
  vi.doMock("@/lib/agents/use", () => ({ openAgentCall: () => ({ stopped: true }) }));
  vi.doMock("@/lib/agents/provider", () => ({ modelFetch: () => fetch, runTags: () => ({}) }));
  return { run: await import("../long-run"), store: await import("../long-store"), plan: await import("../long-plan"), jobs: await import("../jobs"), credits: await import("@/lib/credits/store") };
}

const saved = { a: process.env.AI_VIDEO_QUICK_STORE_PATH, b: process.env.CREDITS_STORE_PATH, c: process.env.AI_VIDEO_LONG_STORE_PATH };
beforeEach(() => {
  const dir = mkdtempSync(join(tmpdir(), "long-video-"));
  process.env.AI_VIDEO_QUICK_STORE_PATH = join(dir, "quick.json");
  process.env.CREDITS_STORE_PATH = join(dir, "credits.json");
  process.env.AI_VIDEO_LONG_STORE_PATH = join(dir, "long.json");
});
afterEach(() => {
  for (const [k, v] of [["AI_VIDEO_QUICK_STORE_PATH", saved.a], ["CREDITS_STORE_PATH", saved.b], ["AI_VIDEO_LONG_STORE_PATH", saved.c]] as const) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  for (const m of ["@/lib/credits/meter", "@/lib/uploads/storage", "@/lib/uploads/owners", "@/lib/content-studio/video-edit", "../join", "@/lib/agents/keys", "@/lib/agents/use", "@/lib/agents/provider"]) vi.doUnmock(m);
});

describe("planning limits", () => {
  it("sizes a video by the scene length the model allows, and refuses lengths outside 10 seconds to 10 minutes", async () => {
    const { plan } = await load();
    expect(plan.sizeLong(60, "bytedance/v1-pro-text-to-video")).toMatchObject({ ok: true, perScene: 10, count: 6, total: 60 });
    expect(plan.sizeLong(600, "bytedance/v1-pro-text-to-video")).toMatchObject({ ok: true, count: 60 });
    expect(plan.sizeLong(5, "bytedance/v1-pro-text-to-video")).toMatchObject({ ok: false });
    expect(plan.sizeLong(601, "bytedance/v1-pro-text-to-video")).toMatchObject({ ok: false });
    expect(plan.sizeLong("abc", "bytedance/v1-pro-text-to-video")).toMatchObject({ ok: false });
    expect(plan.sceneSeconds("hailuo/02-text-to-video-pro")).toBe(6); // a model with one fixed length
  });
  it("refuses a video that would need more than the most scenes", async () => {
    const { plan } = await load();
    expect(plan.sizeLong(600, "hailuo/02-text-to-video-pro")).toMatchObject({ ok: false, error: expect.stringMatching(/scenes/) }); // 6 s clips: 100 scenes
    expect(plan.sizeLong(600, "wan/2-7-text-to-video")).toMatchObject({ ok: true, count: 60 });
  });
});

describe("the scene plan", () => {
  it("makes exactly the number of scenes asked for, without Claude", async () => {
    const { plan } = await load();
    const p = plan.builtinPlan(IDEA, 6);
    expect(p.scenes).toHaveLength(6);
    expect(p.planner).toBe("builtin");
    expect(new Set(p.scenes.map((s) => s.prompt)).size).toBe(6);
    expect(plan.builtinPlan("A single sentence idea for a video", 12).scenes).toHaveLength(12);
  });
  it("accepts a Claude answer with enough scenes, trims extras, and refuses one with too few", async () => {
    const { plan } = await load();
    const ok = plan.cleanPlan({ style: "Warm, golden light", scenes: ["a", "bb ", { prompt: "ccc" }, "dddd"] }, 3);
    expect(ok?.scenes.map((s) => s.prompt)).toEqual(["a", "bb", "ccc"]);
    expect(ok?.style).toBe("Warm, golden light");
    expect(plan.cleanPlan({ scenes: ["only one"] }, 3)).toBeNull();
    expect(plan.cleanPlan("not an object", 3)).toBeNull();
  });
});

describe("a whole project", () => {
  it("is planned without charging, and costs scenes times the clip price", async () => {
    const { run, credits } = await load();
    const out = await run.createLong(WS, { idea: IDEA, totalSeconds: 60 }, ENV);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.project).toMatchObject({ status: "draft", aspect: "16:9" });
    expect(out.project.scenes).toHaveLength(6);
    expect(out.project.estimate).toBe(6 * credits.priceOf("ai-video-clip"));
    expect(credits.balanceOf(WS, 1000)).toBe(1000);
  });
  it("refuses a short idea, a bad length, an unlisted model, and a missing key", async () => {
    const { run } = await load();
    expect(await run.createLong(WS, { idea: "short", totalSeconds: 60 }, ENV)).toMatchObject({ ok: false, status: 400 });
    expect(await run.createLong(WS, { idea: IDEA, totalSeconds: 5 }, ENV)).toMatchObject({ ok: false, status: 400 });
    expect(await run.createLong(WS, { idea: IDEA, totalSeconds: 60, model: "x/unlisted" }, ENV)).toMatchObject({ ok: false, status: 400 });
    expect(await run.createLong(WS, { idea: IDEA, totalSeconds: 60 }, {})).toMatchObject({ ok: false, status: 503, code: "config" });
  });
  it("will not start when the balance cannot cover every scene", async () => {
    const { run, credits } = await load();
    const out = await run.createLong(WS, { idea: IDEA, totalSeconds: 60 }, ENV);
    if (!out.ok) throw new Error("create failed");
    credits.balanceOf(WS, 1000);
    credits.adjust(WS, -990, "test", "t");
    expect(run.startLong(WS, out.project.id)).toMatchObject({ ok: false, status: 402, code: "credits" });
  });
  it("makes the clips a few at a time, then joins them into one finished video", async () => {
    const { run, store } = await load();
    const k = fakeKie();
    const out = await run.createLong(WS, { idea: IDEA, totalSeconds: 60 }, ENV);
    if (!out.ok) throw new Error("create failed");
    expect(run.startLong(WS, out.project.id).ok).toBe(true);
    const first = await run.advanceLong(WS, out.project.id, k.impl, ENV);
    expect(first?.scenes.filter((s) => s.status === "running")).toHaveLength(run.LONG_CONCURRENCY);
    expect(k.created()).toBe(run.LONG_CONCURRENCY);
    let p = first;
    for (let i = 0; i < 6 && p?.status === "running"; i++) p = await run.advanceLong(WS, out.project.id, k.impl, ENV);
    for (let i = 0; i < 50 && store.getLong(out.project.id)?.status !== "done"; i++) await new Promise((r) => setTimeout(r, 20));
    const end = store.getLong(out.project.id);
    expect(end?.status).toBe("done");
    expect(end?.url).toMatch(/^\/api\/uploads\/.+\.mp4$/);
    expect(end?.durationSec).toBe(60);
    expect(end?.scenes.every((s) => s.status === "done" && s.url)).toBe(true);
    expect(k.created()).toBe(6);
  });
  it("asks for a failed clip once more by itself, then stops and offers Retry", async () => {
    const { run, store, credits } = await load();
    const k = fakeKie([1, 4]); // the first scene's clip fails both times it is asked for (tasks 1 and 4)
    const out = await run.createLong(WS, { idea: IDEA, totalSeconds: 30 }, ENV);
    if (!out.ok) throw new Error("create failed");
    expect(out.project.scenes).toHaveLength(3);
    run.startLong(WS, out.project.id);
    let p = null as Awaited<ReturnType<typeof run.advanceLong>>;
    for (let i = 0; i < 8 && (!p || p.status === "running"); i++) p = await run.advanceLong(WS, out.project.id, k.impl, ENV);
    expect(p?.status).toBe("failed");
    expect(p?.error).toMatch(/could not be made/);
    expect(p?.scenes.filter((s) => s.status === "done")).toHaveLength(2);
    expect(p?.scenes.find((s) => s.status === "failed")?.tries).toBe(run.MAX_TRIES);
    // The two clips that worked were paid for; the two that failed were refunded.
    expect(credits.balanceOf(WS, 1000)).toBe(1000 - 2 * credits.priceOf("ai-video-clip"));
    expect(run.startLong(WS, out.project.id).ok).toBe(true);
    expect(store.getLong(out.project.id)?.scenes.find((s) => s.status === "pending")).toBeTruthy();
  });
  it("lets only a draft be edited, and stops asking for new clips when cancelled", async () => {
    const { run, store } = await load();
    const out = await run.createLong(WS, { idea: IDEA, totalSeconds: 30 }, ENV);
    if (!out.ok) throw new Error("create failed");
    const sid = out.project.scenes[0].id;
    const edited = run.editDraft(out.project.id, { style: "Moody", scenes: [{ id: sid, prompt: "A new first scene" }, { id: "nope", prompt: "ignored" }] });
    expect(edited.ok && edited.project.scenes[0].prompt).toBe("A new first scene");
    expect(edited.ok && edited.project.style).toBe("Moody");
    run.startLong(WS, out.project.id);
    expect(run.editDraft(out.project.id, { scenes: [{ id: sid, prompt: "too late" }] })).toMatchObject({ ok: false, status: 409 });
    expect(run.cancelLong(out.project.id).ok).toBe(true);
    const k = fakeKie();
    await run.advanceLong(WS, out.project.id, k.impl, ENV);
    expect(k.created()).toBe(0);
    expect(store.getLong(out.project.id)?.status).toBe("cancelled");
  });
});

describe("the join command", () => {
  it("makes every clip the same size, and adds silence only to a clip with no sound", async () => {
    vi.resetModules();
    vi.doMock("@/lib/content-studio/video-edit", () => ({ mustRun: async () => {}, probeVideo: async () => ({}) }));
    const { segmentArgs, SIZES } = await import("../join");
    const silent = segmentArgs("a.mp4", "seg0.mp4", "9:16", false, 10);
    expect(silent.join(" ")).toContain("anullsrc");
    expect(silent.join(" ")).toContain(`scale=${SIZES["9:16"][0]}:${SIZES["9:16"][1]}`);
    const sound = segmentArgs("a.mp4", "seg0.mp4", "16:9", true, 10);
    expect(sound.join(" ")).not.toContain("anullsrc");
    expect(sound.join(" ")).toContain("[0:a]");
  });
});
