// Keeping the scraper engine running: when it is started, when it is left alone, what it is started with, and waiting for it.

import { describe, expect, it } from "vitest";
import { engineEnv, ensureEngine, isLocalUrl, lockState, waitForEngine, type Deps, type Lock } from "../engine-supervisor";
import type { EngineConfig } from "../engine";

const cfg: EngineConfig = { url: "http://localhost:8081", apiKey: "" };
function rig(o: { up?: boolean; upAfter?: number; installed?: boolean; lock?: Lock | null; launchFails?: boolean } = {}) {
  let t = 5_000_000, checks = 0;
  const log = { launches: 0 };
  const deps: Deps = {
    check: async () => { checks++; return !!o.up || (o.upAfter !== undefined && checks > o.upAfter); },
    exists: () => o.installed !== false,
    readLock: () => (log.launches ? { pid: 9, at: t } : o.lock ?? null),
    launch: () => { if (o.launchFails) return { ok: false, reason: "Could not start the scraper engine: boom" }; log.launches++; return { ok: true, pid: 9 }; },
    now: () => t,
  };
  return { deps, log, tick: (ms: number) => { t += ms; } };
}
const env = {};

describe("ensureEngine", () => {
  it("leaves a running engine alone", async () => {
    const r = rig({ up: true });
    expect(await ensureEngine(env, r.deps, cfg)).toMatchObject({ state: "up" });
    expect(r.log.launches).toBe(0);
  });
  it("starts it when it is down, and only once while it comes up", async () => {
    const r = rig();
    expect((await ensureEngine(env, r.deps, cfg)).state).toBe("starting");
    expect((await ensureEngine(env, r.deps, cfg)).state).toBe("starting");
    expect(r.log.launches).toBe(1);
  });
  it("starts it again when an earlier start was long ago and the engine is still down", async () => {
    const r = rig({ lock: { pid: 3, at: 5_000_000 - 10 * 60_000 } });
    expect((await ensureEngine(env, r.deps, cfg)).state).toBe("starting");
    expect(r.log.launches).toBe(1);
    const recent = rig({ lock: { pid: 3, at: 5_000_000 - 60_000 } });
    expect((await ensureEngine(env, recent.deps, cfg)).state).toBe("starting");
    expect(recent.log.launches).toBe(0);
  });
  it("does not start an engine that belongs elsewhere, one that is switched off, or one that is not installed", async () => {
    const r = rig();
    expect(await ensureEngine(env, r.deps, { url: "https://engine.example.com", apiKey: "" })).toMatchObject({ state: "failed", message: expect.stringContaining("engine.example.com") });
    expect(await ensureEngine({ ENGINE_AUTOSTART: "0" }, r.deps, cfg)).toMatchObject({ state: "failed", message: expect.stringContaining("ENGINE_AUTOSTART=0") });
    expect(await ensureEngine(env, rig({ installed: false }).deps, cfg)).toMatchObject({ state: "failed", message: expect.stringContaining("not installed") });
    expect(await ensureEngine(env, r.deps, null)).toMatchObject({ state: "failed", message: expect.stringContaining("GMAPS_ENGINE_URL") });
    expect(r.log.launches).toBe(0);
  });
  it("says why when the start fails, and never throws", async () => {
    expect(await ensureEngine(env, rig({ launchFails: true }).deps, cfg)).toMatchObject({ state: "failed", message: expect.stringContaining("boom") });
    const broken = rig().deps; broken.check = async () => { throw new Error("network down"); };
    expect(await ensureEngine(env, broken, cfg)).toMatchObject({ state: "failed", message: "network down" });
  });
});

describe("waitForEngine", () => {
  it("returns as soon as the engine answers", async () => {
    const r = rig({ upAfter: 3 });
    const out = await waitForEngine(60_000, env, r.deps, async (n) => r.tick(n), cfg);
    expect(out.state).toBe("up");
    expect(r.log.launches).toBe(1);
  });
  it("says it is still starting when it does not come up in time", async () => {
    const r = rig();
    const out = await waitForEngine(10_000, env, r.deps, async (n) => r.tick(n), cfg);
    expect(out).toEqual({ state: "starting", message: "The scraper engine is still starting. Try again in a minute." });
  });
  it("passes on a failure at once", async () => {
    const r = rig({ installed: false });
    expect((await waitForEngine(60_000, env, r.deps, async (n) => r.tick(n), cfg)).state).toBe("failed");
  });
});

describe("helpers", () => {
  it("knows which addresses are this computer", () => {
    expect(["http://localhost:8081", "http://127.0.0.1:8081", "http://[::1]:8081"].map(isLocalUrl)).toEqual([true, true, true]);
    expect(["https://engine.example.com", "http://192.168.1.4:8081", "nope"].map(isLocalUrl)).toEqual([false, false, false]);
  });
  it("starts the engine with what a program needs and its own settings, none of Cluvex's keys", () => {
    const e = engineEnv({ PATH: "/bin", SystemRoot: "C:\\Windows", SCRAPER_PORT: "8081", ANTHROPIC_API_KEY: "sk-x", INSFORGE_KEY: "k", DATAFORSEO_PASSWORD: "p", GMAPS_ENGINE_API_KEY: "g" });
    expect(e).toMatchObject({ PATH: "/bin", SystemRoot: "C:\\Windows", SCRAPER_PORT: "8081" });
    for (const k of ["ANTHROPIC_API_KEY", "INSFORGE_KEY", "DATAFORSEO_PASSWORD", "GMAPS_ENGINE_API_KEY"]) expect(Object.keys(e)).not.toContain(k);
  });
  it("calls a start 'starting' for three minutes, then forgets it", () => {
    expect([lockState(null, 1000), lockState({ pid: 1, at: 1000 }, 1000 + 60_000), lockState({ pid: 1, at: 1000 }, 1000 + 4 * 60_000)]).toEqual(["none", "starting", "none"]);
  });
});
