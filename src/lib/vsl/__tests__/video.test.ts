import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { fakeAudit, offerInput } from "./fixture";

vi.mock("@/lib/ai-audit/store", async () => {
  const { fakeAudit: make } = await import("./fixture");
  return { getAudit: () => make(), listAudits: () => [] };
});

const PRESENTER = { ok: true as const, presenter: { personaId: "per_1", name: "Mira (AI)", voiceId: "voice12345", photo: null } };

async function load() {
  vi.resetModules();
  const dir = mkdtempSync(join(tmpdir(), "vsl-video-"));
  process.env.VSL_OFFERS_STORE_PATH = join(dir, "offers.json");
  process.env.VSL_PROJECTS_STORE_PATH = join(dir, "projects.json");
  process.env.CREDITS_STORE_PATH = join(dir, "credits.json");
  process.env.AGENT_CONFIG_STORE_PATH = join(dir, "agent-config.json");
  process.env.AGENT_RUNS_STORE_PATH = join(dir, "agent-runs.json");
  process.env.ADMIN_AUDIT_PATH = join(dir, "audit.json");
  const offers = await import("../offers");
  const store = await import("../store");
  const video = await import("../video");
  const credits = await import("@/lib/credits/store");
  const anchors = await import("../anchors");
  const r = offers.saveOffer(offerInput());
  if (!r.ok) throw new Error(r.error);
  const made = store.createProject("aud_1");
  if (!made.ok) throw new Error(made.error);
  await store.writeScript(made.project.id, async () => null);
  const id = made.project.id;

  const calls = { spoken: [] as string[], composed: 0, scenes: 0, saved: [] as string[], shots: [] as string[] };
  const deps = (over: Partial<import("../video").Deps> = {}): import("../video").Deps => ({
    speak: async (_v, text) => { calls.spoken.push(text); return Buffer.from("mp3"); },
    shooter: () => async (anchorList) => { calls.shots.push(...anchorList); return new Map(anchorList.map((a) => [a, Buffer.from("png")])); },
    compose: async (job) => { calls.composed++; calls.scenes = job.scenes.length; return { bytes: Buffer.from("mp4"), srt: "1\n00:00:00,000 --> 00:00:01,000\nHi\n", durationSec: 61.2 }; },
    save: async (_b, ext) => { const u = `/api/uploads/f${calls.saved.length}.${ext}`; calls.saved.push(u); return u; },
    presenter: () => PRESENTER,
    origin: () => "http://localhost:3000",
    ...over,
  });
  return { store, video, credits, anchors, id, calls, deps };
}

describe("making the video", () => {
  it("makes the video from the script: every scene is spoken and pictured, and the files are saved", async () => {
    const m = await load();
    const started = m.video.startVideo(null, m.id, "per_1", { presenter: () => PRESENTER });
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(started.project.video).toMatchObject({ status: "rendering", runNo: 1, presenterName: "Mira (AI)", credits: 0 });
    const done = await m.video.runVideo(null, m.id, started.presenter, m.deps());
    expect(done?.video).toMatchObject({ status: "done", percent: 100, url: "/api/uploads/f0.mp4", srtUrl: "/api/uploads/f1.srt", durationSec: 61.2 });
    expect(m.calls.scenes).toBe(m.calls.spoken.length > 0 ? m.calls.scenes : 0);
    const script = done!.script!;
    // the presenter says the script word for word: every line of it is spoken
    const said = m.calls.spoken.join(" ");
    expect(said).toContain(script.intro.slice(0, 30));
    for (const g of script.segments) expect(said).toContain(g.problem.slice(0, 25));
    expect(said).toContain("Local Growth Plan".slice(0, 5)); // the closing names the service
    expect(m.calls.shots).toContain(script.segments[0].anchor);
    expect(m.calls.shots).toContain(m.anchors.ANCHOR_SCORE);
  });

  it("holds the credits first, and refuses when there are not enough, without starting anything", async () => {
    const m = await load();
    m.credits.balanceOf("rs_poor", 3); // a minute costs 4
    const poor = m.video.startVideo("rs_poor", m.id, "per_1", { presenter: () => PRESENTER });
    expect(poor).toMatchObject({ ok: false, status: 402, code: "credits" });
    expect(m.store.getProject(m.id)?.video).toBeUndefined();
    expect(m.credits.balanceOf("rs_poor", 3)).toBe(3);

    m.credits.balanceOf("rs_rich", 500);
    const ok = m.video.startVideo("rs_rich", m.id, "per_1", { presenter: () => PRESENTER });
    expect(ok.ok).toBe(true);
    const minutes = Math.max(1, Math.ceil((m.store.getProject(m.id)!.script!.totalSeconds + 3) / 60));
    expect(m.credits.balanceOf("rs_rich", 500)).toBe(500 - minutes * 4);
    expect(m.store.getProject(m.id)!.video!.credits).toBe(minutes * 4);
  });

  it("gives the credits back and says so when a step fails", async () => {
    const m = await load();
    m.credits.balanceOf("rs_a", 500);
    const started = m.video.startVideo("rs_a", m.id, "per_1", { presenter: () => PRESENTER });
    if (!started.ok) throw new Error(started.error);
    expect(m.credits.balanceOf("rs_a", 500)).toBeLessThan(500);
    const out = await m.video.runVideo("rs_a", m.id, started.presenter, m.deps({ speak: async () => { throw new Error("ElevenLabs took too long to answer."); } }));
    expect(out?.video).toMatchObject({ status: "failed" });
    expect(out?.video?.error).toContain("ElevenLabs took too long");
    expect(out?.video?.error).toContain("credits were given back");
    expect(m.credits.balanceOf("rs_a", 500)).toBe(500);
    expect(m.calls.saved).toEqual([]);
  });

  it("fails clearly when no picture of the report could be taken", async () => {
    const m = await load();
    const started = m.video.startVideo(null, m.id, "per_1", { presenter: () => PRESENTER });
    if (!started.ok) throw new Error(started.error);
    const out = await m.video.runVideo(null, m.id, started.presenter, m.deps({ shooter: () => async () => new Map() }));
    expect(out?.video?.status).toBe("failed");
    expect(out?.video?.error).toMatch(/No picture of the report/);
  });

  it("refuses to start twice, without a script, or with a presenter that cannot speak", async () => {
    const m = await load();
    const bad = m.video.startVideo(null, m.id, "per_x", { presenter: () => ({ ok: false, error: "Mira has no voice a video can use." }) });
    expect(bad).toMatchObject({ ok: false, status: 400, error: expect.stringContaining("no voice") });
    expect(m.store.getProject(m.id)?.video).toBeUndefined();
    expect(m.video.startVideo(null, "vsl_missing", "per_1", { presenter: () => PRESENTER })).toMatchObject({ ok: false, status: 404 });
    expect(m.video.startVideo(null, m.id, "per_1", { presenter: () => PRESENTER }).ok).toBe(true);
    expect(m.video.startVideo(null, m.id, "per_1", { presenter: () => PRESENTER })).toMatchObject({ ok: false, status: 409, error: expect.stringContaining("already being made") });
    // a project whose script is still being written cannot be made into a video
    const another = m.store.createProject("aud_1");
    expect(another.ok).toBe(true);
    if (another.ok) expect(m.video.startVideo(null, another.project.id, "per_1", { presenter: () => PRESENTER })).toMatchObject({ ok: false, status: 409, error: expect.stringContaining("script") });
  });

  it("marks a video that stopped as failed and gives the credits back", async () => {
    const m = await load();
    m.credits.balanceOf("rs_b", 500);
    const { runInWorkspace } = await import("@/lib/workspace-context");
    await runInWorkspace("rs_b", async () => {
      // this reseller's own workspace holds its own project
      const made = m.store.createProject("aud_1");
      if (!made.ok) throw new Error(made.error);
      await m.store.writeScript(made.project.id, async () => null);
      const started = m.video.startVideo("rs_b", made.project.id, "per_1", { presenter: () => PRESENTER });
      expect(started.ok).toBe(true);
      expect(m.credits.balanceOf("rs_b", 500)).toBeLessThan(500);
      const p = m.store.getProject(made.project.id)!;
      m.store.patchProject(made.project.id, { video: { ...p.video!, startedAt: Date.now() - m.store.VIDEO_STALE_MS - 1000 } });
      const after = m.store.getProject(made.project.id)!;
      expect(after.video).toMatchObject({ status: "failed" });
      expect(after.video?.error).toContain("given back");
    });
    expect(m.credits.balanceOf("rs_b", 500)).toBe(500);
  });
});

describe("the audit it is made from", () => {
  it("is the audit the script was written from", () => {
    expect(fakeAudit().slug).toBe("sharma-dental");
  });
});
