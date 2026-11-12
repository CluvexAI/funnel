// Records every colour the console actually renders, page by page, so a styling refactor can be proven to change nothing.
// For each route (and each tab on it) it collects the resolved colour properties of every element, normalises them
// (rgb / rgba / color(srgb) / hex all become r,g,b,a) and keeps a histogram: how many elements have which colour for which
// property. Compare two snapshots with `node scripts/theme/compare.mjs before.json after.json`.
//
//   node scripts/theme/snapshot.mjs out.json [baseUrl] [accent]
// Needs the dev server running. Set PLAYWRIGHT_EXE to use a specific Chromium build.

import { chromium } from "playwright";
import { writeFileSync } from "node:fs";

const [, , outFile = "theme-snapshot.json", base = "http://localhost:3000", accent = ""] = process.argv;

export const ROUTES = [
  "/", "/lead-magnets", "/pipeline", "/analytics", "/automation", "/calendar", "/inbox", "/tasks", "/contacts",
  "/ai-ads", "/reselling", "/client-portals", "/settings", "/courses", "/webinars", "/account",
  "/lead-finder", "/ai-audit", "/sales-pipeline", "/record-sale", "/digital-products", "/link-in-bio",
  "/lead-magnets/lm1/editor", "/lead-magnets/lm1/builder",
];

const PROPS = [
  "color", "backgroundColor", "borderTopColor", "borderRightColor", "borderBottomColor", "borderLeftColor", "outlineColor",
  "fill", "stroke", "stopColor", "textDecorationColor", "caretColor", "boxShadow", "textShadow", "backgroundImage", "filter",
];

/** Runs inside the page: returns { "<prop>=<normalised value>": count }. */
function collect(props) {
  const num = (s) => parseFloat(s);
  // Any colour syntax -> "r,g,b,a" (rgb rounded to 0-255, alpha to 2 decimals).
  const norm = (v) => v
    .replace(/color\(srgb\s+([\d.e+-]+)\s+([\d.e+-]+)\s+([\d.e+-]+)(?:\s*\/\s*([\d.e+-]+%?))?\)/g, (_, r, g, b, a) => {
      const alpha = a === undefined ? 1 : a.endsWith("%") ? num(a) / 100 : num(a);
      return `c(${Math.round(num(r) * 255)},${Math.round(num(g) * 255)},${Math.round(num(b) * 255)},${alpha.toFixed(2)})`;
    })
    .replace(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)/g, (_, r, g, b, a) => {
      const alpha = a === undefined ? 1 : a.endsWith("%") ? num(a) / 100 : num(a);
      return `c(${Math.round(num(r))},${Math.round(num(g))},${Math.round(num(b))},${alpha.toFixed(2)})`;
    });
  const hist = {};
  for (const el of document.querySelectorAll("body, body *")) {
    const cs = getComputedStyle(el);
    for (const p of props) {
      let v = cs[p];
      if (!v || v === "none" || v === "normal") continue;
      v = norm(v);
      if (v === "c(0,0,0,0.00)") continue; // transparent: nothing is drawn
      const key = `${p}=${v}`;
      hist[key] = (hist[key] || 0) + 1;
    }
  }
  return hist;
}

/** Wait until data has arrived: network quiet, no loading shimmer on screen, and the DOM has stopped changing. */
async function settle(page) {
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await page.waitForFunction(() => !document.querySelector('[class*="skeleton"], [class*="shimmer"], [aria-busy="true"]'), null, { timeout: 8000 }).catch(() => undefined);
  let last = -1;
  for (let i = 0; i < 12; i++) {
    const size = await page.evaluate(() => document.body.getElementsByTagName("*").length);
    if (size === last) break;
    last = size;
    await page.waitForTimeout(350);
  }
  await page.waitForTimeout(250);
}

const browser = await chromium.launch(process.env.PLAYWRIGHT_EXE ? { executablePath: process.env.PLAYWRIGHT_EXE } : {});
const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, reducedMotion: "reduce" });
const result = {};

for (const route of ROUTES) {
  const page = await ctx.newPage();
  // Freeze animations so a half-finished transition can't change a colour between two runs.
  await page.addInitScript(() => {
    const s = document.createElement("style");
    s.textContent = "*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}";
    document.addEventListener("DOMContentLoaded", () => document.head.appendChild(s));
  });
  try {
    await page.goto(base + route, { waitUntil: "networkidle", timeout: 150000 });
    if (accent) await page.evaluate((a) => document.documentElement.setAttribute("data-accent", a), accent);
    await settle(page);
    result[route] = { initial: await page.evaluate(collect, PROPS) };
    // Visit every tab on the page too (tabs hide whole screens of styled content).
    const tabs = page.locator('[role="tab"], .cat-tab');
    const n = Math.min(await tabs.count(), 14);
    for (let i = 0; i < n; i++) {
      try {
        const label = ((await tabs.nth(i).innerText({ timeout: 2000 })) || `tab${i}`).trim().split("\n")[0].slice(0, 40);
        await tabs.nth(i).click({ timeout: 2000 });
        await settle(page);
        result[route][`tab:${i}:${label}`] = await page.evaluate(collect, PROPS);
      } catch { /* a tab that cannot be clicked is skipped identically in both runs */ }
    }
  } catch (e) {
    result[route] = { error: String(e.message).slice(0, 120) };
  } finally {
    await page.close();
  }
  process.stdout.write(`${route} `);
}
await browser.close();
writeFileSync(outFile, JSON.stringify(result));
console.log(`\nsaved ${outFile}`);
