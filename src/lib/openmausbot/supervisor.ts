// Keeps the OpenMausBot browser running next to Cluvex. It starts OpenMausBot (its demo browser, :8812) when Cluvex starts, checks on it every minute and starts it
// again if it has stopped, and starts it on the spot when something (AI Meeting, the GMB Everywhere sign-in) needs it. One start at a time: a lock file survives reloads.
//
// Only on this computer: when OPENMAUSBOT_DEMO_URL points somewhere else, that server is not started from here. OPENMAUSBOT_AUTOSTART=0 turns all of this off.
// OpenMausBot is found at OPENMAUSBOT_DIR, or in the folder next to this project called OpenMausBot.

import { spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { uptime } from "node:os";
import path from "node:path";
import { ombStatus } from "@/lib/ai-meeting/demo-runner-omb";
import { ensureKey, MIN_KEY, stateDir } from "./key";

type Env = Record<string, string | undefined>;
export type EnsureState = "up" | "starting" | "failed";
export interface Ensure { state: EnsureState; message: string }
export interface Lock { pid: number; at: number }

const DEFAULT_URL = "http://127.0.0.1:8812";
const STARTING_WINDOW_MS = 5 * 60_000; // OpenMausBot is a large app; the first start can take a few minutes
const CRASH_WAIT_MS = 2 * 60_000; // a process that died sooner than this after its start is crashing on start: leave it a while, do not start it in a loop
const CHECK_EVERY_MS = 60_000;

export function isLoopbackUrl(raw: string): boolean {
  try { const h = new URL(raw).hostname.replace(/^\[|\]$/g, ""); return h === "127.0.0.1" || h === "localhost" || h === "::1"; } catch { return false; }
}
export const ombUrl = (env: Env = process.env): string => env.OPENMAUSBOT_DEMO_URL?.trim() || DEFAULT_URL;
export const ombDir = (env: Env = process.env): string => env.OPENMAUSBOT_DIR?.trim() || path.resolve(/*turbopackIgnore: true*/ process.cwd(), "..", "OpenMausBot");
const entry = (dir: string): string => path.join(/*turbopackIgnore: true*/ dir, "server", "dev-server.ts");

/** What OpenMausBot is started with: the few settings a program needs to run, its demo browser key and port, and none of Cluvex's own secrets. */
export function childEnv(env: Env, key: string, port: number, extensions = ""): NodeJS.ProcessEnv {
  const keep = /^(PATH|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|TEMP|TMP|TMPDIR|HOME|USERPROFILE|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA|PROGRAMDATA|PROGRAMFILES(\(X86\))?|PROGRAMW6432|NUMBER_OF_PROCESSORS|PROCESSOR_\w+|OS|LANG|LC_\w+|TERM|SHELL|USER|USERNAME|COMPUTERNAME|SYSTEMDRIVE|NODE_OPTIONS)$/i;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) if (v !== undefined && (keep.test(k) || /^OMB_/i.test(k))) out[k] = v;
  return { ...out, OMB_DEMO_BROWSER_KEY: key, OMB_DEMO_BROWSER_PORT: String(port), OMB_DEMO_BROWSER_HOST: "127.0.0.1", ...(extensions ? { OMB_DEMO_BROWSER_EXTENSIONS: extensions } : {}) } as unknown as NodeJS.ProcessEnv;
}

/**
 * Browser extensions for the OpenMausBot browser: the GMB Everywhere extension (installed with `npm run omb:extension`) for the AI Audit browser only, so the extension never
 * runs in AI Meeting demos. An OMB_DEMO_BROWSER_EXTENSIONS of the person's own wins. "" when none is installed.
 */
export function extensionsSpec(env: Env = process.env): string {
  const own = env.OMB_DEMO_BROWSER_EXTENSIONS?.trim();
  if (own) return own;
  const dir = path.join(/*turbopackIgnore: true*/ stateDir(env), "extensions", "gmb-everywhere");
  return existsSync(/*turbopackIgnore: true*/ path.join(dir, "manifest.json")) ? `ai-audit-|${dir}` : "";
}

export function lockState(lock: Lock | null, now: number, isAlive: (pid: number) => boolean): "none" | "starting" | "stuck" | "crashed" {
  if (!lock) return "none";
  const age = now - lock.at;
  if (isAlive(lock.pid)) return age < STARTING_WINDOW_MS ? "starting" : "stuck";
  // One that ran for a while and then stopped is simply started again; one that dies right after its start waits two minutes first.
  return age < CRASH_WAIT_MS ? "crashed" : "none";
}

export interface Deps {
  status: (env: Env) => Promise<{ configured: boolean; reachable: boolean; message: string; keyRejected?: boolean }>;
  exists: (p: string) => boolean;
  key: (env: Env) => string;
  readLock: (env: Env) => Lock | null;
  launch: (env: Env, dir: string, key: string, port: number) => { ok: true; pid: number } | { ok: false; reason: string };
  stop: (pid: number) => void;
  isAlive: (pid: number) => boolean;
  now: () => number;
}

const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch { return false; } };
const lockFile = (env: Env) => path.join(/*turbopackIgnore: true*/ stateDir(env), "lock.json");
export const logFile = (env: Env = process.env): string => path.join(/*turbopackIgnore: true*/ stateDir(env), "openmausbot.log");

const real: Deps = {
  status: (env) => ombStatus(env),
  exists: (p) => existsSync(/*turbopackIgnore: true*/ p),
  key: (env) => ensureKey(env),
  readLock: (env) => {
    try {
      const f = lockFile(env);
      if (!existsSync(/*turbopackIgnore: true*/ f)) return null;
      const j = JSON.parse(readFileSync(/*turbopackIgnore: true*/ f, "utf8")) as { pid?: number; at?: number };
      return typeof j.pid === "number" && typeof j.at === "number" ? { pid: j.pid, at: j.at } : null;
    } catch { return null; }
  },
  launch: (env, dir, key, port) => {
    try {
      mkdirSync(/*turbopackIgnore: true*/ stateDir(env), { recursive: true });
      const fd = openSync(/*turbopackIgnore: true*/ logFile(env), "a");
      // Node 24 or newer runs OpenMausBot's TypeScript directly; the same program `pnpm dev:server` runs.
      const child = spawn(process.execPath, ["--experimental-strip-types", "server/dev-server.ts"], { cwd: /*turbopackIgnore: true*/ dir, detached: true, windowsHide: true, stdio: ["ignore", fd, fd], env: childEnv(env, key, port, extensionsSpec(env)) });
      closeSync(fd);
      child.on("error", () => undefined);
      child.unref();
      if (!child.pid) return { ok: false, reason: "OpenMausBot did not start." };
      writeFileSync(/*turbopackIgnore: true*/ lockFile(env), JSON.stringify({ pid: child.pid, at: Date.now() }));
      return { ok: true, pid: child.pid };
    } catch (e) { return { ok: false, reason: `Could not start OpenMausBot: ${e instanceof Error ? e.message : "unknown error"}` }; }
  },
  stop: (pid) => {
    try {
      if (process.platform === "win32") spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }).on("error", () => undefined).unref();
      else process.kill(-pid, "SIGTERM");
    } catch { /* already gone */ }
  },
  isAlive: alive,
  now: Date.now,
};

/** Is the OpenMausBot browser up? When it is not and it belongs on this computer, starts it (once) and says it is starting. Never throws. */
export async function ensureOmbRunning(env: Env = process.env, d: Deps = real): Promise<Ensure> {
  try {
    const url = ombUrl(env);
    const first = await d.status(env);
    if (first.reachable) return { state: "up", message: first.message };
    if (first.keyRejected) return { state: "failed", message: first.message };
    if (!isLoopbackUrl(url)) return { state: "failed", message: `OpenMausBot runs at ${new URL(url).host}, which is not this computer, so it is not started from here. Start it there with OMB_DEMO_BROWSER_KEY set.` };
    if (env.OPENMAUSBOT_AUTOSTART === "0") return { state: "failed", message: "The OpenMausBot browser is not running, and starting it from Cluvex is turned off (OPENMAUSBOT_AUTOSTART=0)." };
    const dir = ombDir(env);
    if (!d.exists(entry(dir))) return { state: "failed", message: `OpenMausBot is not installed where Cluvex looks for it (${dir}). Put the OpenMausBot folder next to this project, or set OPENMAUSBOT_DIR.` };
    const key = d.key(env);
    if (key.length < MIN_KEY) return { state: "failed", message: `OPENMAUSBOT_DEMO_KEY must be at least ${MIN_KEY} characters.` };
    const now = d.now();
    const lock = d.readLock(env);
    const st = lockState(lock, now, d.isAlive);
    if (st === "starting") return { state: "starting", message: "The OpenMausBot browser is starting. The first start can take a few minutes." };
    if (st === "crashed") return { state: "failed", message: `OpenMausBot stopped while starting. Cluvex tries again in a couple of minutes. The log is ${logFile(env)}.` };
    if (st === "stuck" && lock) d.stop(lock.pid); // a start that never came up is stopped before the next one
    const port = Number(new URL(url).port) || 8812;
    const r = d.launch(env, dir, key, port);
    return r.ok ? { state: "starting", message: "Starting the OpenMausBot browser. The first start can take a few minutes." } : { state: "failed", message: r.reason };
  } catch (e) { return { state: "failed", message: e instanceof Error ? e.message : "Could not check the OpenMausBot browser." }; }
}

/** Waits until the OpenMausBot browser answers (starting it if needed), up to `ms`. */
export async function waitForOmb(ms: number, env: Env = process.env, d: Deps = real, sleep: (n: number) => Promise<void> = (n) => new Promise((r) => setTimeout(r, n))): Promise<Ensure> {
  const t0 = d.now();
  let last = await ensureOmbRunning(env, d);
  while (last.state === "starting" && d.now() - t0 < ms) { await sleep(2000); last = await ensureOmbRunning(env, d); }
  return last;
}

/** From Cluvex's start: look after OpenMausBot every minute so it is always there (a no-op when it belongs elsewhere or is switched off). */
export function startOmbKeepAlive(env: Env = process.env): void {
  const g = globalThis as unknown as { __ombKeepAlive?: boolean };
  if (g.__ombKeepAlive || env.OPENMAUSBOT_AUTOSTART === "0" || env.VITEST || env.NODE_ENV === "test") return;
  g.__ombKeepAlive = true;
  // The chat screen is kept running only once somebody has asked for it (it leaves a lock file when started).
  const tick = (): void => { void ensureOmbRunning(env).catch(() => undefined); if (realUi.readLock(env)) void ensureOmbUi(env).catch(() => undefined); };
  setTimeout(tick, 5000).unref?.();
  setInterval(tick, CHECK_EVERY_MS).unref?.();
}

// ─── OpenMausBot's chat screen (the Admin > OpenMausBot page shows it) ───────────────────────────────────────────────────────────
// The screen is a second program next to the bot server: Vite, on port 5199 (OMB_UI_PORT). It is heavy, so it is started when somebody asks for it (the page does, and
// "Check again" does), and once it has been started it is kept running like the server.

export interface UiDeps {
  check: (url: string) => Promise<boolean>;
  exists: (p: string) => boolean;
  readLock: (env: Env) => Lock | null;
  launch: (env: Env, dir: string, port: number) => { ok: true; pid: number } | { ok: false; reason: string };
  /** Is the program this lock was written for still running? */
  running: (lock: Lock) => boolean;
  stop: (pid: number) => void;
  now: () => number;
}
export const uiUrl = (env: Env = process.env): string => env.NEXT_PUBLIC_OPENMAUSBOT_URL?.trim() || "http://127.0.0.1:5199";
const viteBin = (dir: string): string => path.join(/*turbopackIgnore: true*/ dir, "node_modules", "vite", "bin", "vite.js");
const uiLockFile = (env: Env) => path.join(/*turbopackIgnore: true*/ stateDir(env), "ui-lock.json");
export const uiLogFile = (env: Env = process.env): string => path.join(/*turbopackIgnore: true*/ stateDir(env), "openmausbot-ui.log");

const realUi: UiDeps = {
  check: async (url) => { try { await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(3000) }); return true; } catch { return false; } },
  exists: (p) => existsSync(/*turbopackIgnore: true*/ p),
  readLock: (env) => {
    try {
      const f = uiLockFile(env);
      if (!existsSync(/*turbopackIgnore: true*/ f)) return null;
      const j = JSON.parse(readFileSync(/*turbopackIgnore: true*/ f, "utf8")) as { pid?: number; at?: number };
      return typeof j.pid === "number" && typeof j.at === "number" ? { pid: j.pid, at: j.at } : null;
    } catch { return null; }
  },
  launch: (env, dir, port) => {
    try {
      mkdirSync(/*turbopackIgnore: true*/ stateDir(env), { recursive: true });
      const fd = openSync(/*turbopackIgnore: true*/ uiLogFile(env), "a");
      const e = childEnv(env, "", port);
      delete (e as Record<string, unknown>).OMB_DEMO_BROWSER_KEY; delete (e as Record<string, unknown>).OMB_DEMO_BROWSER_PORT; delete (e as Record<string, unknown>).OMB_DEMO_BROWSER_HOST;
      const child = spawn(process.execPath, [viteBin(dir), "--strictPort"], { cwd: /*turbopackIgnore: true*/ dir, detached: true, windowsHide: true, stdio: ["ignore", fd, fd], env: { ...e, OMB_UI_PORT: String(port) } as NodeJS.ProcessEnv });
      closeSync(fd);
      child.on("error", () => undefined);
      child.unref();
      if (!child.pid) return { ok: false, reason: "OpenMausBot's chat screen did not start." };
      writeFileSync(/*turbopackIgnore: true*/ uiLockFile(env), JSON.stringify({ pid: child.pid, at: Date.now() }));
      return { ok: true, pid: child.pid };
    } catch (e) { return { ok: false, reason: `Could not start OpenMausBot's chat screen: ${e instanceof Error ? e.message : "unknown error"}` }; }
  },
  // A lock from before the computer restarted may name a process number that now belongs to something else: never stop that.
  running: (lock) => lock.at > Date.now() - uptime() * 1000 && alive(lock.pid),
  stop: real.stop,
  now: Date.now,
};

/** Is OpenMausBot's chat screen up? When it is not and belongs on this computer, starts it (once) and says it is starting. Never throws. */
export async function ensureOmbUi(env: Env = process.env, d: UiDeps = realUi): Promise<Ensure> {
  try {
    const url = uiUrl(env);
    if (await d.check(url)) return { state: "up", message: "OpenMausBot's chat screen is running." };
    if (!isLoopbackUrl(url)) return { state: "failed", message: `OpenMausBot's chat screen is meant to run at ${new URL(url).host}, which is not this computer, so Cluvex does not start it. Start it there.` };
    if (env.OPENMAUSBOT_AUTOSTART === "0") return { state: "failed", message: "OpenMausBot's chat screen is not running, and starting it from Cluvex is turned off (OPENMAUSBOT_AUTOSTART=0)." };
    const dir = ombDir(env);
    if (!d.exists(viteBin(dir))) return { state: "failed", message: `OpenMausBot's chat screen is not installed where Cluvex looks for it (${dir}). Put the OpenMausBot folder next to this project, or set OPENMAUSBOT_DIR, and install its packages there.` };
    const lock = d.readLock(env); // a start in the last few minutes is still coming up; an older one that is no longer answering is started again
    if (lock && d.now() - lock.at < STARTING_WINDOW_MS) return { state: "starting", message: "OpenMausBot's chat screen is starting. This can take a minute." };
    // One copy at a time: a busy computer can leave a running one unanswered for a while, and starting more beside it only makes it busier.
    if (lock && d.running(lock)) d.stop(lock.pid);
    const port = Number(new URL(url).port) || 5199;
    const r = d.launch(env, dir, port);
    return r.ok ? { state: "starting", message: "Starting OpenMausBot's chat screen. This can take a minute." } : { state: "failed", message: r.reason };
  } catch (e) { return { state: "failed", message: e instanceof Error ? e.message : "Could not check OpenMausBot's chat screen." }; }
}
