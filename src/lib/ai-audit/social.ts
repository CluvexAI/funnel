// Social profiles: finding the business's own Facebook / Instagram page (not a share button or a post), reading what the public
// page shows, and judging it. Pure and client-safe. Instagram and Facebook often show a login wall to bots, so every reading can be
// "not public"; a missing number is never guessed and is left out of the score.

import type { Check } from "./deep";

export type SocialNetwork = "instagram" | "facebook" | "linkedin" | "tiktok" | "youtube" | "x";

/** Paths that are never a business profile: share buttons, posts, tags, login, embeds. */
const NOT_PROFILE = new Set([
  "sharer", "sharer.php", "share", "share.php", "dialog", "plugins", "tr", "login", "login.php", "policies", "legal", "help", "about", "explore", "p", "reel", "reels", "tv", "stories", "accounts",
  "hashtag", "intent", "home", "watch", "groups", "events", "marketplace", "photo", "photo.php", "permalink.php", "story.php", "posts", "videos", "public", "direct", "directory", "developers", "business", "ads",
]);

const HOSTS: [SocialNetwork, RegExp][] = [
  ["instagram", /^(?:www\.|m\.)?instagram\.com$/i], ["facebook", /^(?:www\.|m\.|web\.|mbasic\.)?facebook\.com$/i], ["facebook", /^fb\.com$/i],
  ["linkedin", /^(?:www\.|[a-z]{2}\.)?linkedin\.com$/i], ["tiktok", /^(?:www\.)?tiktok\.com$/i], ["youtube", /^(?:www\.|m\.)?youtube\.com$/i], ["x", /^(?:www\.)?(?:twitter|x)\.com$/i],
];

/** The profile a link points to, normalised (https, no query or tracking, no trailing slash), or null when the link is not a profile. */
export function socialProfile(href: string): { network: SocialNetwork; url: string } | null {
  let u: URL;
  try { u = new URL(href.trim().startsWith("//") ? `https:${href.trim()}` : href.trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const network = HOSTS.find(([, re]) => re.test(u.hostname))?.[0];
  if (!network) return null;
  const parts = u.pathname.split("/").filter(Boolean);
  if (!parts.length) return null;
  const first = parts[0].toLowerCase();

  if (network === "facebook") {
    if (first === "profile.php") { const id = u.searchParams.get("id"); return id && /^\d+$/.test(id) ? { network, url: `https://www.facebook.com/profile.php?id=${id}` } : null; }
    if (first === "pages" && parts.length >= 3) return { network, url: `https://www.facebook.com/pages/${parts[1]}/${parts[2]}` };
    if (NOT_PROFILE.has(first) || first.startsWith("sharer")) return null;
    return { network, url: `https://www.facebook.com/${parts[0]}` };
  }
  if (network === "instagram") {
    if (NOT_PROFILE.has(first)) return null;
    if (!/^[a-z0-9._]{1,30}$/i.test(parts[0])) return null;
    return { network, url: `https://www.instagram.com/${parts[0]}` };
  }
  if (network === "youtube") {
    if (first.startsWith("@") || first === "channel" || first === "c" || first === "user") return { network, url: `https://www.youtube.com/${parts.slice(0, first.startsWith("@") ? 1 : 2).join("/")}` };
    return null;
  }
  if (network === "linkedin") return first === "company" || first === "in" ? { network, url: `https://www.linkedin.com/${parts.slice(0, 2).join("/")}` } : null;
  if (network === "tiktok") return first.startsWith("@") ? { network, url: `https://www.tiktok.com/${parts[0]}` } : null;
  if (NOT_PROFILE.has(first) || first === "i" || first === "search") return null;
  return { network, url: `https://x.com/${parts[0]}` };
}

/** Unique profile links from a page's hrefs, one per network (the first one found). */
export function socialProfilesFrom(hrefs: string[]): { network: SocialNetwork; url: string }[] {
  const seen = new Map<SocialNetwork, string>();
  for (const h of hrefs) { const p = socialProfile(h); if (p && !seen.has(p.network)) seen.set(p.network, p.url); }
  return [...seen].map(([network, url]) => ({ network, url }));
}

// ─── reading a public page ───────────────────────────────────────────────────

export interface SocialPage {
  name: string;
  followers: number | null;
  following: number | null;
  posts: number | null;
  /** Facebook: people talking about the page / checked in there. */
  talkingAbout: number | null;
  wereHere: number | null;
  /** The profile text (Instagram bio, Facebook description). */
  bio: string;
  hasImage: boolean;
  /** The page showed a login wall or nothing useful, so nothing could be read. */
  walled: boolean;
}

const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#039;|&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)));
const metaContent = (html: string, key: string): string => {
  const re1 = new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]+content=["']([^"']*)["']`, "i");
  const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${key}["']`, "i");
  return decode((re1.exec(html) ?? re2.exec(html))?.[1] ?? "").trim();
};
export function countOf(s: string): number | null {
  const m = /^([\d.,]+)\s*([KkMm])?$/.exec(s.trim());
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ""));
  return Number.isFinite(n) ? Math.round(n * (m[2] ? (m[2].toLowerCase() === "k" ? 1_000 : 1_000_000) : 1)) : null;
}

export function parseSocialPage(network: SocialNetwork, html: string): SocialPage {
  const desc = metaContent(html, "og:description") || metaContent(html, "description");
  const title = metaContent(html, "og:title") || decode(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "").trim();
  const hasImage = !!metaContent(html, "og:image");
  const n = (re: RegExp) => { const m = re.exec(desc); return m ? countOf(m[1]) : null; };
  const out: SocialPage = { name: "", followers: null, following: null, posts: null, talkingAbout: null, wereHere: null, bio: "", hasImage, walled: false };
  const loginTitle = /^(?:log ?in|instagram|facebook|sign ?up|log into)/i.test(title) && !desc;

  if (network === "instagram") {
    out.followers = n(/([\d.,]+[KkMm]?)\s+Followers/i);
    out.following = n(/([\d.,]+[KkMm]?)\s+Following/i);
    out.posts = n(/([\d.,]+[KkMm]?)\s+Posts/i);
    // "1,234 Followers, 56 Following, 78 Posts - Name (@handle) on Instagram: "the bio""
    const bio = /on Instagram:\s*["“]?([\s\S]*?)["”]?$/i.exec(desc)?.[1];
    out.bio = (bio ?? "").trim();
    out.name = (/-\s*([^(@]+?)\s*\(@/.exec(desc)?.[1] ?? /^(.*?)\s*\(@/.exec(title)?.[1] ?? "").trim();
  } else if (network === "facebook") {
    out.followers = n(/([\d.,]+[KkMm]?)\s+followers/i) ?? n(/([\d.,]+[KkMm]?)\s+likes/i);
    out.talkingAbout = n(/([\d.,]+[KkMm]?)\s+talking about this/i);
    out.wereHere = n(/([\d.,]+[KkMm]?)\s+were here/i);
    out.name = title.replace(/\s*[|\-–]\s*Facebook.*$/i, "").trim();
    // The description starts with "Name, City. 1.2K likes · 5 talking about this · 3 were here." and then the page's own text.
    const rest = desc.replace(/^[^.]*\.\s*/, "").replace(/(?:[\d.,]+[KkMm]?\s+(?:likes|followers|talking about this|were here)\s*·?\s*)+\.?/gi, "").trim();
    out.bio = rest;
  } else {
    out.followers = n(/([\d.,]+[KkMm]?)\s+(?:followers|subscribers)/i);
    out.name = title.trim();
    out.bio = desc;
  }
  out.walled = loginTitle || (!desc && !out.name);
  if (out.walled) { out.name = ""; }
  return out;
}

// ─── what we know about a profile ────────────────────────────────────────────

export interface SocialProfile {
  network: SocialNetwork;
  url: string;
  /** Where the link was found: on the Google listing, on the business's own website, or both. */
  foundOn: ("google" | "website")[];
  followers: number | null;
  posts: number | null;
  following?: number | null;
  talkingAbout?: number | null;
  wereHere?: number | null;
  name?: string;
  bio?: string;
  hasImage?: boolean;
  /** Could the public page be read at all? false = login wall or unreachable (numbers are then unknown, not zero). */
  readable?: boolean;
}

const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const networkLabel = (n: SocialNetwork) => (n === "x" ? "X (Twitter)" : n === "youtube" ? "YouTube" : n === "linkedin" ? "LinkedIn" : n === "tiktok" ? "TikTok" : titleCase(n));

export interface SocialJudgeInput { profiles: SocialProfile[]; city?: string; phone?: string; websiteUrl?: string; websiteLinks: boolean; manual?: { instagramFollowers?: number | null; facebookFollowers?: number | null } }

const ck = (id: string, label: string, status: Check["status"], detail: string, fix = "", weight?: number): Check => ({ id, label, status, detail, fix, ...(weight ? { weight } : {}) });
const digits = (s: string) => s.replace(/\D/g, "");

/** Checks on the business's Facebook and Instagram presence. Numbers that could not be read are "unknown", never failures. */
export function socialChecks(i: SocialJudgeInput): Check[] {
  const out: Check[] = [];
  const fb = i.profiles.find((p) => p.network === "facebook"), ig = i.profiles.find((p) => p.network === "instagram");
  const igFollowers = ig?.followers ?? i.manual?.instagramFollowers ?? null, fbFollowers = fb?.followers ?? i.manual?.facebookFollowers ?? null;

  if (!fb && !ig && igFollowers == null && fbFollowers == null) {
    out.push(ck("social-found", "Facebook and Instagram pages", "fail", "No Facebook or Instagram page was found on the Google listing or the website, so customers cannot follow, message or check the business there.", "Create a Facebook page and an Instagram business profile, then link both from the website and the Google profile.", 2));
    return out;
  }
  const missing = [!fb && fbFollowers == null ? "Facebook" : "", !ig && igFollowers == null ? "Instagram" : ""].filter(Boolean);
  out.push(missing.length
    ? ck("social-found", "Facebook and Instagram pages", "warn", `${missing[0]} was not found, so customers on that app cannot find the business.`, `Create the ${missing[0]} page and link it from the website.`, 1.5)
    : ck("social-found", "Facebook and Instagram pages", "pass", "Both a Facebook page and an Instagram profile were found.", "", 1.5));

  if (i.websiteUrl) {
    const listed = i.profiles.filter((p) => p.network === "facebook" || p.network === "instagram");
    const offsite = listed.filter((p) => !p.foundOn.includes("website")).map((p) => networkLabel(p.network));
    out.push(i.websiteLinks && !offsite.length
      ? ck("social-site-links", "Website links to social pages", "pass", "The website links to its social pages.")
      : ck("social-site-links", "Website links to social pages", "warn", offsite.length && i.websiteLinks ? `The website does not link to ${offsite.join(" and ")}, although the page exists.` : "The website has no link to its Facebook or Instagram pages.", "Add Facebook and Instagram icons that link to the pages in the website header or footer."));
  }

  const readable = i.profiles.filter((p) => (p.network === "facebook" || p.network === "instagram") && p.readable);
  if (i.profiles.some((p) => p.network === "facebook" || p.network === "instagram") && !readable.length) {
    out.push(ck("social-readable", "Public profile details", "unknown", "Facebook and Instagram did not show their public details to the audit (they often hide them from automated visitors), so followers, posts and bio could not be checked.", "Ask the owner for follower counts or screenshots of Insights and enter them under Owner's figures."));
  }

  if (igFollowers != null) {
    out.push(igFollowers >= 1000 ? ck("ig-followers", "Instagram audience", "pass", `${igFollowers.toLocaleString("en-IN")} followers.`)
      : igFollowers >= 300 ? ck("ig-followers", "Instagram audience", "warn", `${igFollowers.toLocaleString("en-IN")} followers: a small local audience.`, "Share reels of the food, work or team, tag the location, and ask customers to follow at the counter or bill.")
      : ck("ig-followers", "Instagram audience", "fail", `Only ${igFollowers.toLocaleString("en-IN")} followers, too few for the page to bring in customers.`, "Post 3 reels a week for 8 weeks, tag the location, and put the Instagram QR code at the counter."));
  }
  if (fbFollowers != null) {
    out.push(fbFollowers >= 1000 ? ck("fb-followers", "Facebook audience", "pass", `${fbFollowers.toLocaleString("en-IN")} followers or likes.`)
      : fbFollowers >= 300 ? ck("fb-followers", "Facebook audience", "warn", `${fbFollowers.toLocaleString("en-IN")} followers or likes.`, "Invite customers who already follow the business on Instagram or WhatsApp to like the Facebook page.")
      : ck("fb-followers", "Facebook audience", "fail", `Only ${fbFollowers.toLocaleString("en-IN")} followers or likes.`, "Invite customers to like the page and post offers there every week."));
  }
  if (ig?.readable && ig.posts != null) {
    out.push(ig.posts >= 30 ? ck("ig-posts", "Instagram content", "pass", `${ig.posts} posts.`)
      : ig.posts >= 12 ? ck("ig-posts", "Instagram content", "warn", `${ig.posts} posts: enough to look real, thin for discovery.`, "Add a post or reel every few days.")
      : ck("ig-posts", "Instagram content", "fail", `Only ${ig.posts} posts, so the profile looks inactive.`, "Publish at least 12 good posts, then keep a steady weekly schedule."));
  }
  if (fb?.readable && fb.wereHere != null && fb.wereHere < 50) out.push(ck("fb-checkins", "Facebook check-ins", "warn", `${fb.wereHere} people checked in on Facebook.`, "Ask customers to check in or tag the page when they visit."));

  for (const p of readable) {
    const label = networkLabel(p.network), bio = (p.bio ?? "").trim();
    const hasContact = /\+?\d[\d\s-]{8,}/.test(bio) && (!i.phone || digits(bio).includes(digits(i.phone).slice(-8))) || /https?:\/\/|www\.|wa\.me|linktr\.ee/i.test(bio);
    if (!bio) out.push(ck(`${p.network}-bio`, `${label} bio`, "fail", `The ${label} profile has no description.`, "Write a one-line bio: what you do, where, and how to book or order."));
    else {
      const gaps = [i.city && !bio.toLowerCase().includes(i.city.toLowerCase()) ? "the city" : "", !hasContact ? "a phone number or link" : ""].filter(Boolean);
      out.push(gaps.length ? ck(`${p.network}-bio`, `${label} bio`, "warn", `The bio does not mention ${gaps.join(" or ")}.`, "Add the city, a phone number or WhatsApp link, and a booking or menu link to the bio.") : ck(`${p.network}-bio`, `${label} bio`, "pass", "The bio says where the business is and how to reach it."));
    }
    if (p.hasImage === false) out.push(ck(`${p.network}-photo`, `${label} profile photo`, "warn", `No profile photo was visible on the ${label} page.`, "Use the logo as the profile photo."));
  }
  return out;
}
