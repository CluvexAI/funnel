// Keeps the Ruflo coding runner (the service behind the AI Coding Agent) running, so "The coding agent is not running" does not stay on screen.
// It starts the runner when Cluvex starts, checks on it every minute, starts it again if it has stopped, and starts it on the spot when the
// AI Coding Agent page finds it down. The runner is the folder ruflo/src/coding-agent: `node server.js` in tenant mode.
//
// Only on this computer: when CODING_RUNNER_URL points somewhere else, that runner is not started from here. CODING_RUNNER_AUTOSTART=0 turns all
// of this off. The runner is started with the few settings it needs, never with Cluvex's own keys.

import { spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { runnerConfig, type RunnerConfig } from "./config";
import { runnerStatus } from "./runner";

type Env = Record<string, string | undefined>;
export type EnsureState = "up" | "starting" | "failed";
export interface Ensure { state: EnsureState; message: string }
export interface Lock { pid: number; at: number }

const STARTING_WINDOW_MS = 90_000; // a start takes a few seconds; until this has passed it is "starting" and a second start waits
const CHECK_EVERY_MS = 60_000;

export const stateDir = (env: Env = process.env): string => env.CODING_STATE_DIR?.trim() || path.join(/*turbopackIgnore: true*/ os.homedir(), ".cluvex", "coding");
const lockFile = (env: Env) => path.join(/*turbopackIgnore: true*/ stateDir(env), "lock.json");
export const logFile = (env: Env = process.env): string => path.join(/*turbopackIgnore: true*/ stateDir(env), "runner-start.log");
/** Where the tenants' project folders live. Outside Cluvex's own folder. */
export const projectsRoot = (env: Env = process.env): string => env.PROJECTS_ROOT?.trim() || path.join(/*turbopackIgnore: true*/ stateDir(env), "projects");
/** The runner's folder: CODING_RUNNER_DIR, or the Ruflo folder next to this project (…/ruflo/ruflo/src/coding-agent). */
export const runnerDir = (env: Env = process.env, cwd: string = process.cwd()): string =>
  env.CODING_RUNNER_DIR?.trim() || path.resolve(/*turbopackIgnore: true*/ cwd, "..", "ruflo", "ruflo", "src", "coding-agent");

export function isLocalUrl(raw: string): boolean {
  try { const h = new URL(raw).hostname.replace(/^\[|\]$/g, ""); return h === "127.0.0.1" || h === "localhost" || h === "::1"; } catch { return false; }
}

/** What the runner is started with: the settings a program needs to run, and its own few variables. Nothing else from Cluvex's environment. */
export function runnerEnv(env: Env, cfg: RunnerConfig): NodeJS.ProcessEnv {
  const keep = /^(PATH|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|TEMP|TMP|TMPDIR|HOME|USERPROFILE|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA|PROGRAMDATA|PROGRAMFILES(\(X86\))?|PROGRAMW6432|NUMBER_OF_PROCESSORS|PROCESSOR_\w+|OS|LANG|LC_\w+|TERM|SHELL|USER|USERNAME|COMPUTERNAME|SYSTEMDRIVE)$/i;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) if (v !== undefined && keep.test(k)) out[k] = v;
  const url = new URL(cfg.url);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  out.CODING_RUNNER_MODE = "tenant";
  out.CODING_RUNNER_TOKEN = cfg.token;
  out.CODING_RUNNER_SECRET = cfg.secret;
  out.PORT = url.port || (url.protocol === "https:" ? "443" : "80");
  out.HOST = host === "localhost" ? "127.0.0.1" : host;
  out.PROJECTS_ROOT = projectsRoot(env);
  // The platform's own key for runs billed in credits. A separate, capped key (see deploy/production.env.example).
  const key = env.AI_CODING_ANTHROPIC_API_KEY?.trim();
  if (key) out.ANTHROPIC_API_KEY = key;
  const concurrent = Number(env.CODING_MAX_CONCURRENT);
  if (Number.isInteger(concurrent) && concurrent >= 1 && concurrent <= 20) out.CODING_MAX_CONCURRENT = String(concurrent);
  return out as unknown as NodeJS.ProcessEnv;
}

export function lockState(lock: Lock | null, now: number): "none" | "starting" {
  return lock && now - lock.at < STARTING_WINDOW_MS ? "starting" : "none";
}

export interface Deps {
  /** Does the runner answer at its address? */
  check: () => Promise<boolean>;
  exists: (p: string) => boolean;
  readLock: (env: Env) => Lock | null;
  launch: (env: Env, cfg: RunnerConfig, dir: string) => { ok: true; pid: number } | { ok: false; reason: string };
  now: () => number;
}

const real: Deps = {
  check: async () => (await runnerStatus()).up,
  exists: (p) => existsSync(/*turbopackIgnore: true*/ p),
  readLock: (env) => {
    try {
      const f = lockFile(env);
      if (!existsSync(/*turbopackIgnore: true*/ f)) return null;
      const j = JSON.parse(readFileSync(/*turbopackIgnore: true*/ f, "utf8")) as { pid?: number; at?: number };
      return typeof j.pid === "number" && typeof j.at === "number" ? { pid: j.pid, at: j.at } : null;
    } catch { return null; }
  },
  launch: (env, cfg, dir) => {
    try {
      mkdirSync(/*turbopackIgnore: true*/ stateDir(env), { recursive: true });
      mkdirSync(/*turbopackIgnore: true*/ projectsRoot(env), { recursive: true });
      const fd = openSync(/*turbopackIgnore: true*/ logFile(env), "a");
      // The same command as `npm start` in the runner's folder, in tenant mode, left running on its own.
      const child = spawn(process.execPath, ["server.js"], { cwd: /*turbopackIgnore: true*/ dir, detached: true, windowsHide: true, stdio: ["ignore", fd, fd], env: runnerEnv(env, cfg) });
      closeSync(fd);
      child.on("error", () => undefined);
      child.unref();
      const pid = child.pid ?? 0;
      writeFileSync(/*turbopackIgnore: true*/ lockFile(env), JSON.stringify({ pid, at: Date.now() }));
      return pid ? { ok: true, pid } : { ok: false, reason: "The coding runner did not start." };
    } catch (e) { return { ok: false, reason: `Could not start the coding runner: ${e instanceof Error ? e.message : "unknown error"}` }; }
  },
  now: Date.now,
};

let flight: Promise<Ensure> | null = null;

/** Is the coding runner up? When it is not and it belongs on this computer, starts it (once) and says it is starting. Never throws. */
export function ensureRunner(env: Env = process.env, d: Deps = real, cfg: RunnerConfig | null = runnerConfig(), cwd: string = process.cwd()): Promise<Ensure> {
  if (d === real && flight) return flight; // many page loads at once start it once
  const run = (async (): Promise<Ensure> => {
    try {
      if (env.AI_CODING_ENABLED !== "1") return { state: "failed", message: "The AI Coding Agent is switched off." };
      if (!cfg) return { state: "failed", message: "The coding runner is not set up. Set CODING_RUNNER_URL, CODING_RUNNER_TOKEN and CODING_RUNNER_SECRET on the server." };
      if (await d.check()) return { state: "up", message: "The coding runner is running." };
      if (!isLocalUrl(cfg.url)) return { state: "failed", message: `The coding runner runs at ${new URL(cfg.url).host}, which is not this computer, so Cluvex can not start it. Start it there.` };
      if (env.CODING_RUNNER_AUTOSTART === "0") return { state: "failed", message: "The coding runner is not running, and starting it from Cluvex is turned off (CODING_RUNNER_AUTOSTART=0)." };
      const dir = runnerDir(env, cwd);
      if (!d.exists(path.join(/*turbopackIgnore: true*/ dir, "server.js"))) return { state: "failed", message: "The coding runner is not installed here. Set CODING_RUNNER_DIR to the ruflo/src/coding-agent folder." };
      if (!d.exists(path.join(/*turbopackIgnore: true*/ dir, "node_modules"))) return { state: "failed", message: "The coding runner has no packages yet. Run npm install in its folder." };
      if (lockState(d.readLock(env), d.now()) === "starting") return { state: "starting", message: "The coding runner is starting. This can take a few seconds." };
      const r = d.launch(env, cfg, dir);
      return r.ok ? { state: "starting", message: "The coding runner was not running. Starting it now." } : { state: "failed", message: r.reason };
    } catch (e) { return { state: "failed", message: e instanceof Error ? e.message : "Could not check the coding runner." }; }
  })();
  if (d !== real) return run;
  flight = run.finally(() => { flight = null; });
  return flight;
}

/** From Cluvex's start: look after the runner every minute so it is always there (a no-op when the tool is off, not set up, or belongs elsewhere). */
export function startRunnerKeepAlive(env: Env = process.env): void {
  const g = globalThis as unknown as { __codingRunnerKeepAlive?: boolean };
  if (g.__codingRunnerKeepAlive || env.CODING_RUNNER_AUTOSTART === "0" || env.VITEST || env.NODE_ENV === "test") return;
  g.__codingRunnerKeepAlive = true;
  const tick = (): void => { if (env.AI_CODING_ENABLED === "1" && runnerConfig()) void ensureRunner(env).catch(() => undefined); };
  setTimeout(tick, 10_000).unref?.();
  setInterval(tick, CHECK_EVERY_MS).unref?.();
}
