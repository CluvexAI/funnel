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

import { dataForSeoAuth } from "../src/lib/outreach/serp-provider";

async function run() {
  const auth = dataForSeoAuth(process.env);
  console.log("DataForSEO Auth present:", !!auth);
  const q = 'site:linkedin.com/in/ (intitle:"head of marketing" OR intitle:Head) "Kolkata" "+91"';
  const p = 0;
  const depth = (p + 1) * 10;

  console.log("Calling DataForSEO SERP API...");
  // Test with location_code 2356 (India) as well as 2840 (US)
  for (const locCode of [2356, 2840]) {
    console.log(`\nTesting DataForSEO with location_code=${locCode}...`);
    const res = await fetch("https://api.dataforseo.com/v3/serp/google/organic/live/regular", {
      method: "POST",
      headers: { authorization: `Basic ${auth}`, "content-type": "application/json" },
      body: JSON.stringify([{ keyword: q, language_code: "en", location_code: locCode, depth }]),
      signal: AbortSignal.timeout(40_000),
    });
    console.log("Status:", res.status);
    const j = await res.json();
    const task = j.tasks?.[0];
    console.log("Task status_code:", task?.status_code, "status_message:", task?.status_message);
    const organic = (task?.result?.[0]?.items ?? []).filter((x: any) => x.type === "organic" && x.url);
    console.log("Organic count:", organic.length);
    if (organic.length > 0) {
      console.log("First 3 items:\n", JSON.stringify(organic.slice(0, 3).map((x: any) => ({ title: x.title, url: x.url })), null, 2));
    }
  }
}

run().catch(console.error);
