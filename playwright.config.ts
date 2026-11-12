import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { defineConfig } from "@playwright/test";

// Reuse a Chromium that is already on this machine instead of downloading one that matches
// this Playwright version: E2E_CHROMIUM_PATH wins, else the newest full Chromium under the
// Playwright browsers folder (Windows). In CI nothing is found and `playwright install` is used.
function existingChromium(): string | undefined {
  if (process.env.E2E_CHROMIUM_PATH) return process.env.E2E_CHROMIUM_PATH;
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH || (process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "ms-playwright") : "");
  if (!root || !existsSync(root)) return undefined;
  const dirs = readdirSync(root).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => Number(b.split("-")[1]) - Number(a.split("-")[1]));
  for (const d of dirs) {
    const exe = path.join(root, d, "chrome-win64", "chrome.exe");
    if (existsSync(exe)) return exe;
  }
  return undefined;
}
const chromium = existingChromium();

// Parity e2e: Before / During / After for every create-flow category.
// The web server is a PRODUCTION build served from its own folder (.next-e2e) with
// ISOLATED data files (.data/e2e/*) — it never touches a running `next dev` or the
// real .data/client-portals-store.json.

const PORT = Number(process.env.E2E_PORT ?? 3100);
const baseURL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: "./e2e",
  testMatch: /.*\.spec\.ts/,
  globalSetup: "./e2e/global-setup.ts",
  timeout: 240_000,
  workers: 1, // one shared server + store: tests reset it themselves
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  // Visual baselines per category (and per viewport project) live under e2e/__screenshots__.
  snapshotPathTemplate: "{testDir}/__screenshots__/{projectName}/{arg}{ext}",
  expect: {
    // Fail on a diff above 2 %.
    toHaveScreenshot: { maxDiffPixelRatio: 0.02, animations: "disabled", caret: "hide" },
  },
  use: {
    baseURL,
    colorScheme: "dark",
    reducedMotion: "reduce",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: chromium ? { executablePath: chromium } : {},
  },
  projects: [
    // The reference portal (Kaltivater Groups) runs first and saves the panel signature every new portal is compared against.
    { name: "reference", testMatch: /client-portals-reference\.spec\.ts/, use: { viewport: { width: 1366, height: 768 } } },
    { name: "desktop", testIgnore: /client-portals-reference\.spec\.ts/, dependencies: ["reference"], use: { viewport: { width: 1366, height: 768 } } },
    { name: "mobile", testIgnore: /client-portals-reference\.spec\.ts/, dependencies: ["reference"], use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 } },
  ],
  webServer: {
    command: "node e2e/serve.mjs",
    url: `${baseURL}/api/client-portals/categories`,
    timeout: 15 * 60_000,
    reuseExistingServer: false,
    stdout: "pipe",
    env: {
      PORT: String(PORT),
      NEXT_DIST_DIR: ".next-e2e",
      E2E_TEST_MODE: "1",
      // Hold the real AI-catalogue and live-probe stages open long enough to observe them.
      E2E_STAGE_DELAY_MS: process.env.E2E_STAGE_DELAY_MS ?? "1800",
      PORTALS_STORE_PATH: ".data/e2e/client-portals-store.json",
      CONTENT_STUDIO_STORE_PATH: ".data/e2e/content-studio-store.json",
      // The e2e store must be deterministic: no external AI, no plan limit.
      ANTHROPIC_API_KEY: "",
      CLIENT_PORTALS_PLAN_LIMIT: "",
    },
  },
});
