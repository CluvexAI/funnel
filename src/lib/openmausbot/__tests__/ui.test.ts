// OpenMausBot's chat screen (port 5199): started when asked for, left alone when running, not started when it belongs elsewhere or is switched off.

import { describe, expect, it } from "vitest";
import { ensureOmbUi, uiUrl, type UiDeps } from "../supervisor";
import type { Lock } from "../supervisor";

function rig(o: { up?: boolean; installed?: boolean; lock?: Lock | null; launchFails?: boolean; running?: boolean } = {}) {
  const t = 9_000_000;
  const log = { launches: [] as { dir: string; port: number }[], stops: [] as number[] };
  const deps: UiDeps = {
    check: async () => !!o.up,
    exists: () => o.installed !== false,
    readLock: () => (log.launches.length ? { pid: 7, at: t } : o.lock ?? null),
    launch: (_e, dir, port) => { if (o.launchFails) return { ok: false, reason: "Could not start OpenMausBot's chat screen: boom" }; log.launches.push({ dir, port }); return { ok: true, pid: 7 }; },
    running: () => !!o.running,
    stop: (pid) => { log.stops.push(pid); },
    now: () => t,
  };
  return { deps, log };
}
const env = { OPENMAUSBOT_DIR: "/omb" };

describe("OpenMausBot's chat screen", () => {
  it("leaves a running one alone", async () => {
    const r = rig({ up: true });
    expect(await ensureOmbUi(env, r.deps)).toMatchObject({ state: "up" });
    expect(r.log.launches).toHaveLength(0);
  });
  it("starts it when it is down, on its own port, and only once while it comes up", async () => {
    const r = rig();
    expect((await ensureOmbUi({ ...env, NEXT_PUBLIC_OPENMAUSBOT_URL: "http://127.0.0.1:5300" }, r.deps)).state).toBe("starting");
    expect(r.log.launches).toEqual([{ dir: "/omb", port: 5300 }]);
    expect((await ensureOmbUi(env, r.deps)).state).toBe("starting");
    expect(r.log.launches).toHaveLength(1);
    expect(uiUrl({})).toBe("http://127.0.0.1:5199");
  });
  it("starts it again when an old start is no longer answering, but not while a recent one may still be coming up", async () => {
    const old = rig({ lock: { pid: 1, at: 9_000_000 - 60 * 60_000 } });
    expect((await ensureOmbUi(env, old.deps)).state).toBe("starting");
    expect(old.log.launches).toHaveLength(1);
    const recent = rig({ lock: { pid: 1, at: 9_000_000 - 60_000 } });
    expect((await ensureOmbUi(env, recent.deps)).state).toBe("starting");
    expect(recent.log.launches).toHaveLength(0);
  });
  it("stops the copy that no longer answers before starting another, so they do not pile up", async () => {
    const hung = rig({ running: true, lock: { pid: 41, at: 9_000_000 - 60 * 60_000 } });
    await ensureOmbUi(env, hung.deps);
    expect(hung.log.stops).toEqual([41]);
    expect(hung.log.launches).toHaveLength(1);
    const gone = rig({ lock: { pid: 41, at: 9_000_000 - 60 * 60_000 } });
    await ensureOmbUi(env, gone.deps);
    expect(gone.log.stops).toEqual([]);
  });
  it("does not start one that belongs elsewhere, one that is switched off, or one that is not installed", async () => {
    const r = rig();
    expect(await ensureOmbUi({ ...env, NEXT_PUBLIC_OPENMAUSBOT_URL: "https://omb.example.com" }, r.deps)).toMatchObject({ state: "failed", message: expect.stringContaining("omb.example.com") });
    expect(await ensureOmbUi({ ...env, OPENMAUSBOT_AUTOSTART: "0" }, r.deps)).toMatchObject({ state: "failed", message: expect.stringContaining("OPENMAUSBOT_AUTOSTART=0") });
    expect(await ensureOmbUi(env, rig({ installed: false }).deps)).toMatchObject({ state: "failed", message: expect.stringContaining("OPENMAUSBOT_DIR") });
    expect(r.log.launches).toHaveLength(0);
  });
  it("says why when the start fails, and never throws", async () => {
    expect(await ensureOmbUi(env, rig({ launchFails: true }).deps)).toMatchObject({ state: "failed", message: expect.stringContaining("boom") });
    const broken = rig().deps; broken.check = async () => { throw new Error("network down"); };
    expect(await ensureOmbUi(env, broken)).toMatchObject({ state: "failed", message: "network down" });
  });
});
