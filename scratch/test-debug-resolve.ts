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

import { brightConfig, brightSerp } from "../src/lib/outreach/brightdata";
import { googleUrl } from "../src/lib/outreach/serp";

async function resolveGoto(url: string): Promise<{ resolved: string; status?: number; error?: string }> {
  if (!/^https?:\/\/(www\.)?google\.[a-z.]+\/goto\?/i.test(url)) return { resolved: url };
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
      headers: {
        "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      },
    });
    const loc = res.headers.get("location");
    if (loc) return { resolved: loc, status: res.status };
    const text = await res.text();
    const m = /href=["'](https?:\/\/[^"']*linkedin\.com\/[^"']+)["']/i.exec(text);
    if (m && m[1]) return { resolved: m[1], status: res.status };
    return { resolved: url, status: res.status, error: "No location or href found" };
  } catch (err: any) {
    return { resolved: url, error: err?.message };
  }
}

async function run() {
  const cfg = brightConfig()!;
  const q = 'site:linkedin.com/in/ (intitle:"head of marketing" OR intitle:Head) "Kolkata" "+91"';
  const url = googleUrl(q, 0);

  console.log("Calling brightSerp...");
  const serp = await brightSerp(cfg, { q, page: 0, url });
  if (!serp.ok) {
    console.error("brightSerp error:", serp.error);
    return;
  }
  console.log("brightSerp returned items:", serp.items.length);

  for (let i = 0; i < serp.items.length; i++) {
    const item = serp.items[i];
    const r = await resolveGoto(item.url);
    console.log(`[${i}] Title: "${item.title}"`);
    console.log(`    Orig: ${item.url.slice(0, 60)}...`);
    console.log(`    Res:  ${r.resolved}`);
    if (r.status) console.log(`    Status: ${r.status}`);
    if (r.error) console.log(`    Error: ${r.error}`);
  }
}

run().catch(console.error);
