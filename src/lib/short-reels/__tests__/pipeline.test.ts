// Short Video Reels: the whole pipeline with a stand-in for the model, the speech-to-text service and the renderer: import a transcript, find moments, cut and verify with loops, regenerate, approve, schedule.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "sr-pipe-"));
const env = (k: string, f: string) => { process.env[k] = path.join(dir, f); };
env("SHORT_REELS_STORE_PATH", "sr.json"); env("SOCIAL_MEDIA_STORE_PATH", "sm.json"); env("AGENT_CONFIG_STORE_PATH", "agent.json"); env("AGENT_RUNS_STORE_PATH", "runs.json");
vi.spyOn(process, "cwd").mockReturnValue(dir);
vi.setConfig({ testTimeout: 60_000 });
mkdirSync(path.join(dir, "uploads"), { recursive: true });
writeFileSync(path.join(dir, "uploads", "src.mp4"), "video");

const store = await import("../store");
const pipe = await import("../pipeline");
const sched = await import("../schedule");
const sm = await import("@/lib/social/store");
const { estimateCredits } = await import("../shared");
const { makeTalk } = await import("./fixture");

import type { RenderProvider } from "../render";
import type { PipelineDeps } from "../pipeline";
import type { Segment } from "../shared";

const pad = (n: number) => String(n).padStart(2, "0");
const stamp = (t: number) => `${pad(Math.floor(t / 3600))}:${pad(Math.floor((t % 3600) / 60))}:${pad(Math.floor(t % 60))},${String(Math.round((t % 1) * 1000)).padStart(3, "0")}`;
const srt = (segs: Segment[]) => segs.map((s, i) => `${i + 1}\n${stamp(s.start)} --> ${stamp(s.end)}\n${s.text}\n`).join("\n");

/** A renderer that makes no video: it records the specs and names the files. */
function fakeRender() {
  const specs: import("../spec").ReelEditSpec[] = [], thumbs: string[] = [];
  const r: RenderProvider = {
    name: "fake",
    async render(spec, saveAs) { specs.push(spec); return { file: saveAs, width: 1080, height: 1920, durationSec: spec.length, bytes: 1000 }; },
    async thumbnail({ saveAs, wide }) { thumbs.push(wide ? `wide:${saveAs}` : saveAs); return { file: saveAs }; },
    async bestFrame(_s, from, to, skip = []) { return Math.round((from + (to - from) * (skip.length ? 0.7 : 0.4)) * 100) / 100; },
  };
  return { r, specs, thumbs };
}

/** A model stand-in: `moments(req)`, `copy` and `verify(n)` answer the three jobs; provider "builtin" means no model. */
function fakeModel(opts: { builtin?: boolean; moments?: (prompt: string) => unknown; copy?: unknown; verify?: (n: number) => unknown } = {}) {
  let verifies = 0;
  const llm: PipelineDeps["agent"]["llm"] = async (req, fallback) => {
    if (opts.builtin) return { ok: true, data: fallback() as never, provider: "builtin", raw: "" };
    if (req.system.includes("reel editor")) return { ok: true, data: (opts.moments?.(req.prompt) ?? { moments: [] }) as never, provider: "anthropic", raw: "" };
    if (req.system.includes("write the words")) return { ok: true, data: (opts.copy ?? {}) as never, provider: "anthropic", raw: "" };
    return { ok: true, data: (opts.verify?.(++verifies) ?? { goal_match: 95, issues: [], fix_instructions: [] }) as never, provider: "anthropic", raw: "" };
  };
  return llm;
}

const project = (talk: { duration: number }, over: object = {}) => store.createProject({
  name: "Talk", format: "9:16", captionStyle: "classic", instructions: "", goal: "Get agency owners to raise their pricing and retainer", audience: "Agency owners worried about revenue and margin", lengthSec: 30, count: 4, platforms: ["ig", "yt"], goalMatchMin: 50, maxLoops: 3,
  mediaId: "srm_1", sourceFile: "src.mp4", sourceName: "talk.mp4", durationSec: talk.duration, width: 1920, height: 1080, hasAudio: true, costEstimate: 40, ...over,
});
const deps = (llm: PipelineDeps["agent"]["llm"], render: RenderProvider, stt: PipelineDeps["stt"] = null): PipelineDeps => ({ agent: { llm }, render, stt });
const talk16 = makeTalk(900, { sentenceWords: 16, topicAt: (t) => (t >= 300 && t < 500 ? 1 : 0) });

describe("starting without a transcript", () => {
  it("stops at once and says what to do, when there is no speech-to-text service and no transcript", async () => {
    const p = project(talk16);
    const f = fakeRender();
    await expect(pipe.runPipeline(p.id, deps(fakeModel({ builtin: true }), f.r))).rejects.toThrow(/speech-to-text service/);
    const after = store.getProject(p.id)!;
    expect(after.status).toBe("failed");
    expect(after.stages.transcribe).toBe("failed");
    expect(after.error).toMatch(/SRT or VTT/);
    expect(f.specs).toHaveLength(0);
  });

  it("stops before cutting when the transcript is not a talking video (the quality gate)", async () => {
    const p = project(talk16);
    const sparse = Array.from({ length: 6 }, (_, i) => ({ w: "um", start: i * 100, end: i * 100 + 0.5 }));
    const stt = { name: "stt", transcribe: async () => ({ language: "en", duration: 900, words: sparse, segments: [] }) };
    const f = fakeRender();
    await expect(pipe.runPipeline(p.id, deps(fakeModel({ builtin: true }), f.r, stt))).rejects.toThrow(/words a minute/);
    expect(store.getTranscript(p.id)?.quality.ok).toBe(false);
    expect(f.specs).toHaveLength(0);
    expect(store.getProject(p.id)!.stages.transcribe).toBe("failed");
  });
});

describe("a run with the built-in rules (no model)", () => {
  it("imports a transcript, picks moments, cuts and verifies each reel, makes covers, and waits in review", async () => {
    const p = project(talk16);
    const imp = pipe.importTranscript(p.id, srt(talk16.segments));
    expect(imp).toMatchObject({ ok: true });
    expect(store.getProject(p.id)!.transcriptEngine).toBe("import");
    const f = fakeRender();
    const res = await pipe.runPipeline(p.id, deps(fakeModel({ builtin: true }), f.r));
    expect(res.reels).toBe(4);
    expect(res.used).toBeGreaterThan(0);
    const after = store.getProject(p.id)!;
    expect(after).toMatchObject({ status: "review", progress: 100, analysisEngine: "rules", stages: { ingest: "done", transcribe: "done", analyze: "done", edit: "done", verify: "done", thumbnail: "done" } });
    const reels = store.listReels(p.id);
    expect(reels).toHaveLength(4);
    for (const r of reels) {
      expect(r.status).toBe("review");
      expect(r.file).toMatch(/^reel-/);
      expect(r.thumb).toMatch(/^thumb-/);
      expect(r.thumbWide).toMatch(/^thumbw-/); // YouTube is a chosen platform
      expect(r.copy.topText.split(" ").length).toBeLessThanOrEqual(8);
      expect(store.listLoops(r.id).length).toBeGreaterThan(0);
    }
    const sorted = [...reels].sort((a, b) => a.start - b.start);
    for (let i = 1; i < sorted.length; i++) expect(sorted[i].start).toBeGreaterThanOrEqual(sorted[i - 1].end);
    expect(store.listCandidates(p.id).filter((c) => c.selected)).toHaveLength(4);
    expect(f.specs.every((s) => s.canvas.w === 1080 && s.canvas.h === 1920)).toBe(true);
  });

  it("verifies against the checks and fixes a reel that ends mid-thought by ending it on the sentence", async () => {
    // 16-word sentences (8 s): a 30-second window ends at 29.9 s, mid-sentence; the sentence ends at 31.9 s, which keeps the length within 2 s.
    const p = project(talk16, { count: 2 });
    pipe.importTranscript(p.id, srt(talk16.segments));
    const f = fakeRender();
    await pipe.runPipeline(p.id, deps(fakeModel({ builtin: true }), f.r));
    const reels = store.listReels(p.id);
    expect(reels.every((r) => r.status === "review" && !r.needsHumanReview)).toBe(true);
    expect(reels.some((r) => r.loopCount === 2)).toBe(true); // pass 1 found the problem, pass 2 passed
    const loops = store.listLoops(reels.find((r) => r.loopCount === 2)!.id);
    expect(loops.map((l) => l.passed)).toEqual([false, true]);
    expect(loops[0].verify.issues.map((i) => i.type)).toContain("ends-mid-thought");
  });

  it("stops after the loop cap and marks the reel for a person when the problem cannot be fixed", async () => {
    // 14-word sentences (7 s) leave no sentence end within 2 seconds of the target: the best attempt is kept and flagged.
    const t14 = makeTalk(900, { sentenceWords: 14 });
    const p = project(t14, { count: 2, maxLoops: 2 });
    pipe.importTranscript(p.id, srt(t14.segments));
    await pipe.runPipeline(p.id, deps(fakeModel({ builtin: true }), fakeRender().r));
    const reels = store.listReels(p.id);
    expect(reels.every((r) => r.status === "review" && r.needsHumanReview && r.loopCount === 2)).toBe(true);
    expect(reels[0].issues.join(" ")).toMatch(/ends-mid-thought/);
  });
});

describe("a run with a model", () => {
  it("uses the model's moments (snapped to words) and copy, and replaces a number that was never said", async () => {
    const p = project(talk16, { count: 2 });
    pipe.importTranscript(p.id, srt(talk16.segments));
    const llm = fakeModel({
      moments: () => ({ moments: [
        { start: 304.1, end: 334, title: "Raise your retainer", summary: "Agencies underprice", hook: "Most agencies undercharge.", scores: { hook: 90, goal: 95, audience: 90, standalone: 80, payoff: 80, share: 70 }, tam: "high" },
        { start: 400.2, end: 430, title: "Margins matter", summary: "Margins and growth", hook: "Margin is the point.", scores: { hook: 80, goal: 90, audience: 85, standalone: 80, payoff: 70, share: 60 }, tam: "medium" },
        { start: 99999, end: 100030, title: "Made up", scores: { hook: 100 } },
      ] }),
      copy: { topText: "93% of agencies undercharge their clients", hookText: "Most agencies undercharge.", postTitle: "Raise your retainer", postDescription: "Why agencies underprice.", hashtags: ["agency", "#pricing"], firstComment: "", thumbTitle: "Raise it now", thumbAt: 320 },
      verify: () => ({ goal_match: 93, issues: [], fix_instructions: [] }),
    });
    await pipe.runPipeline(p.id, deps(llm, fakeRender().r));
    expect(store.getProject(p.id)!.analysisEngine).toBe("model");
    const reels = store.listReels(p.id);
    expect(reels.map((r) => r.title)).toEqual(expect.arrayContaining(["Raise your retainer"]));
    const first = reels.find((r) => r.title === "Raise your retainer")!;
    expect(first.goalMatch).toBe(93);
    expect(first.topText).not.toMatch(/93%/); // 93 was not said in the video: the rules' words are used
    expect(first.copy.hashtags).toEqual(["#agency", "#pricing"]);
    expect(first.copy.thumbTitle).toBe("Raise it now");
    expect(store.listCandidates(p.id).every((c) => c.engine === "model" || c.engine === "rules")).toBe(true);
    expect(store.listLoops(first.id)[0].verify.engine).toBe("model");
  });

  it("flags a reel the model says does not serve the goal, without looping on it: another moment is needed", async () => {
    const p = project(talk16, { count: 2, goalMatchMin: 85 });
    pipe.importTranscript(p.id, srt(talk16.segments));
    const llm = fakeModel({ moments: () => ({ moments: [{ start: 304.1, end: 334, title: "A", summary: "a", hook: "h", scores: { hook: 80, goal: 80, audience: 80, standalone: 80, payoff: 80, share: 80 } }, { start: 400.2, end: 430, title: "B", summary: "b", hook: "h", scores: { hook: 80, goal: 80, audience: 80, standalone: 80, payoff: 80, share: 80 } }] }), verify: () => ({ goal_match: 60, issues: [{ type: "off-topic", detail: "Talks about something else" }], fix_instructions: ["pick another moment"] }) });
    await pipe.runPipeline(p.id, deps(llm, fakeRender().r));
    const reels = store.listReels(p.id);
    expect(reels.every((r) => r.needsHumanReview && r.goalMatch === 60 && r.status === "review")).toBe(true);
    expect(reels[0].issues.join(" ")).toMatch(/goal-match/);
    expect(reels[0].issues.join(" ")).toMatch(/off-topic/); // the model's own finding is shown to the person
  });
});

describe("review", () => {
  const setup = async () => {
    const p = project(talk16, { count: 2 });
    pipe.importTranscript(p.id, srt(talk16.segments));
    const f = fakeRender();
    const d = deps(fakeModel({ builtin: true }), f.r);
    await pipe.runPipeline(p.id, d);
    return { p, f, d, reels: store.listReels(p.id) };
  };

  it("regenerates a slot from another moment, never one it used or one that overlaps a neighbour, and resets its loops", async () => {
    const { p, d, reels } = await setup();
    const target = reels[0];
    const out = await pipe.regenerateReel(target.id, d);
    expect(out.ok).toBe(true);
    const after = store.getReel(target.id)!;
    expect(after.candidateId).not.toBe(target.candidateId);
    expect(after.avoid).toContain(target.candidateId);
    expect(after.status).toBe("review");
    const other = store.getReel(reels[1].id)!;
    expect(after.start < other.end + 1 && after.end > other.start - 1).toBe(false);
    expect(store.listLoops(target.id).every((l) => l.loopNo <= after.loopCount)).toBe(true);
    expect(store.getProject(p.id)!.status).toBe("review");
  });

  it("approves a reel in review only, and everything that waits with Approve all", async () => {
    const { p, reels } = await setup();
    expect(pipe.approveReel(reels[0].id)).toMatchObject({ ok: true, value: { status: "approved" } });
    expect(pipe.approveReel("nope")).toMatchObject({ ok: false, status: 404 });
    store.patchReel(reels[1].id, { status: "failed" });
    expect(pipe.approveReel(reels[1].id)).toMatchObject({ ok: false, status: 409 });
    store.patchReel(reels[1].id, { status: "review" });
    expect(pipe.approveAll(p.id)).toBe(1);
    expect(store.listReels(p.id).every((r) => r.status === "approved")).toBe(true);
  });

  it("makes another cover from another frame", async () => {
    const { d, reels, f } = await setup();
    const before = store.getReel(reels[0].id)!;
    const out = await pipe.regenerateThumbnail(reels[0].id, d);
    expect(out.ok).toBe(true);
    const after = store.getReel(reels[0].id)!;
    expect(after.copy.thumbAt).not.toBe(before.copy.thumbAt);
    expect(after.thumb).not.toBe(before.thumb);
    expect(f.thumbs.length).toBeGreaterThan(2);
  });
});

describe("Schedule & Post", () => {
  it("makes a scheduled Instagram Reels post in Social Media for an approved reel, on Instagram and YouTube, once both accounts are connected", async () => {
    const p = project(talk16, { count: 2 });
    pipe.importTranscript(p.id, srt(talk16.segments));
    await pipe.runPipeline(p.id, deps(fakeModel({ builtin: true }), fakeRender().r));
    const reel = store.listReels(p.id)[0];
    const brand = sm.listBrands()[0];
    const when = Date.now() + 3 * 3600_000;
    const input = { brandId: brand.id, platforms: ["ig" as const, "yt" as const], publishAt: when };
    expect(sched.scheduleReel(reel.id, input)).toMatchObject({ ok: false, error: expect.stringContaining("Approve") });
    pipe.approveReel(reel.id);
    expect(sched.scheduleReel(reel.id, { ...input, publishAt: Date.now() + 1000 })).toMatchObject({ ok: false, error: expect.stringContaining("minute") });
    expect(sched.scheduleReel(reel.id, input)).toMatchObject({ ok: false, status: 409, error: expect.stringContaining("Instagram account") });
    const acc = sm.connectSandbox(brand.id, "instagram", "Test IG");
    if (!acc.ok) throw new Error(acc.error);
    expect(sched.scheduleReel(reel.id, input)).toMatchObject({ ok: false, status: 409, error: expect.stringContaining("YouTube account") });
    const yt = sm.connectSandbox(brand.id, "youtube", "Test YT");
    if (!yt.ok) throw new Error(yt.error);
    const out = sched.scheduleReel(reel.id, input);
    expect(out).toMatchObject({ ok: true, value: { scheduledAt: when, skipped: [] } });
    if (!out.ok || !out.value.postId) throw new Error("no post");
    const post = sm.readDb().posts.find((x) => x.id === out.value.postId)!;
    expect(post).toMatchObject({ type: "reel", status: "scheduled", scheduledAt: when });
    expect(post.mediaUrls[0]).toMatch(/^http:\/\/localhost:3000\/api\/uploads\/reel-.*\.mp4$/);
    expect(post.caption).toContain(reel.copy.postDescription.slice(0, 20));
    expect(store.getReel(reel.id)!.status).toBe("scheduled");
    expect(sched.scheduleReel(reel.id, input)).toMatchObject({ ok: false, error: expect.stringContaining("already scheduled") });
  });
});

describe("the store", () => {
  it("shows a run that stopped without saying so as stopped, and deleting a project gives back every file", async () => {
    const p = project(talk16);
    store.mutateSr((db) => { const x = db.projects.find((q) => q.id === p.id)!; x.status = "running"; x.updatedAt = Date.now() - 2 * 3600_000; });
    const stale = store.getProject(p.id)!;
    expect(stale.status).toBe("failed");
    expect(stale.error).toMatch(/interrupted/);
    store.saveReels(p.id, [{ id: "r1", projectId: p.id, file: "reel-a.mp4", thumb: "t.jpg", thumbWide: null, index: 0 } as never]);
    const files = store.deleteProject(p.id)!;
    expect(files.sort()).toEqual(["reel-a.mp4", "t.jpg"]); // the source video stays in Media
    expect(store.getProject(p.id)).toBeNull();
  });

  it("estimates the credits from the video length, the reels and the loops", () => {
    expect(estimateCredits({ durationSec: 2400, count: 4, maxLoops: 3 })).toBe(8 + 4 * 9);
    expect(estimateCredits({ durationSec: 60, count: 2, maxLoops: 1 })).toBe(2 + 2 * 5);
  });
});

describe("the Media library", () => {
  const item = (name: string, over: object = {}) => store.addMedia({ name, file: `${name}.mp4`, sizeBytes: 1000, durationSec: 600, width: 1920, height: 1080, hasAudio: true, source: "upload", link: "", ...over }, Date.now() + store.listMedia().length);

  it("keeps every video, newest first, with where it came from", () => {
    const a = item("first");
    const b = item("second", { source: "youtube", link: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" });
    const names = store.listMedia().map((m) => m.name);
    expect(names.indexOf("second")).toBeLessThan(names.indexOf("first"));
    expect(store.getMedia(b.id)).toMatchObject({ source: "youtube", link: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" });
    expect(store.getMedia(a.id)?.id).toBe(a.id);
    expect(store.getMedia("nope")).toBeNull();
  });

  it("shows which projects use a video, deletes only a video nobody uses, and a deleted project leaves its video", () => {
    const m = item("used");
    const p = project(talk16, { mediaId: m.id, sourceFile: m.file });
    expect(store.mediaUsedBy(m.id)).toEqual([{ id: p.id, name: "Talk" }]);
    store.deleteProject(p.id);
    expect(store.getMedia(m.id)).not.toBeNull(); // the video stays in Media
    expect(store.mediaUsedBy(m.id)).toEqual([]);
    expect(store.deleteMedia(m.id)).toBe(m.file); // the file to remove from the disk
    expect(store.deleteMedia(m.id)).toBeNull();
    expect(store.getMedia(m.id)).toBeNull();
  });

  it("adopts a video a project was made from before the library existed, so nothing is missing from it", () => {
    writeFileSync(path.join(dir, "uploads", "old-source.mp4"), "x".repeat(4321));
    const p = project(talk16, { mediaId: "", sourceFile: "old-source.mp4", sourceName: "old talk.mp4" });
    const list = store.listMedia();
    const adopted = list.find((m) => m.file === "old-source.mp4");
    expect(adopted).toMatchObject({ name: "old talk.mp4", sizeBytes: 4321, source: "upload" });
    expect(store.getProject(p.id)?.mediaId).toBe(adopted!.id);
    expect(store.listMedia().filter((m) => m.file === "old-source.mp4")).toHaveLength(1); // once, not every time
  });
});
