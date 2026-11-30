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

async function test(name: string, body: any) {
  const cfg = brightConfig()!;
  console.log(`\nTesting ${name}...`);
  try {
    const res = await fetch(`${BD_API}/request`, {
      method: "POST",
      headers: { authorization: `Bearer ${cfg.key}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    console.log("Status:", res.status);
    const text = await res.text();
    try {
      const j = JSON.parse(text);
      const org = j.organic || j.results?.organic || [];
      console.log("Organic count:", org.length);
      if (org.length > 0) {
        const links = org.map((x: any) => x.link || x.url);
        console.log("Sample links:", links.slice(0, 4));
        const gotoCount = links.filter((l: string) => /goto\?/i.test(l)).length;
        const liCount = links.filter((l: string) => /linkedin\.com\//i.test(l)).length;
        console.log(`Total: ${org.length}, Goto: ${gotoCount}, Direct LinkedIn: ${liCount}`);
      }
    } catch {
      console.log("Not JSON, slice:", text.slice(0, 150));
    }
  } catch (err: any) {
    console.error("Error:", err.message);
  }
}

async function run() {
  const cfg = brightConfig()!;
  const q = encodeURIComponent('site:linkedin.com/in/ (intitle:"head of marketing" OR intitle:Head) "Kolkata" "+91"');
  const base = `https://www.google.com/search?q=${q}&num=10&gl=in&hl=en`;

  await test("brd_json=1 alone", { zone: cfg.zone, url: `${base}&brd_json=1`, format: "raw" });
  await test("brd_json=html", { zone: cfg.zone, url: `${base}&brd_json=html`, format: "raw" });
  await test("without brd_json (raw html check)", { zone: cfg.zone, url: base, format: "raw" });
}

run();
