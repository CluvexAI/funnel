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
  const items = itemsFrom(json);
  console.log("Total items:", items.length);

  const resolved = await Promise.all(
    items.map(async (item, idx) => {
      let finalUrl = item.url;
      if (/^https?:\/\/(www\.)?google\.[a-z.]+\/goto\?/i.test(item.url)) {
        try {
          const r = await fetch(item.url, {
            method: "HEAD", // or GET
            redirect: "manual",
            signal: AbortSignal.timeout(5000),
          });
          const loc = r.headers.get("location");
          if (loc) {
            finalUrl = loc;
          } else if (r.status === 405 || r.status === 403) {
            // Try GET if HEAD is rejected
            const r2 = await fetch(item.url, {
              method: "GET",
              redirect: "manual",
              signal: AbortSignal.timeout(5000),
            });
            const loc2 = r2.headers.get("location");
            if (loc2) finalUrl = loc2;
          }
        } catch (e) {
          console.error("Failed to resolve:", item.url, e);
        }
      }
      return { idx, title: item.title, originalUrl: item.url, finalUrl };
    })
  );

  console.log("Resolved items:\n", JSON.stringify(resolved, null, 2));
}

run().catch(console.error);
