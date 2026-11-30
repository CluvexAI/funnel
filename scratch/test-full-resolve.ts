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

import { brightConfig, BD_API, itemsFrom } from "../src/lib/outreach/brightdata";
import { googleUrl } from "../src/lib/outreach/serp";

async function resolveGoto(url: string): Promise<string> {
  if (!/^https?:\/\/(www\.)?google\.[a-z.]+\/goto\?/i.test(url)) return url;
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(6000),
      headers: {
        "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      },
    });
    const loc = res.headers.get("location");
    if (loc && /linkedin\.com\//i.test(loc)) return loc;
    const text = await res.text();
    const m = /href=["'](https?:\/\/[^"']*linkedin\.com\/[^"']+)["']/i.exec(text);
    if (m && m[1]) return m[1];
  } catch (err) {
    console.error("Failed to resolve goto:", err);
  }
  return url;
}

async function run() {
  const cfg = brightConfig()!;
  const q = 'site:linkedin.com/in/ (intitle:"head of marketing" OR intitle:Head) "Kolkata" "+91"';
  const url = googleUrl(q, 0);

  const res = await fetch(`${BD_API}/request`, {
    method: "POST",
    headers: { authorization: `Bearer ${cfg.key}`, "content-type": "application/json" },
    body: JSON.stringify({ zone: cfg.zone, url: `${url}&brd_json=1`, format: "raw" }),
  });
  const json = await res.json();
  const rawItems = itemsFrom(json);
  console.log("Raw items count:", rawItems.length);

  const resolvedItems = await Promise.all(
    rawItems.map(async (item) => {
      const u = await resolveGoto(item.url);
      return { ...item, url: u };
    })
  );

  const linkedInItems = resolvedItems.filter((x) => /linkedin\.com\/(in|company)\//i.test(x.url));
  console.log("LinkedIn items count:", linkedInItems.length);
  console.log("All LinkedIn items:\n", JSON.stringify(linkedInItems, null, 2));
}

run().catch(console.error);
