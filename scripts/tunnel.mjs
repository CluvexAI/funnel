// Starts a Cloudflare quick tunnel to this app, so Google Meet, Zoom and Teams (through Recall) can reach it: they load the shared screen
// (slides, live demo) and send live transcript lines from the public internet. A quick tunnel gets a NEW address every time, so the address is
// written to .data/tunnel.json and the app picks it up by itself while this script runs. Nothing to edit in .env.local.
//
//   npm run tunnel                    (leave it running; Ctrl+C stops it and takes the address away)
//   CLOUDFLARED_PATH=...  PORT=3000   (optional)
//
// Everything this app serves is reachable through the address while it runs, so stop it when you are not in a meeting.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

const port = Number(process.env.PORT) || 3000;
const file = process.env.TUNNEL_FILE_PATH || join(process.cwd(), ".data", "tunnel.json");
const candidates = [
  process.env.CLOUDFLARED_PATH,
  join(homedir(), "Downloads", "cloudflared-windows-amd64.exe"),
  "C:\\Program Files (x86)\\cloudflared\\cloudflared.exe",
  "C:\\Program Files\\cloudflared\\cloudflared.exe",
].filter((p) => p && existsSync(p));
const exe = candidates[0] || "cloudflared"; // else whatever is on the PATH

const child = spawn(exe, ["tunnel", "--url", `http://localhost:${port}`, "--no-autoupdate"], { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
child.on("error", (e) => { console.error(`Could not start cloudflared (${exe}): ${e.message}\nInstall it from https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/ or set CLOUDFLARED_PATH.`); process.exit(1); });

let announced = false;
const onText = (chunk) => {
  const text = String(chunk);
  const m = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
  if (m && !announced) {
    announced = true;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ url: m[0], pid: process.pid, at: Date.now() }));
    console.log(`\nTunnel ready: ${m[0]}\nThe app uses it by itself for meetings. Leave this window open; Ctrl+C stops it.\n`);
  }
  if (/error|failed|unable/i.test(text) && !announced) process.stderr.write(text);
};
child.stdout.on("data", onText);
child.stderr.on("data", onText);

const stop = (code = 0) => { try { rmSync(file, { force: true }); } catch { /* already gone */ } try { child.kill(); } catch { /* already gone */ } process.exit(code); };
child.on("exit", (code) => { console.log(`The tunnel stopped (${code ?? "signal"}).`); stop(code ?? 0); });
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
