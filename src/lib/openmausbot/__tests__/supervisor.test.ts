// Keeping the OpenMausBot browser running: when it is started, when it is left alone, what it is started with, and the key.

import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import { childEnv, ensureOmbRunning, extensionsSpec, isLoopbackUrl, lockState, waitForOmb, type Deps, type Lock } from "../supervisor";
import { ensureKey, keyFromFile } from "../key";

const KEY = "k".repeat(30);
function rig(o: { reachable?: boolean; keyRejected?: boolean; installed?: boolean; lock?: Lock | null; alive?: boolean; launchFails?: boolean; upAfter?: number } = {}) {
  let t = 1_000_000, checks = 0;
  const log = { launches: [] as { dir: string; key: string; port: number }[], stops: [] as number[] };
  const deps: Deps = {
    status: async () => { checks++; const up = o.reachable || (o.upAfter !== undefined && checks > o.upAfter); return { configured: true, reachable: !!up, keyRejected: o.keyRejected, message: o.keyRejected ? "OpenMausBot did not accept the key." : up ? "The OpenMausBot browser is ready." : "OpenMausBot is not running." }; },
    exists: () => o.installed !== false,
    key: () => KEY,
    readLock: () => (log.launches.length ? { pid: 77, at: t } : o.lock ?? null),
    launch: (_e, dir, key, port) => { if (o.launchFails) return { ok: false, reason: "Could not start OpenMausBot: boom" }; log.launches.push({ dir, key, port }); return { ok: true, pid: 77 }; },
    stop: (pid) => { log.stops.push(pid); },
    isAlive: () => o.alive ?? true,
    now: () => t,
  };
  return { deps, log, tick: (ms: number) => { t += ms; } };
}
const env = { OPENMAUSBOT_DIR: "/omb" };

describe("ensureOmbRunning", () => {
  it("leaves a running browser alone", async () => {
    const r = rig({ reachable: true });
    expect(await ensureOmbRunning(env, r.deps)).toMatchObject({ state: "up" });
    expect(r.log.launches).toHaveLength(0);
  });
  it("starts it when it is down, on the port of its address, and only once while it comes up", async () => {
    const r = rig();
    const a = await ensureOmbRunning({ ...env, OPENMAUSBOT_DEMO_URL: "http://127.0.0.1:9123" }, r.deps);
    expect(a.state).toBe("starting");
    expect(r.log.launches).toEqual([{ dir: "/omb", key: KEY, port: 9123 }]);
    expect((await ensureOmbRunning(env, r.deps)).state).toBe("starting");
    expect(r.log.launches).toHaveLength(1);
  });
  it("does not start one that belongs elsewhere, one that is switched off, or one that is not installed", async () => {
    const r = rig();
    expect(await ensureOmbRunning({ ...env, OPENMAUSBOT_DEMO_URL: "https://omb.example.com" }, r.deps)).toMatchObject({ state: "failed", message: expect.stringContaining("omb.example.com") });
    expect(await ensureOmbRunning({ ...env, OPENMAUSBOT_AUTOSTART: "0" }, r.deps)).toMatchObject({ state: "failed", message: expect.stringContaining("OPENMAUSBOT_AUTOSTART=0") });
    expect(await ensureOmbRunning(env, rig({ installed: false }).deps)).toMatchObject({ state: "failed", message: expect.stringContaining("OPENMAUSBOT_DIR") });
    expect(r.log.launches).toHaveLength(0);
  });
  it("does not start a second copy when the one running refuses the key", async () => {
    const r = rig({ keyRejected: true });
    expect(await ensureOmbRunning(env, r.deps)).toMatchObject({ state: "failed", message: expect.stringContaining("did not accept the key") });
    expect(r.log.launches).toHaveLength(0);
  });
  it("starts it again at once when it ran for a while and then stopped", async () => {
    const r = rig({ lock: { pid: 5, at: 1_000_000 - 30 * 60_000 }, alive: false });
    expect((await ensureOmbRunning(env, r.deps)).state).toBe("starting");
    expect(r.log.launches).toHaveLength(1);
    const soon = rig({ lock: { pid: 5, at: 1_000_000 - 3 * 60_000 }, alive: false });
    expect((await ensureOmbRunning(env, soon.deps)).state).toBe("starting");
  });
  it("waits before trying again after a start that crashed, and replaces one that hangs", async () => {
    const crashed = rig({ lock: { pid: 5, at: 1_000_000 - 60_000 }, alive: false });
    expect(await ensureOmbRunning(env, crashed.deps)).toMatchObject({ state: "failed", message: expect.stringContaining("stopped while starting") });
    expect(crashed.log.launches).toHaveLength(0);
    const old = rig({ lock: { pid: 5, at: 1_000_000 - 60 * 60_000 }, alive: false });
    expect((await ensureOmbRunning(env, old.deps)).state).toBe("starting");
    const stuck = rig({ lock: { pid: 6, at: 1_000_000 - 60 * 60_000 }, alive: true });
    expect((await ensureOmbRunning(env, stuck.deps)).state).toBe("starting");
    expect(stuck.log.stops).toEqual([6]);
  });
  it("says why when the start itself fails, and never throws", async () => {
    expect(await ensureOmbRunning(env, rig({ launchFails: true }).deps)).toMatchObject({ state: "failed", message: expect.stringContaining("boom") });
    const broken = rig().deps; broken.status = async () => { throw new Error("network down"); };
    expect(await ensureOmbRunning(env, broken)).toMatchObject({ state: "failed", message: "network down" });
  });
  it("waitForOmb returns as soon as the browser answers", async () => {
    const r = rig({ upAfter: 3 });
    const sleeps: number[] = [];
    const out = await waitForOmb(60_000, env, r.deps, async (n) => { sleeps.push(n); r.tick(n); });
    expect(out.state).toBe("up");
    expect(sleeps.length).toBeGreaterThan(0);
    expect(sleeps.length).toBeLessThan(6);
  });
});

describe("helpers", () => {
  it("knows which addresses are this computer", () => {
    expect(["http://127.0.0.1:8812", "http://localhost:8812", "http://[::1]:8812"].map(isLoopbackUrl)).toEqual([true, true, true]);
    expect(["https://omb.example.com", "http://192.168.1.5:8812", "nonsense"].map(isLoopbackUrl)).toEqual([false, false, false]);
  });
  it("starts OpenMausBot with its own key and port but none of Cluvex's secrets", () => {
    const e = childEnv({ PATH: "/bin", SystemRoot: "C:\\Windows", ANTHROPIC_API_KEY: "sk-secret", INSFORGE_KEY: "x", OPENMAUSBOT_DEMO_KEY: "kk", OMB_DEMO_BROWSER_MAX: "3", DATAFORSEO_PASSWORD: "p" }, KEY, 8812);
    expect(e).toMatchObject({ PATH: "/bin", SystemRoot: "C:\\Windows", OMB_DEMO_BROWSER_MAX: "3", OMB_DEMO_BROWSER_KEY: KEY, OMB_DEMO_BROWSER_PORT: "8812", OMB_DEMO_BROWSER_HOST: "127.0.0.1" });
    expect(Object.keys(e)).not.toContain("ANTHROPIC_API_KEY");
    expect(Object.keys(e)).not.toContain("DATAFORSEO_PASSWORD");
    expect(Object.keys(e)).not.toContain("OPENMAUSBOT_DEMO_KEY");
  });
  it("gives the AI Audit browser the GMB Everywhere extension when it is installed, and never anything otherwise", () => {
    const dir = mkdtempSync(join(tmpdir(), "omb-state-"));
    const env = { OPENMAUSBOT_STATE_DIR: dir };
    expect(extensionsSpec(env)).toBe("");
    expect(childEnv(env, KEY, 8812, "")).not.toHaveProperty("OMB_DEMO_BROWSER_EXTENSIONS");
    mkdirSync(join(dir, "extensions", "gmb-everywhere"), { recursive: true });
    writeFileSync(join(dir, "extensions", "gmb-everywhere", "manifest.json"), "{}");
    expect(extensionsSpec(env)).toBe(`ai-audit-|${join(dir, "extensions", "gmb-everywhere")}`);
    expect(extensionsSpec({ ...env, OMB_DEMO_BROWSER_EXTENSIONS: "x-|/mine" })).toBe("x-|/mine");
    expect(childEnv(env, KEY, 8812, extensionsSpec(env)).OMB_DEMO_BROWSER_EXTENSIONS).toContain("ai-audit-|");
  });
  it("reads a lock: still starting, hung, crashed, or nothing", () => {
    const now = 10_000_000;
    expect([lockState(null, now, () => true), lockState({ pid: 1, at: now - 1000 }, now, () => true), lockState({ pid: 1, at: now - 3_600_000 }, now, () => true), lockState({ pid: 1, at: now - 1000 }, now, () => false), lockState({ pid: 1, at: now - 3_600_000 }, now, () => false), lockState({ pid: 1, at: now - 3 * 60_000 }, now, () => false)]).toEqual(["none", "starting", "stuck", "crashed", "none", "none"]);
  });
});

describe("the key", () => {
  it("uses the environment's key, else makes a strong one once and keeps it private", () => {
    const dir = mkdtempSync(join(tmpdir(), "omb-"));
    const e = { OPENMAUSBOT_STATE_DIR: dir };
    expect(ensureKey({ ...e, OPENMAUSBOT_DEMO_KEY: "from-env-key-from-env-key-xx" })).toBe("from-env-key-from-env-key-xx");
    expect(keyFromFile(e)).toBe("");
    const made = ensureKey(e);
    expect(made).toMatch(/^[0-9a-f]{48}$/);
    expect(ensureKey(e)).toBe(made);
    expect(keyFromFile(e)).toBe(made);
    expect(readFileSync(join(dir, "demo-key"), "utf8")).toBe(made);
    if (process.platform !== "win32") expect(statSync(join(dir, "demo-key")).mode & 0o077).toBe(0);
  });
});
