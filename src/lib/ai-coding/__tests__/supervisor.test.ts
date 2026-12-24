// Keeping the coding runner running: when it is started, when it is left alone, and what it is started with. No process is ever launched here.
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { ensureRunner, isLocalUrl, lockState, projectsRoot, runnerDir, runnerEnv, type Deps } from "../supervisor";
import type { RunnerConfig } from "../config";

const cfg: RunnerConfig = { url: "http://127.0.0.1:3002", token: "t".repeat(20), secret: "s".repeat(40) };
const ENV = { AI_CODING_ENABLED: "1", CODING_RUNNER_DIR: path.resolve("runner-folder"), CODING_STATE_DIR: path.resolve("state-folder") };
const NOW = 1_000_000;

function deps(over: Partial<Deps> = {}): Deps & { launch: ReturnType<typeof vi.fn> } {
  return {
    check: async () => false,
    exists: () => true,
    readLock: () => null,
    launch: vi.fn(() => ({ ok: true as const, pid: 4242 })),
    now: () => NOW,
    ...over,
  } as Deps & { launch: ReturnType<typeof vi.fn> };
}

describe("the coding runner supervisor", () => {
  it("leaves a runner that is up alone", async () => {
    const d = deps({ check: async () => true });
    expect(await ensureRunner(ENV, d, cfg)).toMatchObject({ state: "up" });
    expect(d.launch).not.toHaveBeenCalled();
  });

  it("starts a runner that is down, once, and says it is starting", async () => {
    const d = deps();
    expect(await ensureRunner(ENV, d, cfg)).toMatchObject({ state: "starting" });
    expect(d.launch).toHaveBeenCalledTimes(1);
    expect(d.launch.mock.calls[0][2]).toBe(ENV.CODING_RUNNER_DIR);
  });

  it("waits while a start is already under way, and starts again when that start has gone stale", async () => {
    const fresh = deps({ readLock: () => ({ pid: 1, at: NOW - 10_000 }) });
    expect(await ensureRunner(ENV, fresh, cfg)).toMatchObject({ state: "starting" });
    expect(fresh.launch).not.toHaveBeenCalled();
    const stale = deps({ readLock: () => ({ pid: 1, at: NOW - 10 * 60_000 }) });
    await ensureRunner(ENV, stale, cfg);
    expect(stale.launch).toHaveBeenCalledTimes(1);
    expect(lockState({ pid: 1, at: NOW - 1000 }, NOW)).toBe("starting");
    expect(lockState(null, NOW)).toBe("none");
  });

  it("never starts anything when the tool is off, not set up, switched off for autostart, or the runner lives elsewhere", async () => {
    const cases: [Record<string, string | undefined>, RunnerConfig | null, RegExp][] = [
      [{ ...ENV, AI_CODING_ENABLED: undefined }, cfg, /switched off/],
      [ENV, null, /not set up/],
      [ENV, { ...cfg, url: "https://coder.example.com" }, /not this computer/],
      [{ ...ENV, CODING_RUNNER_AUTOSTART: "0" }, cfg, /turned off/],
    ];
    for (const [env, c, message] of cases) {
      const d = deps();
      const r = await ensureRunner(env, d, c);
      expect(r.state, message.source).toBe("failed");
      expect(r.message).toMatch(message);
      expect(d.launch).not.toHaveBeenCalled();
    }
  });

  it("says what is missing when the runner is not installed or has no packages", async () => {
    const noServer = deps({ exists: () => false });
    expect(await ensureRunner(ENV, noServer, cfg)).toMatchObject({ state: "failed", message: expect.stringMatching(/not installed here/) });
    const noPackages = deps({ exists: (p) => !p.endsWith("node_modules") });
    expect(await ensureRunner(ENV, noPackages, cfg)).toMatchObject({ state: "failed", message: expect.stringMatching(/npm install/) });
    expect(noServer.launch).not.toHaveBeenCalled();
    expect(noPackages.launch).not.toHaveBeenCalled();
  });

  it("reports a launch that fails, and never throws when the check itself breaks", async () => {
    const bad = deps({ launch: vi.fn(() => ({ ok: false as const, reason: "no node" })) });
    expect(await ensureRunner(ENV, bad, cfg)).toEqual({ state: "failed", message: "no node" });
    const broken = deps({ check: async () => { throw new Error("boom"); } });
    expect(await ensureRunner(ENV, broken, cfg)).toMatchObject({ state: "failed", message: "boom" });
  });

  it("knows which addresses belong to this computer", () => {
    for (const u of ["http://127.0.0.1:3002", "http://localhost:3002", "http://[::1]:3002"]) expect(isLocalUrl(u), u).toBe(true);
    for (const u of ["https://coder.example.com", "http://10.0.0.5:3002", "not a url"]) expect(isLocalUrl(u), u).toBe(false);
  });

  it("finds the runner folder and the projects folder, from settings or from beside this project", () => {
    expect(runnerDir({ CODING_RUNNER_DIR: " /x/runner " }, "/a/b")).toBe("/x/runner");
    expect(runnerDir({}, path.resolve("/a/cluvex"))).toBe(path.resolve("/a/ruflo/ruflo/src/coding-agent"));
    expect(projectsRoot({ PROJECTS_ROOT: "/p" })).toBe("/p");
    expect(projectsRoot({ CODING_STATE_DIR: "/s" })).toBe(path.join("/s", "projects"));
  });
});

describe("what the runner is started with", () => {
  const env = {
    PATH: "/bin", SystemRoot: "C:\\Windows", HOME: "/home/u", USERPROFILE: "C:\\Users\\u",
    CODING_RUNNER_TOKEN: "ignored-here", ANTHROPIC_API_KEY: "sk-cluvex-main", AI_CODING_ANTHROPIC_API_KEY: "sk-coding-capped",
    INSFORGE_API_KEY: "insforge-secret", STRIPE_SECRET_KEY: "sk_live_x", AUTH_SECRET: "auth-secret", CODING_MAX_CONCURRENT: "3", PROJECTS_ROOT: "/projects",
  };
  const out = runnerEnv(env, { url: "http://localhost:3055", token: "T".repeat(20), secret: "S".repeat(40) }) as Record<string, string>;

  it("is a tenant-mode runner on the address Cluvex expects, with the shared token and secret", () => {
    expect(out).toMatchObject({ CODING_RUNNER_MODE: "tenant", PORT: "3055", HOST: "127.0.0.1", CODING_RUNNER_TOKEN: "T".repeat(20), CODING_RUNNER_SECRET: "S".repeat(40), PROJECTS_ROOT: "/projects", CODING_MAX_CONCURRENT: "3" });
  });
  it("gets the coding key, and none of Cluvex's other secrets", () => {
    expect(out.ANTHROPIC_API_KEY).toBe("sk-coding-capped"); // not the main ANTHROPIC_API_KEY
    for (const k of ["INSFORGE_API_KEY", "STRIPE_SECRET_KEY", "AUTH_SECRET", "AI_CODING_ANTHROPIC_API_KEY"]) expect(out[k], k).toBeUndefined();
    expect(out.PATH).toBe("/bin");
    expect(out.SystemRoot).toBe("C:\\Windows"); // Node on Windows cannot start without it
  });
  it("runs with no platform key rather than borrowing another one", () => {
    const none = runnerEnv({ PATH: "/bin", ANTHROPIC_API_KEY: "sk-cluvex-main" }, { url: "http://127.0.0.1:3002", token: "T".repeat(20), secret: "S".repeat(40) }) as Record<string, string>;
    expect(none.ANTHROPIC_API_KEY).toBeUndefined();
    expect(none.CODING_MAX_CONCURRENT).toBeUndefined();
  });
});
