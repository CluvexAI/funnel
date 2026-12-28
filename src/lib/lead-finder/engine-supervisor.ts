// Keeps the scraper engine (the Google Maps Scraper Kit behind Lead Finder and AI Audit searches) running, so "The scraper engine isn't running" does not happen.
// It starts the engine when Cluvex starts, checks on it every minute, starts it again if it has stopped, and starts it on the spot when a search needs it.
// The kit's own `start` (npm run engine:start) is safe to run any time: it does nothing when the engine is up, and takes a lock, so two starts never collide.
//
// Only on this computer: when GMAPS_ENGINE_URL points somewhere else, that engine is not started from here. ENGINE_AUTOSTART=0 turns all of this off.

import { spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { engineConfig, type EngineConfig } from "./engine";

type Env = Record<string, string | undefined>;
export type EnsureState = "up" | "starting" | "failed";
export interface Ensure { state: EnsureState; message: string }
export interface Lock { pid: number; at: number }

const STARTING_WINDOW_MS = 3 * 60_000; // a start can install packages or fetch Chrome; until then it is "starting", and a second start waits
const CHECK_EVERY_MS = 60_000;
const KIT_SCRIPT = path.join("google-maps-scraper-kit", "scripts", "engine.py");

export const stateDir = (env: Env = process.env): string => env.ENGINE_STATE_DIR?.trim() || path.join(/*turbopackIgnore: true*/ os.homedir(), ".cluvex", "engine");
const lockFile = (env: Env) => path.join(/*turbopackIgnore: true*/ stateDir(env), "lock.json");
export const logFile = (env: Env = process.env): string => path.join(/*turbopackIgnore: true*/ stateDir(env), "engine-start.log");

export function isLocalUrl(raw: string): boolean {
  try { const h = new URL(raw).hostname.replace(/^\[|\]$/g, ""); return h === "127.0.0.1" || h === "localhost" || h === "::1"; } catch { return false; }
}

/** What the engine is started with: the settings a program needs to run and its own SCRAPER_* ones, not Cluvex's keys. */
export function engineEnv(env: Env): NodeJS.ProcessEnv {
  const keep = /^(PATH|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|TEMP|TMP|TMPDIR|HOME|USERPROFILE|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA|PROGRAMDATA|PROGRAMFILES(\(X86\))?|PROGRAMW6432|NUMBER_OF_PROCESSORS|PROCESSOR_\w+|OS|LANG|LC_\w+|TERM|SHELL|USER|USERNAME|COMPUTERNAME|SYSTEMDRIVE|PYTHON\w*|CHROME|DISPLAY)$/i;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) if (v !== undefined && (keep.test(k) || /^SCRAPER_/i.test(k))) out[k] = v;
  return out as unknown as NodeJS.ProcessEnv;
}

export function lockState(lock: Lock | null, now: number): "none" | "starting" {
  return lock && now - lock.at < STARTING_WINDOW_MS ? "starting" : "none";
}

export interface Deps {
  /** Does something answer as the engine at this address? */
  check: (cfg: EngineConfig) => Promise<boolean>;
  exists: (p: string) => boolean;
  readLock: (env: Env) => Lock | null;
  launch: (env: Env) => { ok: true; pid: number } | { ok: false; reason: string };
  now: () => number;
}

const real: Deps = {
  check: async (cfg) => {
    try {
      const r = await fetch(`${cfg.url}/api/v1/jobs`, { headers: cfg.apiKey ? { "x-api-key": cfg.apiKey } : {}, cache: "no-store", signal: AbortSignal.timeout(4000) });
      return r.status < 500; // any answer means the engine is there (a refused key is reported by the search itself)
    } catch { return false; }
  },
  exists: (p) => existsSync(/*turbopackIgnore: true*/ p),
  readLock: (env) => {
    try {
      const f = lockFile(env);
      if (!existsSync(/*turbopackIgnore: true*/ f)) return null;
      const j = JSON.parse(readFileSync(/*turbopackIgnore: true*/ f, "utf8")) as { pid?: number; at?: number };
      return typeof j.pid === "number" && typeof j.at === "number" ? { pid: j.pid, at: j.at } : null;
    } catch { return null; }
  },
  launch: (env) => {
    try {
      mkdirSync(/*turbopackIgnore: true*/ stateDir(env), { recursive: true });
      const fd = openSync(/*turbopackIgnore: true*/ logFile(env), "a");
      // The same command as `npm run engine:start`: it starts the engine in the background and returns.
      const child = spawn(process.execPath, ["scripts/engine.mjs", "start"], { cwd: /*turbopackIgnore: true*/ process.cwd(), detached: true, windowsHide: true, stdio: ["ignore", fd, fd], env: engineEnv(env) });
      closeSync(fd);
      child.on("error", () => undefined);
      child.unref();
      const pid = child.pid ?? 0;
      writeFileSync(/*turbopackIgnore: true*/ lockFile(env), JSON.stringify({ pid, at: Date.now() }));
      return pid ? { ok: true, pid } : { ok: false, reason: "The scraper engine did not start." };
    } catch (e) { return { ok: false, reason: `Could not start the scraper engine: ${e instanceof Error ? e.message : "unknown error"}` }; }
  },
  now: Date.now,
};

let flight: Promise<Ensure> | null = null;

/** Is the scraper engine up? When it is not and it belongs on this computer, starts it (once) and says it is starting. Never throws. */
export function ensureEngine(env: Env = process.env, d: Deps = real, cfg: EngineConfig | null = engineConfig(env as NodeJS.ProcessEnv)): Promise<Ensure> {
  if (d === real && flight) return flight; // many searches at once start it once
  const run = (async (): Promise<Ensure> => {
    try {
      if (!cfg) return { state: "failed", message: "The scraper engine is not set up. Set GMAPS_ENGINE_URL on the server." };
      if (await d.check(cfg)) return { state: "up", message: "The scraper engine is running." };
      if (!isLocalUrl(cfg.url)) return { state: "failed", message: `The scraper engine runs at ${new URL(cfg.url).host}, which is not this computer, so Cluvex can not start it. Start it there.` };
      if (env.ENGINE_AUTOSTART === "0") return { state: "failed", message: "The scraper engine is not running, and starting it from Cluvex is turned off (ENGINE_AUTOSTART=0). Start it with npm run engine:start." };
      if (!d.exists(path.join(/*turbopackIgnore: true*/ process.cwd(), KIT_SCRIPT))) return { state: "failed", message: "The scraper engine is not installed here (the google-maps-scraper-kit folder is missing)." };
      if (lockState(d.readLock(env), d.now()) === "starting") return { state: "starting", message: "The scraper engine is starting. This can take a minute." };
      const r = d.launch(env);
      return r.ok ? { state: "starting", message: "The scraper engine was not running. Starting it now; this can take a minute." } : { state: "failed", message: r.reason };
    } catch (e) { return { state: "failed", message: e instanceof Error ? e.message : "Could not check the scraper engine." }; }
  })();
  if (d !== real) return run;
  flight = run.finally(() => { flight = null; });
  return flight;
}

/** Waits until the engine answers (starting it if needed), up to `ms`. */
export async function waitForEngine(ms: number, env: Env = process.env, d: Deps = real, sleep: (n: number) => Promise<void> = (n) => new Promise((r) => setTimeout(r, n)), cfg?: EngineConfig | null): Promise<Ensure> {
  const t0 = d.now();
  const c = cfg === undefined ? engineConfig(env as NodeJS.ProcessEnv) : cfg;
  let last = await ensureEngine(env, d, c);
  while (last.state === "starting" && d.now() - t0 < ms) { await sleep(2000); last = await ensureEngine(env, d, c); }
  if (last.state === "starting") return { state: "starting", message: "The scraper engine is still starting. Try again in a minute." };
  return last;
}

/** From Cluvex's start: look after the engine every minute so it is always there (a no-op when it belongs elsewhere or is switched off). */
export function startEngineKeepAlive(env: Env = process.env): void {
  const g = globalThis as unknown as { __engineKeepAlive?: boolean };
  if (g.__engineKeepAlive || env.ENGINE_AUTOSTART === "0" || env.VITEST || env.NODE_ENV === "test") return;
  g.__engineKeepAlive = true;
  const tick = (): void => { if (engineConfig(env as NodeJS.ProcessEnv)) void ensureEngine(env).catch(() => undefined); };
  setTimeout(tick, 8000).unref?.();
  setInterval(tick, CHECK_EVERY_MS).unref?.();
}
