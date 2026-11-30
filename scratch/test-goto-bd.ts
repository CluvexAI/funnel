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

import { brightConfig, BD_API } from "../src/lib/outreach/brightdata";

async function run() {
  const cfg = brightConfig()!;
  const gotoUrl = "https://www.google.com/goto?url=CAEScQHEIkXXNPbhEqJ-tJPbKV7RRmpYj7Qov_QQr5F0dQnjf2wRZX253J-98Yd4f_95KyEFCqEmkAjD7EWxoqSGJpYKFDH7JLgF_M6Rp5fWlZ1B2Nth525oeiH-UWw6uDsTDBlCpxpZIGI3THwRr8SPldT3";
  console.log("Sending goto through Bright Data...");
  const res = await fetch(`${BD_API}/request`, {
    method: "POST",
    headers: { authorization: `Bearer ${cfg.key}`, "content-type": "application/json" },
    body: JSON.stringify({ zone: cfg.zone, url: gotoUrl, format: "raw" }),
  });
  console.log("Status:", res.status);
  console.log("Headers:", Object.fromEntries(res.headers.entries()));
  const text = await res.text();
  console.log("Text slice:", text.slice(0, 500));
}

run().catch(console.error);
