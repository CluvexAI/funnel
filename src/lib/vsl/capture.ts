// VSL, Agent 2: takes the pictures of the real audit report that the video shows. It opens the public report in the server's own browser
// (/audit/<slug>?present=1, the presenter view), puts the outline on the one element the presenter is talking about and takes a screenshot of the screen.
// Server only. Needs Chrome, Edge or Playwright's Chromium on the server (the same requirement as the AI Meeting live demo).

import { isAnchor, ANCHOR_SCORE } from "./anchors";
import { H, W } from "./cards";

/** Anchor id to PNG. An anchor the page does not have is missing from the map (the caller falls back to the top of the report). */
export type Shooter = (anchors: string[]) => Promise<Map<string, Buffer>>;

/** Where the server reaches itself. VSL_RENDER_ORIGIN wins; else this server's own port. */
export function renderOrigin(env: Record<string, string | undefined> = process.env): string {
  const set = env.VSL_RENDER_ORIGIN?.trim();
  if (set) return set.replace(/\/+$/, "");
  return `http://localhost:${env.PORT?.trim() || "3000"}`;
}

export const reportUrl = (origin: string, slug: string): string => `${origin}/audit/${encodeURIComponent(slug)}?present=1`;

async function launch() {
  const pw = (await import(/* turbopackIgnore: true */ "playwright")) as typeof import("playwright");
  let last = "";
  for (const t of [{ channel: "chrome" }, { channel: "msedge" }, {}] as Record<string, unknown>[]) {
    try { return await pw.chromium.launch({ headless: true, args: ["--disable-dev-shm-usage", "--mute-audio", "--no-first-run"], ...t }); } catch (e) { last = e instanceof Error ? e.message.split("\n")[0] : String(e); }
  }
  throw new Error(`The video needs Chrome, Edge or Playwright's Chromium on the server to take pictures of the report, and none could be opened (${last}). Run "npx playwright install chromium" once on the server.`);
}

/** A shooter for one public audit. Opens the browser once, takes every picture, closes it. */
export function shooterFor(url: string): Shooter {
  return async (anchors) => {
    const out = new Map<string, Buffer>();
    const browser = await launch();
    try {
      const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, serviceWorkers: "block", locale: "en-IN" });
      const page = await ctx.newPage();
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 35_000 });
      await page.waitForSelector(`#${ANCHOR_SCORE}`, { timeout: 30_000 }).catch(() => { throw new Error("The public audit report did not load, so the video could not be made."); });
      await page.waitForTimeout(600); // fonts and the first paint
      for (const id of [...new Set(anchors)].filter(isAnchor)) {
        const shot = await page.evaluate((anchor) => {
          document.querySelectorAll("[data-vsl-focus]").forEach((e) => e.removeAttribute("data-vsl-focus"));
          const el = document.getElementById(anchor);
          if (!el) return false;
          el.setAttribute("data-vsl-focus", "1");
          el.scrollIntoView({ block: "center", behavior: "instant" as ScrollBehavior });
          return true;
        }, id);
        if (!shot) continue;
        await page.waitForTimeout(250);
        out.set(id, Buffer.from(await page.screenshot({ type: "png" })));
      }
      await ctx.close();
    } finally {
      await browser.close().catch(() => undefined);
    }
    return out;
  };
}
