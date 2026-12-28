// A company's own website from its name, for people (usually from LinkedIn) who have a company but no website saved. The email finder
// needs the website to build and check addresses. One Google search per company ("<company> official website"), counted against the same
// daily searches as the Prospects form. A result is accepted only when the address or the page title clearly names the company, because a
// wrong website would mean guessing addresses at a different business. Directories and social sites are never the answer.

import { cleanDomain } from "./model";
import { fetchSerp, googleUsage, serpProvider, type SerpFetch } from "./serp-provider";
import { mutate } from "./store";

const NOT_A_COMPANY_SITE = [
  "linkedin.com", "facebook.com", "instagram.com", "twitter.com", "x.com", "youtube.com", "wikipedia.org", "crunchbase.com", "glassdoor.com",
  "glassdoor.co.in", "indeed.com", "naukri.com", "ambitionbox.com", "zoominfo.com", "apollo.io", "rocketreach.co", "bloomberg.com", "justdial.com",
  "indiamart.com", "yelp.com", "pinterest.com", "medium.com", "quora.com", "reddit.com", "tiktok.com", "google.com", "mapquest.com", "dnb.com",
  "owler.com", "cbinsights.com", "pitchbook.com", "tracxn.com", "craft.co", "clutch.co", "goodfirms.co", "g2.com", "trustpilot.com", "mouthshut.com",
];

const letters = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]/g, "");
const SUFFIX = /\b(pvt|private|ltd|limited|llc|llp|inc|incorporated|corp|corporation|co|company|technologies|technology|solutions|services|systems|group|india)\b\.?/gi;

/** The words that identify a company, without legal endings: "Optym India Pvt. Ltd." -> "optym". */
export const coreName = (company: string): string => letters(company.replace(SUFFIX, " ").replace(/\s+/g, " ").trim()) || letters(company);

const hostOf = (url: string): string => {
  try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; }
};

const blocked = (host: string): boolean => NOT_A_COMPANY_SITE.some((d) => host === d || host.endsWith(`.${d}`));

/** Pick the company's own site from search results, or null when no result clearly belongs to it. Pure, so it can be tested. */
export function pickCompanySite(company: string, items: { title: string; snippet: string; url: string }[]): string | null {
  const core = coreName(company);
  if (core.length < 3) return null;
  for (const it of items) {
    const host = hostOf(it.url);
    if (!host || blocked(host)) continue;
    const domain = cleanDomain(host);
    if (!domain) continue;
    // The name is in the address (optym.com), or the page title starts with the name (Optym - Transportation software).
    const nameInHost = letters(host.split(".").slice(0, -1).join("")).includes(core);
    const nameInTitle = letters(it.title.split(/[|\-–—:]/)[0] ?? "").startsWith(core);
    if (nameInHost || nameInTitle) return domain;
  }
  return null;
}

const today = (now: number) => new Date(now).toISOString().slice(0, 10);
const countGoogle = (now: number) => mutate((db) => { db.googleSearch = db.googleSearch.day === today(now) ? { day: db.googleSearch.day, n: db.googleSearch.n + 1 } : { day: today(now), n: 1 }; });

export type SiteLookup = { site: string | null; searched: boolean; why: string };

/** Look a company's website up on Google. Never throws. `searched` is false when no search was made (not set up, or the daily limit is used). */
export async function findCompanySite(company: string, deps: { fetchSerp?: (q: string) => Promise<SerpFetch>; now?: number } = {}): Promise<SiteLookup> {
  const name = company.replace(/\s+/g, " ").trim().slice(0, 120);
  if (coreName(name).length < 3) return { site: null, searched: false, why: "No usable company name." };
  const now = deps.now ?? Date.now();
  if (!deps.fetchSerp) {
    if (!serpProvider()) return { site: null, searched: false, why: "Google search isn't set up on this server." };
    const u = googleUsage(now);
    if (u.used >= u.limit) return { site: null, searched: false, why: `Today's ${u.limit} Google searches are used.` };
  }
  try {
    const r = await (deps.fetchSerp ?? ((q: string) => fetchSerp(q, 0)))(`${name} official website`);
    if (!deps.fetchSerp) countGoogle(now);
    if (!r.ok) return { site: null, searched: true, why: r.error.slice(0, 160) };
    return { site: pickCompanySite(name, r.items), searched: true, why: "" };
  } catch (e) {
    return { site: null, searched: true, why: (e instanceof Error ? e.message : String(e)).slice(0, 160) };
  }
}
