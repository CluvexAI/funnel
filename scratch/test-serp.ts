import fs from "node:fs";
import path from "node:path";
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
} catch (e) {
  console.log("No .env.local", e);
}

import { serpProviders, fetchSerp } from "../src/lib/outreach/serp-provider";
import { brightConfig } from "../src/lib/outreach/brightdata";
import { decodoConfig } from "../src/lib/outreach/decodo";

console.log("serpProviders:", serpProviders());
console.log("brightConfig:", !!brightConfig());
console.log("decodoConfig:", !!decodoConfig());
console.log("GOOGLE_CSE:", !!process.env.GOOGLE_CSE_KEY, !!process.env.GOOGLE_CSE_CX);
console.log("DATAFORSEO:", !!process.env.DATAFORSEO_LOGIN);

async function run() {
  const query = 'site:linkedin.com/in/ (intitle:"head of marketing" OR intitle:Head) "Kolkata" "+91"';
  console.log("Running fetchSerp for:", query);
  const r = await fetchSerp(query, 0);
  console.log("Result:", r.ok, "Provider:", r.ok ? r.provider : "failed", "Count:", r.ok ? r.items.length : 0);
  if (r.ok) {
    console.log("Items:", JSON.stringify(r.items, null, 2));
  } else {
    console.log("Error:", r.error);
  }
}
run().catch(console.error);
