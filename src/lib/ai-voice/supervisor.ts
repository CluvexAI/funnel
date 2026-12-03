// AI Voice Assistant: starts Dograh (API + UI) by itself, the first time it is needed, on this computer only.
// Mirrors lib/ai-video/supervisor.ts: detached processes, a lock file that survives server reloads, one start at a time.
// DOGRAH_DIR points at the dograh-voice-agent folder (default: ../dograh-voice-agent). DOGRAH_AUTOSTART=0 turns auto-start off.

import { execFile, spawn } from "node:child_process";
import net from "node:net";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { API_PORT, UI_PORT, checkDograh, type DograhStatus } from "./dograh";

const STARTING_WINDOW_MS = 12 * 60_000;

export type EnsureResult =
  | { state: "up"; status: DograhStatus }
  | { state: "starting"; status: DograhStatus; since: number }
  | { state: "failed"; status: DograhStatus; reason: string; log: string };

export const dograhDir = (env: NodeJS.ProcessEnv = process.env): string =>
  path.resolve(/*turbopackIgnore: true*/ (env.DOGRAH_DIR ?? "").trim() || path.join(/*turbopackIgnore: true*/ process.cwd(), "..", "dograh-voice-agent"));

const lockFile = (env: NodeJS.ProcessEnv) => path.join(/*turbopackIgnore: true*/ dograhDir(env), "run", ".cluvex-voice.lock");
const logFile = (env: NodeJS.ProcessEnv) => path.join(/*turbopackIgnore: true*/ dograhDir(env), "logs", "cluvex-voice.log");

function alive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

export function readLock(env: NodeJS.ProcessEnv = process.env): { pid: number; at: number } | null {
  try {
    const f = lockFile(env);
    if (!existsSync(/*turbopackIgnore: true*/ f)) return null;
    const j = JSON.parse(readFileSync(/*turbopackIgnore: true*/ f, "utf8")) as { pid?: number; at?: number };
    return typeof j.pid === "number" && typeof j.at === "number" ? { pid: j.pid, at: j.at } : null;
  } catch { return null; }
}

export function lockState(lock: { pid: number; at: number } | null, now = Date.now(), isAlive: (pid: number) => boolean = alive): "none" | "starting" | "stuck" | "crashed" {
  if (!lock) return "none";
  const young = now - lock.at < STARTING_WINDOW_MS;
  if (isAlive(lock.pid)) return young ? "starting" : "stuck";
  return young ? "crashed" : "none";
}

/** Windows prints this when a .cmd wrapper is killed. It says nothing about why, so it is never shown. */
const NOISE = /^\s*(\^C)?\s*Terminate batch job \(Y\/N\)\?\s*$/i;

const tailOf = (f: string, max: number): string => {
  try {
    if (!existsSync(/*turbopackIgnore: true*/ f)) return "";
    return readFileSync(/*turbopackIgnore: true*/ f, "utf8").slice(-max).replace(/\u001b\[[0-9;]*m/g, "").split(/\r?\n/).filter((l) => !NOISE.test(l)).join("\n").trim();
  } catch { return ""; }
};

/** The end of the start log, then of the API's own log (logs/latest/uvicorn.log), where the real error is. */
export function logTail(env: NodeJS.ProcessEnv = process.env, max = 1500): string {
  const start = tailOf(logFile(env), max);
  // Only a recent API log: an old one is from an earlier run and would point at a problem that is already gone.
  const apiFile = path.join(/*turbopackIgnore: true*/ dograhDir(env), "logs", "latest", "uvicorn.log");
  let fresh = false;
  try { fresh = Date.now() - statSync(/*turbopackIgnore: true*/ apiFile).mtimeMs < 15 * 60_000; } catch { /* no log */ }
  const api = fresh ? tailOf(apiFile, max) : "";
  return [start, api ? `API log:\n${api}` : ""].filter(Boolean).join("\n\n").slice(-max * 2);
}

/** Is the Docker engine answering (the API needs its Postgres, Redis and MinIO containers)? Checks the engine's socket; never throws. */
export function dockerUp(timeoutMs = 1500): Promise<boolean> {
  const sock = process.platform === "win32" ? "//./pipe/dockerDesktopLinuxEngine" : "/var/run/docker.sock";
  return new Promise((resolve) => {
    const c = net.connect(sock);
    const end = (ok: boolean) => { c.destroy(); resolve(ok); };
    c.setTimeout(timeoutMs, () => end(false));
    c.once("connect", () => end(true));
    c.once("error", () => end(false));
  });
}

function stop(pid: number): void {
  try {
    if (process.platform === "win32") spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }).on("error", () => {}).unref();
    else process.kill(-pid, "SIGTERM");
  } catch { /* already gone */ }
}

export type Runner = (file: string, args: string[], opts: { cwd: string; timeout: number }) => Promise<{ ok: true } | { ok: false; error: string; timedOut: boolean }>;
const run: Runner = (file, args, opts) => new Promise((resolve) => {
  execFile(file, args, { ...opts, windowsHide: true }, (err, _out, stderr) => {
    if (!err) return resolve({ ok: true });
    const e = err as NodeJS.ErrnoException & { killed?: boolean };
    const text = String(stderr || e.message || "").replace(/\u001b\[[0-9;]*m/g, "").trim();
    resolve({ ok: false, timedOut: !!e.killed, error: text.split(/\r?\n/).slice(-3).join(" ").slice(0, 300) });
  });
});

/**
 * Starts the voice assistant's database, queue and storage (Dograh's docker-compose-local.yaml: postgres, redis, minio). They have no restart policy, so
 * after Docker Desktop was closed and opened again they are stopped, and the API cannot start without them. `up -d` is safe to repeat: containers that
 * are already running are left alone. Does nothing (and succeeds) when the compose file isn't there.
 */
export async function startInfra(env: NodeJS.ProcessEnv = process.env, exec: Runner = run): Promise<{ ok: true } | { ok: false; reason: string }> {
  const dir = dograhDir(env);
  const file = path.join(/*turbopackIgnore: true*/ dir, "docker-compose-local.yaml");
  if (!existsSync(/*turbopackIgnore: true*/ file)) return { ok: true };
  const r = await exec("docker", ["compose", "-f", file, "up", "-d", "postgres", "redis", "minio"], { cwd: dir, timeout: 180_000 });
  if (r.ok) return { ok: true };
  return { ok: false, reason: r.timedOut
    ? "Docker is still getting the voice assistant's database, queue and storage ready (the first time downloads them). Wait a minute, then press Retry."
    : `The voice assistant's database, queue and storage could not be started in Docker${r.error ? `: ${r.error}` : "."}` };
}

function launch(status: DograhStatus, env: NodeJS.ProcessEnv): { ok: true } | { ok: false; reason: string } {
  const dir = dograhDir(env);
  if (!existsSync(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ dir, "ui", "package.json"))) {
    return { ok: false, reason: `The voice assistant is not installed: ${dir} has no ui folder. Set DOGRAH_DIR to the dograh-voice-agent folder.` };
  }
  try {
    mkdirSync(path.dirname(logFile(env)), { recursive: true });
    mkdirSync(path.dirname(lockFile(env)), { recursive: true });
    const fd = openSync(logFile(env), "a");
    const win = process.platform === "win32";
    const opts = { detached: true, windowsHide: true, stdio: ["ignore", fd, fd] as ["ignore", number, number], env: process.env };
    let first = 0;
    // The API (with its database and queue worker): Dograh's own dev script. Docker (postgres, redis, minio) must already be up.
    if (!status.apiUp) {
      const child = win
        ? spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(/*turbopackIgnore: true*/ dir, "scripts", "start_services_dev.ps1")], { ...opts, cwd: dir })
        : spawn("bash", [path.join(/*turbopackIgnore: true*/ dir, "scripts", "start_services_dev.sh")], { ...opts, cwd: dir });
      child.on("error", () => {});
      child.unref();
      first = child.pid ?? 0;
    }
    if (!status.uiUp) {
      // Next is run directly: the npm.cmd wrapper is what asks "Terminate batch job (Y/N)?" when it is stopped.
      const uiDir = path.join(/*turbopackIgnore: true*/ dir, "ui");
      const nextBin = path.join(/*turbopackIgnore: true*/ uiDir, "node_modules", "next", "dist", "bin", "next");
      const child = existsSync(/*turbopackIgnore: true*/ nextBin)
        ? spawn(process.execPath, [nextBin, "dev", "-p", String(UI_PORT)], { ...opts, cwd: uiDir })
        : spawn(win ? "npm.cmd" : "npm", ["run", "dev", "--", "-p", String(UI_PORT)], { ...opts, cwd: uiDir, shell: win });
      child.on("error", () => {});
      child.unref();
      first = child.pid ?? first;
    }
    closeSync(fd);
    if (first) writeFileSync(lockFile(env), JSON.stringify({ pid: first, at: Date.now(), api: API_PORT, ui: UI_PORT }));
    return { ok: true };
  } catch (e) { return { ok: false, reason: `Could not start the voice assistant: ${e instanceof Error ? e.message : "unknown error"}` }; }
}

/** Is Dograh up? When it is not and runs on this computer, starts it (once) and says it is starting. */
export async function ensureDograh(env: NodeJS.ProcessEnv = process.env, opts: { retry?: boolean } = {}): Promise<EnsureResult> {
  const status = await checkDograh(env);
  if (status.up) return { state: "up", status };
  const fail = (reason: string): EnsureResult => ({ state: "failed", status, reason, log: logTail(env) });
  if (!status.configured || !status.local) return fail(status.reason);
  if (env.DOGRAH_AUTOSTART === "0") return fail("The voice assistant is not running, and starting it from Cluvex is turned off (DOGRAH_AUTOSTART=0).");
  const lock = readLock(env);
  const st = lockState(lock);
  if (!opts.retry) {
    if (st === "starting" && lock) return { state: "starting", status, since: lock.at };
    if (st === "stuck") return fail("The voice assistant is taking too long to start. See the log below, then press Retry.");
    if (st === "crashed") return fail("The voice assistant stopped while starting. See the log below, then press Retry.");
  }
  if (!status.apiUp && env.DOGRAH_DOCKER_CHECK !== "0" && !(await dockerUp())) {
    return fail("Docker is not running. The voice assistant's database, queue and storage run in Docker. Open Docker Desktop, wait until it says it is running, then press Retry.");
  }
  if (!status.apiUp && env.DOGRAH_DOCKER_CHECK !== "0") {
    const infra = await startInfra(env);
    if (!infra.ok) return fail(infra.reason);
  }
  if (opts.retry && lock && alive(lock.pid)) stop(lock.pid);
  const r = launch(status, env);
  return r.ok ? { state: "starting", status, since: Date.now() } : fail(r.reason);
}
