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

  console.log("Fetching raw Google HTML from Bright Data...");
  const res = await fetch(`${BD_API}/request`, {
    method: "POST",
    headers: { authorization: `Bearer ${cfg.key}`, "content-type": "application/json" },
    body: JSON.stringify({ zone: cfg.zone, url, format: "raw" }),
  });
  console.log("Status:", res.status);
  const html = await res.text();
  console.log("HTML length:", html.length);
  fs.writeFileSync("scratch/google.html", html);

  const re = /href=["'](https?:\/\/[a-z.]*linkedin\.com\/in\/[^"'#?]+)/gi;
  let match;
  const links = new Set<string>();
  while ((match = re.exec(html)) !== null) {
    links.add(match[1]);
  }
  console.log("LinkedIn profile links found in raw HTML:", links.size);
  console.log("Links:", [...links].slice(0, 10));

  const gotoRe = /href=["'](\/goto\?[^"']+|https?:\/\/[^"']*google\.[^"']*\/goto\?[^"']+)/gi;
  const gotos = new Set<string>();
  while ((match = gotoRe.exec(html)) !== null) {
    gotos.add(match[1]);
  }
  console.log("Goto links found in raw HTML:", gotos.size);
}

run().catch(console.error);
