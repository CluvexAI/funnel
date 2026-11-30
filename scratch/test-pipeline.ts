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

import { parseSerpResult, needFrom, missingNeeds, withPlace } from "../src/lib/outreach/serp";
import { buildPerson, matchRecord, type LiRecord } from "../src/lib/outreach/linkedin-db";
import { cleanFilters } from "../src/lib/outreach/search";

const json = JSON.parse(fs.readFileSync("scratch/google.html", "utf8"));
const rawItems = json.organic;

// Resolved URLs map from our previous test
const resolvedMap: Record<number, string> = {
  0: "https://in.linkedin.com/in/prassun-majumdar-30552952",
  1: "https://in.linkedin.com/in/jishnu-mukherjee-51582a216?trk=people-guest_people_search-card",
  2: "https://in.linkedin.com/in/pradip-chakraborty-0724a42a",
  3: "https://in.linkedin.com/in/sudhirmakkar",
  4: "https://in.linkedin.com/in/ranjeet-tiwari-125799235",
  5: "https://in.linkedin.com/in/shikhamazumdar",
  6: "https://in.linkedin.com/in/karishmasharmamarketing",
  7: "https://in.linkedin.com/in/joydeep-bhattacharya-1a708656",
  8: "https://in.linkedin.com/in/sanjay-basu-b503824b",
  9: "https://in.linkedin.com/in/kiranbhambhani",
};

const filters = cleanFilters({
  jobTitles: ["head of marketing"],
  levels: ["Head"],
  locations: ["Kolkata"],
  phoneCode: "+91",
});

const need = { ...needFrom({ location: filters.locations.join(", ") }), email: [], phone: [] };

console.log("Need:", JSON.stringify(need));
console.log("Filters:", JSON.stringify(filters));

for (let i = 0; i < rawItems.length; i++) {
  const item = rawItems[i];
  const url = resolvedMap[i] || item.link;
  const sent = {
    kind: "serp" as const,
    title: item.title,
    snippet: item.description,
    url,
    need,
    dial: "+91",
  };

  const parsed = parseSerpResult(sent);
  if (!parsed) {
    console.log(`[${i}] parseSerpResult returned null! Title: ${item.title}`);
    continue;
  }

  const missing = missingNeeds(parsed, sent.snippet, need);
  if (missing.length > 0) {
    console.log(`[${i}] Filtered out by missingNeeds (${missing.join(", ")}): ${item.title}`);
    console.log(`    Location parsed: "${parsed.location}", snippet: "${sent.snippet}"`);
    continue;
  }

  const loc = withPlace(parsed.location, need.location, `${sent.title} ${sent.snippet}`);
  parsed.location = loc;

  const rec = buildPerson(parsed as any, Date.now());
  if (!rec) {
    console.log(`[${i}] buildPerson returned null!`);
    continue;
  }

  const matched = matchRecord(rec, filters, "person");
  console.log(`[${i}] Rec: Name="${rec.firstName} ${rec.lastName}", Title="${rec.title}", Level="${rec.managementLevel}", Loc="${rec.location}" -> MATCHES DB FILTER: ${matched}`);
}
