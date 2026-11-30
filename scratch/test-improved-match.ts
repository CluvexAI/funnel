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
import { buildPerson } from "../src/lib/outreach/linkedin-db";
import { cleanFilters } from "../src/lib/outreach/search";

const STOP_WORDS = new Set(["of", "the", "in", "and", "&", "for", "at"]);
const has = (hay: string, needles: string[]) => !needles.length || needles.some((n) => {
  const words = n.toLowerCase().split(/\s+/).filter(Boolean);
  let at = 0;
  const h = hay.toLowerCase();
  let inOrder = true;
  for (const w of words) {
    const i = h.indexOf(w, at);
    if (i < 0) { inOrder = false; break; }
    at = i + w.length;
  }
  if (inOrder) return true;
  const sig = words.filter((w) => !STOP_WORDS.has(w));
  return sig.length >= 2 && sig.every((w) => h.includes(w));
});

const json = JSON.parse(fs.readFileSync("scratch/google.html", "utf8"));
const rawItems = json.organic;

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

let matches = 0;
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
  if (!parsed) continue;

  const missing = missingNeeds(parsed, sent.snippet, need);
  if (missing.length > 0) continue;

  const loc = withPlace(parsed.location, need.location, `${sent.title} ${sent.snippet}`);
  parsed.location = loc;

  const rec = buildPerson(parsed as any, Date.now());
  if (!rec) continue;

  const titleMatch = has(rec.title, filters.jobTitles) || has(rec.headline, filters.jobTitles);
  const locMatch = has(rec.location, filters.locations);
  const levelMatch = !filters.levels.length || filters.levels.includes(rec.managementLevel);

  const matched = titleMatch && locMatch && levelMatch;
  if (matched) matches++;
  console.log(`[${i}] Rec: "${rec.firstName} ${rec.lastName}", Title: "${rec.title}", Loc: "${rec.location}" -> MATCH: ${matched}`);
}
console.log(`\nTotal matches: ${matches}`);
