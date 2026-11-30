import fs from "node:fs";
try {
  const env = fs.readFileSync(".env.local", "utf8");
  for (const line of env.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const idx = trimmed.indexOf("=");
    if (idx > 0) process.env[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim();
  }
} catch (e) {}

import { decodoConfig, decodoSerp } from "../src/lib/outreach/decodo";

async function run() {
  const cfg = decodoConfig();
  console.log("Decodo config exists:", !!cfg);
  if (!cfg) return;
  const q = 'site:linkedin.com/in/ (intitle:"head of marketing" OR intitle:Head) "Kolkata" "+91"';
  const r = await decodoSerp(cfg, { q, page: 0 });
  console.log("Decodo result:", r);
}

run().catch(console.error);
