// npm run engine:start | engine:stop | engine:status — runs the Google Maps Scraper Kit engine (needs Python 3.9+ and Chrome).
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

const action = process.argv[2] ?? "status";
const script = "google-maps-scraper-kit/scripts/engine.py";
if (!existsSync(script)) { console.error(`${script} not found.`); process.exit(1); }
if (!["start", "stop", "status", "restart"].includes(action)) { console.error("Use: start | stop | status | restart"); process.exit(1); }

for (const py of process.platform === "win32" ? ["py", "python", "python3"] : ["python3", "python"]) {
  const r = spawnSync(py, [script, action], { stdio: "inherit" });
  if (!r.error) process.exit(r.status ?? 0);
}
console.error("Python 3.9+ was not found. Install it from https://www.python.org/downloads (tick 'Add python.exe to PATH').");
process.exit(1);
