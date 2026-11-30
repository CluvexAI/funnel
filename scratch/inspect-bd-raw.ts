import fs from "node:fs";
try {
  const env = fs.readFileSync(".env.local", "utf8");
  for (const line of env.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const idx = trimmed.indexOf("=");
    if (idx > 0) {
      const k = trimmed.slice(0, idx).trim();
      const v = trimmed.slice(idx + 1).trim();
      process.env[k] = v;
    }
  }
} catch (e) {}

import { brightConfig, DEFAULT_ZONE, BD_API } from "../src/lib/outreach/brightdata";
import { googleUrl } from "../src/lib/outreach/serp";

async function run() {
  const cfg = brightConfig()!;
  const q = 'site:linkedin.com/in/ (intitle:"head of marketing" OR intitle:Head) "Kolkata" "+91"';
  const url = googleUrl(q, 0);
  console.log("Fetching raw Bright Data SERP for URL:", url);

  const res = await fetch(`${BD_API}/request`, {
    method: "POST",
    headers: { authorization: `Bearer ${cfg.key}`, "content-type": "application/json" },
    body: JSON.stringify({ zone: cfg.zone, url: `${url}&brd_json=1`, format: "raw" }),
  });
  console.log("Status:", res.status);
  const text = await res.text();
  try {
    const json = JSON.parse(text);
    console.log("Keys in json:", Object.keys(json));
    const organic = json.organic || json.results?.organic || [];
    console.log("Organic count:", organic.length);
    console.log("First 3 raw organic items:\n", JSON.stringify(organic.slice(0, 3), null, 2));
  } catch (err) {
    console.log("Not JSON, snippet:", text.slice(0, 300));
  }
}

run().catch(console.error);
