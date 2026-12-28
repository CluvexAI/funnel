// GMB Everywhere's "Find more" button (next to a business's categories on Google Maps) opens its Category Finder in a new tab, with the business's categories in the
// address. That page shows related categories and services, and only to a signed-in GMB Everywhere account. This opens the same page in the visible OpenMausBot browser,
// reads what it shows, and hands the lines to the report; when the browser is not signed in it says so instead. Server-only.

import type { BusinessInput } from "../analyze";
import { agentOpenProfile, liveState, liveStep, liveText, liveWithAppSession } from "./live-browser";

export const CATEGORY_FINDER = "https://app.gmbeverywhere.com/release7/category-tool/category-finder.html";
export type FindMoreStatus = "ok" | "login" | "empty" | "unavailable";
export interface FindMore { status: FindMoreStatus; url: string; categories: string[]; lines: string[]; at: number }

/** The address "Find more" opens for these categories (the extension passes them as a JSON list). */
export const categoryFinderUrl = (categories: string[]): string => `${CATEGORY_FINDER}?cat=${encodeURIComponent(JSON.stringify(categories.slice(0, 10)))}`;

/** Is this the Category Finder page itself (not Google Maps, not a redirect page)? */
export const isFinderPage = (url: string): boolean => /\/category-tool\/category-finder/i.test(url);

/** Is this the sign-up / login page GMB Everywhere shows to a browser that is not signed in? */
export function isLoginWall(url: string, text: string): boolean {
  return /signup-login|\/login\b/i.test(url) || (/welcome to gmb everywhere/i.test(text) && /\blogin\b/i.test(text) && /\bsign up\b/i.test(text) && text.length < 600);
}

const NOISE = /^(login|log in|sign up|sign in|menu|home|dashboard|upgrade|account|back|next|close|loading\.{0,3}|search|submit|copy|share|help|contact us|need some help\??.*|welcome to gmb everywhere|built with.*|©.*)$/i;
/** The lines of a page that say something: no menus or buttons, no repeats, no very short or very long lines. */
export function parseFindMore(text: string): string[] {
  const seen = new Set<string>(), out: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+/g, " ").trim();
    if (line.length < 3 || line.length > 240 || NOISE.test(line)) continue;
    const key = line.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(line);
    if (out.length >= 60) break;
  }
  return out;
}

export interface Deps {
  goto: (url: string) => Promise<{ ok: boolean; error?: string }>;
  text: () => Promise<{ ok: true; text: string; url: string } | { ok: false; error: string }>;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
}
const real = (): Deps => ({
  goto: (url) => liveStep({ action: "goto", value: url }),
  text: () => liveText(12_000),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  now: Date.now,
});

/** Opens the Category Finder for these categories and reads it: waits until the page stops changing (it fills in after loading), for up to `maxMs`. Never throws. */
export async function captureFindMore(categories: string[], d: Deps = real(), maxMs = 28_000): Promise<FindMore> {
  const url = categoryFinderUrl(categories);
  const at = d.now();
  const done = (status: FindMoreStatus, lines: string[] = []): FindMore => ({ status, url, categories, lines, at });
  try {
    const went = await d.goto(url);
    if (!went.ok) return done("unavailable");
    const t0 = d.now();
    let last = "", lastUrl = "", still = 0, reads = 0;
    while (d.now() - t0 < maxMs) {
      await d.sleep(2500);
      // A browser that is busy loading may not answer for a moment: that is not the end, only a read to try again.
      const r = await d.text();
      if (!r.ok) continue;
      reads++;
      // The same address and the same words as the last read: the page has settled (it fills in, and the login page appears after a redirect).
      still = r.url === lastUrl && r.text === last ? still + 1 : 0;
      last = r.text; lastUrl = r.url;
      if (isLoginWall(r.url, r.text) && still >= 1) return done("login");
      if (isFinderPage(r.url) && !isLoginWall(r.url, r.text) && r.text.length > 200 && still >= 2) { const lines = parseFindMore(r.text); return done(lines.length ? "ok" : "empty", lines); }
    }
    if (reads === 0) return done("unavailable");
    if (isLoginWall(lastUrl, last)) return done("login");
    // Never findings from some other page: only the Category Finder's own words count.
    const lines = isFinderPage(lastUrl) && last.length > 200 ? parseFindMore(last) : [];
    return done(lines.length ? "ok" : "empty", lines);
  } catch { return done("unavailable"); }
}

/**
 * For an audit: when the visible browser is open, reads what "Find more" shows for the business's categories, then takes the browser back to the business's profile.
 * undefined when the browser is not open or there are no categories (nothing is opened for this).
 */
export async function findMoreForAudit(biz: Pick<BusinessInput, "name" | "city" | "mapsUrl" | "placeId">, categories: string[], d: Deps = real()): Promise<FindMore | undefined> {
  const cats = categories.map((c) => c.trim()).filter(Boolean);
  if (!cats.length) return undefined;
  try {
    if (!(await liveState()).open) return undefined;
    const found = await liveWithAppSession(() => captureFindMore(cats, d)); // the agency's saved GMB Everywhere sign-in, for these seconds
    await agentOpenProfile(biz); // back to the profile being audited, so the person sees that again
    return found;
  } catch { return undefined; }
}
