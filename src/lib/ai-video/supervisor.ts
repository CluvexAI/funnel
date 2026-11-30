// AI Video Creation: starts the Open-Higgsfield studio by itself, the first time it is needed, and keeps it running next to Cluvex.
// It runs scripts/higgsfield.mjs (the same thing as `npm run higgsfield`) as a detached process, one at a time (a lock file survives server reloads).
// Only on this computer: a studio deployed elsewhere is not started from here (AI_VIDEO_AUTOSTART=0 also turns this off).

import { spawn } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { checkStudio, STUDIO_BASE, type StudioStatus } from "./studio";

const STARTING_WINDOW_MS = 12 * 60_000; // the first start installs packages and builds the studio (a few minutes)
const DIR = "open-higgsfield";

export type EnsureResult =
  | { state: "up"; studio: StudioStatus }
  | { state: "starting"; studio: StudioStatus; since: number }
  | { state: "failed"; studio: StudioStatus; reason: string; log: string };

const here = (...p: string[]) => path.join(/*turbopackIgnore: true*/ process.cwd(), DIR, ...p);

function alive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

/** The lock file of the last start: who runs it and when it began. */
export function readLock(): { pid: number; at: number } | null {
  try {
    const lock = here(".studio.lock");
    if (!existsSync(/*turbopackIgnore: true*/ lock)) return null;
    const j = JSON.parse(readFileSync(/*turbopackIgnore: true*/ lock, "utf8")) as { pid?: number; at?: number };
    return typeof j.pid === "number" && typeof j.at === "number" ? { pid: j.pid, at: j.at } : null;
  } catch { return null; }
}

/** What the last start is doing: still coming up, stuck or crashed (the admin sees why), or nothing worth waiting for (no lock, or an old one of a process that is gone). */
export function lockState(lock: { pid: number; at: number } | null, now = Date.now(), isAlive: (pid: number) => boolean = alive): "none" | "starting" | "stuck" | "crashed" {
  if (!lock) return "none";
  const young = now - lock.at < STARTING_WINDOW_MS;
  if (isAlive(lock.pid)) return young ? "starting" : "stuck";
  return young ? "crashed" : "none";
}

/** The last lines of the studio's log, for the admin's failure card. */
export function logTail(max = 1500): string {
  try {
    const f = here(".studio.log");
    if (!existsSync(/*turbopackIgnore: true*/ f)) return "";
    return readFileSync(/*turbopackIgnore: true*/ f, "utf8").slice(-max).replace(/\u001b\[[0-9;]*m/g, "").trim();
  } catch { return ""; }
}

/** Stops a start (and what it started). */
function stop(pid: number): void {
  try {
    if (process.platform === "win32") spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }).on("error", () => {}).unref();
    else process.kill(-pid, "SIGTERM");
  } catch { /* already gone */ }
}

function launch(): { ok: true } | { ok: false; reason: string } {
  if (!existsSync(/*turbopackIgnore: true*/ here("package.json"))) {
    return { ok: false, reason: "The studio is not installed: the open-higgsfield folder is missing. Clone it next to Cluvex (git clone https://github.com/TechBeme/open-higgsfield open-higgsfield)." };
  }
  try {
    const fd = openSync(here(".studio.log"), "a");
    const child = spawn(process.execPath, ["scripts/higgsfield.mjs"], { cwd: /*turbopackIgnore: true*/ process.cwd(), detached: true, windowsHide: true, stdio: ["ignore", fd, fd], env: process.env });
    closeSync(fd);
    child.on("error", () => {});
    child.unref();
    if (child.pid) writeFileSync(here(".studio.lock"), JSON.stringify({ pid: child.pid, at: Date.now() }));
    return { ok: true };
  } catch (e) { return { ok: false, reason: `Could not start the studio: ${e instanceof Error ? e.message : "unknown error"}` }; }
}

let warmedFor = "";

/** The studio compiles each page the first time it is asked for it (it runs in development mode), which made the first open take long. Ask once, in the background, as soon as it is up. */
function warm(url: string, env: NodeJS.ProcessEnv): void {
  if (warmedFor === url) return;
  warmedFor = url;
  const token = studioToken(env);
  if (!token) return;
  for (const p of ["/en", "/en/settings"]) {
    fetch(`${url}${STUDIO_BASE}${p}`, { headers: { "x-cluvex-studio-token": token }, cache: "no-store", signal: AbortSignal.timeout(120_000) }).then((r) => r.arrayBuffer()).catch(() => {});
  }
}

/** Is the studio up? When it is not and runs on this computer, starts it (once) and says it is starting. */
export async function ensureStudio(env: NodeJS.ProcessEnv = process.env, opts: { retry?: boolean } = {}): Promise<EnsureResult> {
  const studio = await checkStudio(env);
  if (studio.up) { warm(studio.url, env); return { state: "up", studio }; }
  const fail = (reason: string): EnsureResult => ({ state: "failed", studio, reason, log: logTail() });
  if (!studio.configured) return fail(studio.reason);
  if (!studio.local) return fail(studio.reason);
  if (env.AI_VIDEO_AUTOSTART === "0") return fail("The studio is not running, and starting it from Cluvex is turned off (AI_VIDEO_AUTOSTART=0).");
  const lock = readLock();
  const st = lockState(lock);
  if (!opts.retry) {
    if (st === "starting" && lock) return { state: "starting", studio, since: lock.at };
    if (st === "stuck") return fail("The studio is taking too long to start. See the log below, then press Retry.");
    if (st === "crashed") return fail("The studio stopped while starting. See the log below, then press Retry.");
  }
  if (opts.retry && lock && alive(lock.pid)) stop(lock.pid); // a start that hangs is stopped before the next one
  const r = launch();
  return r.ok ? { state: "starting", studio, since: Date.now() } : fail(r.reason);
}

/** The private token the studio was started with (kept in its folder by scripts/higgsfield.mjs). Null until the studio has been started once. CLUVEX_STUDIO_TOKEN overrides it, for a studio deployed elsewhere. */
export function studioToken(env: NodeJS.ProcessEnv = process.env): string | null {
  const fromEnv = (env.CLUVEX_STUDIO_TOKEN ?? "").trim();
  if (fromEnv) return fromEnv;
  try {
    const f = here(".cluvex-studio-token");
    if (!existsSync(/*turbopackIgnore: true*/ f)) return null;
    return readFileSync(/*turbopackIgnore: true*/ f, "utf8").trim() || null;
  } catch { return null; }
}
