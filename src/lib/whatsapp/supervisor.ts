// WhatsApp Automation: starts wacrm by itself, the first time it is needed, on this computer only (same pattern as lib/ai-voice/supervisor.ts).
// A detached production server in WACRM_DIR (`npm run build` the first time, then `npm run start -- -p 3020`), one at a time (a lock file survives
// server reloads). It is NOT run with `next dev`: the dev server panics and hot-reloads, which made the framed page reload over and over.
// WACRM_MODE=dev opts back in to the dev server. WACRM_AUTOSTART=0 turns auto-start off.

import { spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { checkWacrm, wacrmDir, WACRM_PORT, type WacrmStatus } from "./wacrm";
import { lockState } from "@/lib/ai-voice/supervisor";

export type EnsureResult =
  | { state: "up"; status: WacrmStatus }
  | { state: "starting"; status: WacrmStatus; since: number }
  | { state: "failed"; status: WacrmStatus; reason: string; log: string };

const lockFile = (env: NodeJS.ProcessEnv) => path.join(/*turbopackIgnore: true*/ wacrmDir(env), ".cluvex-wacrm.lock");
const logFile = (env: NodeJS.ProcessEnv) => path.join(/*turbopackIgnore: true*/ wacrmDir(env), ".cluvex-wacrm.log");

function alive(pid: number): boolean { try { process.kill(pid, 0); return true; } catch { return false; } }

function readLock(env: NodeJS.ProcessEnv): { pid: number; at: number } | null {
  try {
    const f = lockFile(env);
    if (!existsSync(/*turbopackIgnore: true*/ f)) return null;
    const j = JSON.parse(readFileSync(/*turbopackIgnore: true*/ f, "utf8")) as { pid?: number; at?: number };
    return typeof j.pid === "number" && typeof j.at === "number" ? { pid: j.pid, at: j.at } : null;
  } catch { return null; }
}

export function logTail(env: NodeJS.ProcessEnv = process.env, max = 1500): string {
  try {
    const f = logFile(env);
    return existsSync(/*turbopackIgnore: true*/ f) ? readFileSync(/*turbopackIgnore: true*/ f, "utf8").slice(-max).replace(/\u001b\[[0-9;]*m/g, "").trim() : "";
  } catch { return ""; }
}

function stop(pid: number): void {
  try {
    if (process.platform === "win32") spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }).on("error", () => {}).unref();
    else process.kill(-pid, "SIGTERM");
  } catch { /* already gone */ }
}

function launch(env: NodeJS.ProcessEnv): { ok: true } | { ok: false; reason: string } {
  const dir = wacrmDir(env);
  if (!existsSync(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ dir, "package.json"))) return { ok: false, reason: `WhatsApp Automation is not installed: ${dir} has no package.json. Set WACRM_DIR to the wacrm folder.` };
  try {
    mkdirSync(dir, { recursive: true });
    const fd = openSync(logFile(env), "a");
    const win = process.platform === "win32";
    const dev = (env.WACRM_MODE ?? "").trim() === "dev";
    const built = existsSync(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ dir, ".next", "BUILD_ID"));
    const start = `npm run start -- -p ${WACRM_PORT}`;
    const cmd = dev ? `npm run dev -- -p ${WACRM_PORT}` : built ? start : `npm run build && ${start}`; // the first start builds (a few minutes, once)
    const child = spawn(cmd, { cwd: dir, detached: true, windowsHide: true, stdio: ["ignore", fd, fd], env: process.env, shell: true });
    closeSync(fd);
    child.on("error", () => {});
    child.unref();
    if (child.pid) writeFileSync(lockFile(env), JSON.stringify({ pid: child.pid, at: Date.now() }));
    return { ok: true };
  } catch (e) { return { ok: false, reason: `Could not start WhatsApp Automation: ${e instanceof Error ? e.message : "unknown error"}` }; }
}

/** Is wacrm up? When it is not and runs on this computer, starts it (once) and says it is starting. */
export async function ensureWacrm(env: NodeJS.ProcessEnv = process.env, opts: { retry?: boolean } = {}): Promise<EnsureResult> {
  const status = await checkWacrm(env);
  if (status.up) return { state: "up", status };
  const fail = (reason: string): EnsureResult => ({ state: "failed", status, reason, log: logTail(env) });
  if (!status.configured || !status.local) return fail(status.reason);
  if (env.WACRM_AUTOSTART === "0") return fail("WhatsApp Automation is not running, and starting it from Cluvex is turned off (WACRM_AUTOSTART=0).");
  const lock = readLock(env);
  const st = lockState(lock);
  if (!opts.retry) {
    if (st === "starting" && lock) return { state: "starting", status, since: lock.at };
    if (st === "stuck") return fail("WhatsApp Automation is taking too long to start. See the log below, then press Retry.");
    if (st === "crashed") return fail("WhatsApp Automation stopped while starting. See the log below, then press Retry.");
  }
  if (opts.retry && lock && alive(lock.pid)) stop(lock.pid);
  const r = launch(env);
  return r.ok ? { state: "starting", status, since: Date.now() } : fail(r.reason);
}
