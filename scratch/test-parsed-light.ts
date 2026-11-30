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

  console.log("Testing parsed_light...");
  const res = await fetch(`${BD_API}/request`, {
    method: "POST",
    headers: { authorization: `Bearer ${cfg.key}`, "content-type": "application/json" },
    body: JSON.stringify({ zone: cfg.zone, url, format: "raw", data_format: "parsed_light" }),
  });
  console.log("Status:", res.status);
  const text = await res.text();
  try {
    const json = JSON.parse(text);
    console.log("JSON parsed successfully.");
    const organic = json.organic || json.results?.organic || [];
    console.log("Organic count:", organic.length);
    if (organic.length > 0) {
      console.log("First 3 items:", organic.slice(0, 3).map((x: any) => ({ link: x.link || x.url, title: x.title })));
    }
  } catch (e) {
    console.log("Not JSON, snippet:", text.slice(0, 200));
  }
}

run().catch(console.error);
