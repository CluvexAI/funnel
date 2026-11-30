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

import { googleFind } from "../src/lib/outreach/google-find";
import { cleanFilters } from "../src/lib/outreach/search";
import { repo } from "../src/lib/outreach/linkedin-db";

async function run() {
  const f = cleanFilters({
    jobTitles: ["head of marketing"],
    levels: ["Head"],
    locations: ["Kolkata"],
    phoneCode: "+91",
  });

  const meter: Parameters<typeof googleFind>[3] = async (fn) => {
    try {
      return { ok: true, value: await fn() };
    } catch (e: any) {
      return { ok: false, status: 500, error: e?.message || "error" };
    }
  };

  console.log("Running googleFind...");
  const res = await googleFind(
    f,
    0,
    false,
    meter,
    {},
    ""
  );
  console.log("googleFind result:", JSON.stringify(res, null, 2));

  // Now search the database with the same filters
  const r = await repo();
  console.log("Active repo backend:", r.backend);
  const searchResult = await r.search("person", f, 0, 50);
  console.log(`Database search returned: ${searchResult.total} people.`);
  for (const row of searchResult.rows) {
    console.log(` - ${row.firstName} ${row.lastName}: "${row.title}" (${row.location}) -> ${row.url}`);
  }
}

run().catch(console.error);
