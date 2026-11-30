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
import { googleUrl } from "../src/lib/outreach/serp";

async function run() {
  const cfg = brightConfig()!;
  const q = 'site:linkedin.com/in/ (intitle:"head of marketing" OR intitle:Head) "Kolkata" "+91"';
  const url = googleUrl(q, 0);
  const res = await fetch(`${BD_API}/request`, {
    method: "POST",
    headers: { authorization: `Bearer ${cfg.key}`, "content-type": "application/json" },
    body: JSON.stringify({ zone: cfg.zone, url: `${url}&brd_json=1`, format: "raw" }),
  });
  const text = await res.text();
  try {
    const json = JSON.parse(text);
    const organic = json.organic || [];
    for (let i = 0; i < organic.length; i++) {
      console.log(`--- ITEM ${i} ---`);
      console.log(JSON.stringify(organic[i], null, 2));
    }
  } catch (e) {
    console.log("Response text:", text);
  }
}
run();
