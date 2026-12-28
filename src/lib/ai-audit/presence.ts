// AI Audit: a business's online presence read from its own homepage — which social networks it links and which advertising tags
// are installed (Meta pixel, Google Ads, TikTok…). Used to put the audited business next to each rival with facts instead of
// repeating the same score bars. Pure (no network) so the browser bundle can import it; the fetching half is presence-fetch.ts. An ad tag shows ads are set up to be measured, not that they are running today; the report says so.

import { socialProfilesFrom, networkLabel, type SocialNetwork } from "./social";

export interface Presence {
  /** Network names, e.g. "Instagram". */
  social: string[];
  /** Ad platforms whose tag or pixel is on the site. */
  adTags: string[];
  analytics: boolean;
  whatsapp: boolean;
  /** False when the homepage could not be read at all. */
  read: boolean;
}

const AD_TAGS: [string, RegExp][] = [
  ["Meta (Facebook / Instagram) pixel", /connect\.facebook\.net\/[^"']*fbevents|\bfbq\s*\(/i],
  ["Google Ads", /googleadservices\.com|googleads\.g\.doubleclick|(?:id=|['"])AW-\d{6,}/i],
  ["TikTok pixel", /analytics\.tiktok\.com|\bttq\.(?:load|track|page)/i],
  ["LinkedIn Insight tag", /snap\.licdn\.com|_linkedin_partner_id/i],
  ["Pinterest tag", /s\.pinimg\.com\/ct\/core|pintrk\s*\(/i],
  ["Snapchat pixel", /sc-static\.net\/scevent|snaptr\s*\(/i],
];

export function presenceOf(html: string, baseUrl: string): Presence {
  const hrefs = [...html.matchAll(/href\s*=\s*["']([^"'#][^"']*)["']/gi)].map((m) => { try { return new URL(m[1], baseUrl).toString(); } catch { return ""; } }).filter(Boolean);
  const nets = new Set<SocialNetwork>(socialProfilesFrom(hrefs).map((p) => p.network));
  return {
    social: [...nets].map(networkLabel),
    adTags: AD_TAGS.filter(([, re]) => re.test(html)).map(([n]) => n),
    analytics: /googletagmanager\.com|google-analytics\.com|gtag\(|plausible\.io|clarity\.ms/i.test(html),
    whatsapp: hrefs.some((h) => /wa\.me|api\.whatsapp\.com|whatsapp:\/\//i.test(h)),
    read: true,
  };
}
