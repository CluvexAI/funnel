// The "Google profile details & links" part of an audit report: the points GMB Everywhere's Basic Audit lists (what the profile holds, its Google Maps links, the other maps
// and directories, social media and ads, and quick website checks), each one pointed out and described in plain words, with what to do when something is missing.
// Built from what the audit already found (the scraper engine's row, the social pages) plus what GMB Everywhere's own tool says when it is connected. Nothing is invented:
// a fact we do not have is shown as "not checked", never as present or missing.

import type { GbpSignals } from "./signals";
import type { SocialProfile } from "./social";

export type PointStatus = "good" | "warn" | "missing" | "info";
export interface Point { id: string; label: string; value: string; status: PointStatus; /** What this is and why it matters, in plain words. */ about: string; /** What to do when it is missing or weak. */ fix?: string; link?: string; /** Several lines under the value (opening hours, attributes). */ lines?: string[] }
export type GroupKey = "details" | "findmore" | "maps" | "directories" | "social" | "tools";
export interface PointGroup { key: GroupKey; title: string; intro: string; points: Point[] }
export interface ProfileReport { groups: PointGroup[]; /** Where the facts came from: "Google Maps data" and, when connected, "GMB Everywhere". */ sources: string[] }

/** Facts GMB Everywhere's own tool gave (the ones Google Maps data alone does not show). */
export interface GmbeFacts { claimed?: boolean | null; verified?: boolean | null; kgId?: string; placeId?: string; cid?: string; profileId?: string; services?: string[] }

/** What GMB Everywhere's "Find more" (its Category Finder) showed for the business's categories, read in the browser. */
export interface FindMoreInput { status: "ok" | "login" | "empty" | "unavailable"; url: string; categories: string[]; lines: string[] }

export interface ProfileInput {
  business: { name: string; city?: string; phone?: string; website?: string; rating?: number | null; reviews?: number | null; category?: string; placeId?: string; mapsUrl?: string };
  gbp?: GbpSignals;
  social?: SocialProfile[];
  gmbe?: GmbeFacts;
  findMore?: FindMoreInput;
}

const enc = encodeURIComponent;
const NETWORK_LABEL: Record<string, string> = { facebook: "Facebook", instagram: "Instagram", linkedin: "LinkedIn", tiktok: "TikTok", youtube: "YouTube", x: "X (Twitter)" };
const NETWORKS = ["facebook", "instagram", "youtube", "linkedin", "tiktok", "x"] as const;
const SITE: Record<string, string> = { facebook: "facebook.com", instagram: "instagram.com", youtube: "youtube.com", linkedin: "linkedin.com", tiktok: "tiktok.com", x: "x.com" };

/** The CID (decimal) of a Google "data id" such as 0x3a02770560e5efc5:0x6c123526196a3c3f; "" when it is not one. */
export function cidFromDataId(id: string | undefined): string {
  const m = /^0x[0-9a-f]+:0x([0-9a-f]{1,16})$/i.exec((id ?? "").trim());
  return m ? BigInt(`0x${m[1]}`).toString() : "";
}
const isPlaceId = (s: string | undefined): s is string => !!s && /^ChIJ[A-Za-z0-9_-]{16,}$/.test(s);
const normKg = (s: string | undefined): string => { const v = (s ?? "").trim(); return /^\/[gm]\/[A-Za-z0-9_]+$/.test(v) ? v : ""; };
const hostOf = (site: string | undefined): { origin: string; host: string; url: string } | null => {
  try { const u = new URL(/^https?:\/\//i.test(site ?? "") ? (site as string) : `https://${site}`); if (!u.hostname.includes(".")) return null; return { origin: u.origin, host: u.hostname.replace(/^www\./, ""), url: u.toString() }; } catch { return null; }
};
const fmtN = (n: number) => n.toLocaleString("en-US");

const pt = (id: string, label: string, value: string, status: PointStatus, about: string, extra: Partial<Point> = {}): Point => ({ id, label, value, status, about, ...extra });

export function buildProfileReport(i: ProfileInput): ProfileReport {
  const b = i.business, d = i.gbp?.details, g = i.gmbe ?? {};
  const where = [b.name, d?.city || b.city].filter(Boolean).join(" ");
  const placeId = [g.placeId, d?.placeId, b.placeId].find(isPlaceId) ?? "";
  const cid = (/^\d{5,25}$/.test(g.cid ?? "") ? g.cid : "") || d?.cid || cidFromDataId(b.placeId) || "";
  const kg = normKg(g.kgId);
  const address = d?.address || "";
  const lat = d?.lat ?? null, lon = d?.lon ?? null;
  const site = hostOf(b.website);
  const cc = d?.country || "";
  const categories = i.gbp?.categories?.length ? i.gbp.categories : b.category ? [b.category] : [];
  const rating = i.gbp?.rating ?? b.rating ?? null, reviews = i.gbp?.reviews ?? b.reviews ?? null;
  const pos = lat !== null && lon !== null ? `${lat},${lon}` : "";
  const sources = ["Google Maps data"];
  if (i.gmbe && Object.values(i.gmbe).some((v) => v !== undefined && v !== null && v !== "")) sources.push("GMB Everywhere");

  // ─── what the profile holds ───────────────────────────────────────────────
  const details: Point[] = [];
  details.push(address
    ? pt("address", "Current address", address, "info", "The address Google shows for the business. It has to match the website, social pages and directories letter for letter: different spellings across the web lower trust and local ranking.")
    : pt("address", "Current address", "Not read", "info", "The address Google shows for the business. It has to match the website, social pages and directories letter for letter."));
  details.push(site
    ? pt("website", "Website", site.url, "good", "The link customers follow from the profile. It should open a fast, mobile-friendly page with the same name, address and phone as the profile.", { link: site.url })
    : pt("website", "Website", "Website not provided", "missing", "The link customers follow from the profile. Without one, interested customers have nowhere to go next and Google has less to rank the business on.", { fix: "Add a simple website (or a booking, menu or social page) to the profile." }));
  details.push(b.phone
    ? pt("phone", "Phone", b.phone, "good", "The number customers call from the profile. It must be the same number everywhere the business is listed.")
    : pt("phone", "Phone", "No phone number", "missing", "The number customers call from the profile. Phone calls are one of the main ways a Google profile turns into customers.", { fix: "Add the number customers should call." }));
  if (g.claimed === true || g.claimed === false) {
    const verified = g.verified === true ? " and verified" : g.verified === false ? " but not verified" : "";
    details.push(g.claimed
      ? pt("status", "Business status", `Claimed${verified}`, g.verified === false ? "warn" : "good", "Whether an owner has taken control of the profile. A claimed, verified profile can be edited, answer reviews and post updates.", g.verified === false ? { fix: "Finish Google's verification so the owner is confirmed." } : {})
      : pt("status", "Business status", "Not claimed", "missing", "Whether an owner has taken control of the profile. An unclaimed profile can be changed by anyone and cannot answer reviews or post updates.", { fix: "Claim the profile and verify it with Google." }));
  } else details.push(pt("status", "Business status", "Not checked", "info", "Whether the profile is claimed and verified by its owner. Connect GMB Everywhere in AI Audit and each audit checks it."));
  if (pos) details.push(pt("latlong", "Latitude / Longitude", `${lat}, ${lon}`, "info", "The exact spot of the map pin. It decides which searches the business appears for nearby, so it should sit on the entrance, not down the street.", { link: `https://www.google.com/maps?q=${pos}` }));
  details.push(d?.hours?.length
    ? pt("hours", "Business hours", `${d.hours.length} days listed`, "good", "When the business says it is open. Wrong or missing hours send customers to a closed door and cost ranking for 'open now' searches.", { lines: d.hours.map((h) => `${h.day}: ${h.hours}`) })
    : pt("hours", "Business hours", i.gbp?.found ? "No hours listed" : "Not read", i.gbp?.found ? "missing" : "info", "When the business says it is open. Wrong or missing hours send customers to a closed door and cost ranking for 'open now' searches.", i.gbp?.found ? { fix: "Add regular and holiday hours." } : {}));
  if (reviews !== null) details.push(pt("reviews", "Total number of reviews", fmtN(reviews), reviews >= 50 ? "good" : "warn", "How many people have reviewed the business. More recent reviews build trust and help it rank above competitors.", reviews >= 50 ? {} : { fix: "Ask every happy customer for a review using the review request link below." }));
  if (rating !== null) details.push(pt("rating", "Review rating", rating.toFixed(1), rating >= 4.3 ? "good" : rating >= 4.0 ? "info" : "warn", "The average star rating. Most customers skip anything under 4.0, and Google favours well-rated places.", rating >= 4.0 ? {} : { fix: "Reply to the low reviews politely and ask satisfied customers to review." }));
  if (g.profileId) details.push(pt("profile-id", "Business Profile ID", g.profileId, "info", "Google's internal number for the profile, used by Google's own tools and support."));
  details.push(placeId ? pt("place-id", "Place ID", placeId, "info", "Google's permanent identifier for the place. Tools, review links and the Google APIs use it.") : pt("place-id", "Place ID", "Not available", "info", "Google's permanent identifier for the place. It could not be read for this business."));
  details.push(kg ? pt("kg-id", "Knowledge Panel ID (KG ID)", kg, "info", "The id of the business in Google's Knowledge Graph. It opens the business's panel in Google Search.") : pt("kg-id", "Knowledge Panel ID (KG ID)", "Not checked", "info", "The id of the business in Google's Knowledge Graph. It opens the business's panel in Google Search. GMB Everywhere's check reads it."));
  details.push(cid ? pt("cid", "CID number", cid, "info", "A second Google id for the place, used in short Maps links (the 'cid' link below).") : pt("cid", "CID number", "Not available", "info", "A second Google id for the place, used in short Maps links."));
  details.push(categories.length
    ? pt("categories", "Categories", categories.join(", "), categories.length >= 2 ? "good" : "warn", "What Google says the business is. The first is the main category; extra ones let it appear for each service. Categories are one of the strongest ranking signals.", categories.length >= 2 ? { lines: categories } : { lines: categories, fix: "Add secondary categories for every service customers search for." })
    : pt("categories", "Categories", "No category set", "missing", "What Google says the business is. Categories are one of the strongest ranking signals.", { fix: "Choose a main category and add the others that fit." }));
  if (g.services) details.push(g.services.length
    ? pt("services", "Services", `${g.services.length} listed`, "good", "The list of services on the profile. Customers search for them and Google matches them to the business.", { lines: g.services })
    : pt("services", "Services", "Services not found", "missing", "The list of services on the profile. Customers search for them and Google matches them to the business.", { fix: "List every service with a short description." }));
  else details.push(pt("services", "Services", "Not checked", "info", "The list of services on the profile. Customers search for them and Google matches them to the business. GMB Everywhere's check reads it."));
  details.push(d?.attributes?.length
    ? pt("attributes", "Attributes", `${d.attributes.reduce((n, a) => n + a.enabled.length, 0)} set`, "good", "Facts customers filter by, such as wheelchair access, Wi-Fi or outdoor seating. Each one is a reason to choose the business.", { lines: d.attributes.map((a) => `${a.group}: ${a.enabled.join(", ")}`) })
    : pt("attributes", "Attributes", i.gbp?.found ? "None found" : "Not read", "info", "Facts customers filter by, such as wheelchair access, Wi-Fi or outdoor seating. Each one is a reason to choose the business. Check the profile: every attribute that is true should be switched on."));
  if (d?.plusCode) details.push(pt("plus", "Plus code", d.plusCode, "info", "A short code for the exact spot, useful where street addresses are unclear."));

  // ─── Google Maps links ────────────────────────────────────────────────────
  const maps: Point[] = [];
  const idNeeded = (id: string, label: string, about: string): Point => pt(id, label, "Needs the Google Place ID", "info", about);
  maps.push(placeId ? pt("review-list", "Review list link", `https://search.google.com/local/reviews?placeid=${placeId}`, "info", "Opens the business's reviews in Google's own review window. Handy for showing the client what customers say.", { link: `https://search.google.com/local/reviews?placeid=${placeId}` }) : idNeeded("review-list", "Review list link", "Opens the business's reviews in Google's own review window."));
  maps.push(placeId ? pt("review-request", "Review request link", `https://search.google.com/local/writereview?placeid=${placeId}`, "info", "Opens the 'write a review' box straight away. Send it to happy customers by WhatsApp, SMS or email: the easiest way to collect more reviews.", { link: `https://search.google.com/local/writereview?placeid=${placeId}` }) : idNeeded("review-request", "Review request link", "Opens the 'write a review' box straight away. Send it to happy customers to collect more reviews."));
  maps.push(placeId ? pt("maps-place", "Google Maps link (Place ID)", `https://www.google.com/maps/place/?q=place_id:${placeId}`, "info", "A permanent link to the profile on Google Maps that does not break when the name changes.", { link: `https://www.google.com/maps/place/?q=place_id:${placeId}` }) : idNeeded("maps-place", "Google Maps link (Place ID)", "A permanent link to the profile on Google Maps."));
  maps.push(cid ? pt("maps-cid", "Google Maps link (CID)", `https://www.google.com/maps/place/?cid=${cid}`, "info", "The same profile, opened with the CID number. Works in most Maps tools.", { link: `https://www.google.com/maps/place/?cid=${cid}` }) : pt("maps-cid", "Google Maps link (CID)", "Needs the CID number", "info", "The same profile, opened with the CID number."));
  const kgLink = (suffix: string) => (kg ? `https://www.google.com/search?kgmid=${kg}${suffix}` : "");
  const kgNote = "Needs the Knowledge Panel ID: connect GMB Everywhere in AI Audit.";
  maps.push(kg ? pt("kp", "Knowledge panel link", kgLink(""), "info", "Opens the business's panel in Google Search, the box customers see when they search its name.", { link: kgLink("") }) : pt("kp", "Knowledge panel link", where ? `Search Google for "${where}"` : "Not available", "info", `Opens the business's panel in Google Search. ${kgNote}`, where ? { link: `https://www.google.com/search?q=${enc(where)}` } : {}));
  maps.push(kg ? pt("posts", "Google Posts link", kgLink("&uact=5#lpstate=pid:-1"), "info", "Where the business's Google Posts (offers, news, events) appear. Fresh posts tell Google and customers the business is active.", { link: kgLink("&uact=5#lpstate=pid:-1") }) : pt("posts", "Google Posts link", "Needs the Knowledge Panel ID", "info", "Where the business's Google Posts appear. Fresh posts tell Google and customers the business is active."));
  maps.push(kg ? pt("qa", "Questions and Answers link", kgLink("&uact=5#lpqa=d,2"), "info", "The public questions customers ask about the business. Unanswered questions, or wrong answers from strangers, hurt it.", { link: kgLink("&uact=5#lpqa=d,2") }) : pt("qa", "Questions and Answers link", "Needs the Knowledge Panel ID", "info", "The public questions customers ask about the business. Unanswered questions, or wrong answers from strangers, hurt it."));
  maps.push(kg ? pt("products", "Products link", kgLink("#lpc=lpc"), "info", "The products shown on the profile. Products with photos and prices turn a profile into a small shop window.", { link: kgLink("#lpc=lpc") }) : pt("products", "Products link", "Needs the Knowledge Panel ID", "info", "The products shown on the profile. Products with photos and prices turn a profile into a small shop window."));
  if (address) maps.push(pt("same-address", "Other businesses at the same address", `https://www.google.com/maps/place/${enc(address)}`, "info", "Shows other Google profiles at this address. A duplicate profile for the same business splits reviews and can get both suspended.", { link: `https://www.google.com/maps/place/${enc(address)}` }));
  maps.push(site
    ? pt("same-site", "Profiles with the same website", `https://www.google.com/maps/search/${enc(site.host)}`, "info", "Other Google profiles that use this website. Several branches are fine; accidental duplicates are not.", { link: `https://www.google.com/maps/search/${enc(site.host)}` })
    : pt("same-site", "Profiles with the same website", "This business has no website to analyse", "info", "Other Google profiles that use the same website."));

  // ─── other maps and directories ───────────────────────────────────────────
  const dirAbout = (name: string) => `Searches ${name} for the business. Being listed with the same name, address and phone as Google strengthens trust in all of them.`;
  const directories: Point[] = [];
  const nearCity = d?.city || b.city || "";
  const apple = `https://maps.apple.com/?q=${enc(b.name)}${pos ? `&near=${pos}` : nearCity ? `&near=${enc(nearCity)}` : ""}`;
  directories.push(pt("apple", "Apple Maps business link", apple, "info", `${dirAbout("Apple Maps")} Apple Maps is what iPhone users get by default.`, { link: apple }));
  if (address) directories.push(pt("apple-dir", "Apple Maps directions", `https://maps.apple.com/?daddr=${enc(address)}`, "info", "Directions to the address in Apple Maps. Open it to check the address lands in the right place.", { link: `https://maps.apple.com/?daddr=${enc(address)}` }));
  const bing = `https://www.bing.com/maps?q=${enc(b.name)}${pos ? `&cp=${lat}~${lon}` : ""}`;
  directories.push(pt("bing", "Bing Maps business link", bing, "info", `${dirAbout("Bing Maps")} Bing also feeds Microsoft's voice assistants and ChatGPT-style search.`, { link: bing }));
  if (address) directories.push(pt("bing-dir", "Bing Maps directions", `https://www.bing.com/maps/directions?rtp=~adr.${enc(address)}`, "info", "Directions to the address in Bing Maps.", { link: `https://www.bing.com/maps/directions?rtp=~adr.${enc(address)}` }));
  if (pos) directories.push(pt("here", "HERE WeGo map link", `https://wego.here.com/?map=${pos},17,normal`, "info", "The business's spot on HERE WeGo, the map used by many car navigation systems.", { link: `https://wego.here.com/?map=${pos},17,normal` }));
  directories.push(pt("yelp", "Yelp business search", `https://www.yelp.com/search?find_desc=${enc(b.name)}${b.city || d?.city ? `&find_loc=${enc(d?.city || b.city || "")}` : ""}`, "info", dirAbout("Yelp"), { link: `https://www.yelp.com/search?find_desc=${enc(b.name)}${b.city || d?.city ? `&find_loc=${enc(d?.city || b.city || "")}` : ""}` }));
  directories.push(pt("fb-places", "Facebook Places search", `https://www.facebook.com/search/places/?q=${enc(b.name)}`, "info", dirAbout("Facebook Places"), { link: `https://www.facebook.com/search/places/?q=${enc(b.name)}` }));

  // ─── social media and ads ─────────────────────────────────────────────────
  const social: Point[] = [];
  const seen = new Map((i.social ?? []).map((s) => [s.network, s]));
  for (const n of NETWORKS) {
    const s = seen.get(n), label = NETWORK_LABEL[n];
    const searchLink = n === "facebook" ? `https://www.facebook.com/search/pages/?q=${enc(b.name)}` : `https://www.google.com/search?q=${enc(`${where} site:${SITE[n]}`)}`;
    if (s) {
      const bits = [s.followers !== null && s.followers !== undefined ? `${fmtN(s.followers)} followers` : "", s.posts !== null && s.posts !== undefined ? `${fmtN(s.posts)} posts` : ""].filter(Boolean);
      social.push(pt(`social-${n}`, label, `Found${bits.length ? ` · ${bits.join(" · ")}` : ""}`, "good", `The business's ${label} page, linked from ${s.foundOn.includes("google") && s.foundOn.includes("website") ? "its Google profile and website" : s.foundOn.includes("google") ? "its Google profile" : "its website"}. Active social pages give customers more proof and Google more places that confirm the business exists.`, { link: s.url }));
    } else if (n === "facebook" || n === "instagram") {
      social.push(pt(`social-${n}`, label, `Not linked from the Google profile or the website`, "warn", `Customers look for a business on ${label} before they visit. A page with the same name, address and phone as Google backs up the Google profile. None is linked from the Google profile or the website, which is all this audit can see: the page may exist without being linked.`, { link: searchLink, fix: `Use the link to check whether a ${label} page exists. If it does, link it from the Google profile and the website; if not, create one.` }));
    } else {
      social.push(pt(`social-${n}`, label, `Not linked from the Google profile or the website`, "info", `Optional for most local businesses, but a ${label} page is one more place that confirms the business and brings customers. Use the link to check whether one exists.`, { link: searchLink }));
    }
  }
  const adCountry = cc || "ALL";
  social.push(pt("meta-ads", "Facebook and Instagram ads run by the business", `https://www.facebook.com/ads/library/?active_status=all&ad_type=all&country=${adCountry}&q=${enc(b.name)}&search_type=keyword_unordered&media_type=all`, "info", "Meta's public Ad Library. Shows whether the business pays for Facebook or Instagram ads. A business that already advertises is an easier sell for more marketing; one that does not has an open opportunity.", { link: `https://www.facebook.com/ads/library/?active_status=all&ad_type=all&country=${adCountry}&q=${enc(b.name)}&search_type=keyword_unordered&media_type=all` }));
  social.push(site
    ? pt("google-ads", "Google Ads run by the business", `https://adstransparency.google.com/?region=anywhere&domain=${enc(site.host)}`, "info", "Google's Ads Transparency Center for the website. Shows whether the business pays for Google Ads.", { link: `https://adstransparency.google.com/?region=anywhere&domain=${enc(site.host)}` })
    : pt("google-ads", "Google Ads run by the business", "Needs a website to look up", "info", "Google's Ads Transparency Center is searched by website. This business has none."));
  if (categories.length) social.push(pt("trends", "Google Trends for the categories", `https://trends.google.com/trends/explore?${cc ? `geo=${cc}&` : ""}q=${enc(categories.slice(0, 5).join(","))}`, "info", "How much people search for what this business does, over time. Use it to pick the right time to promote it.", { link: `https://trends.google.com/trends/explore?${cc ? `geo=${cc}&` : ""}q=${enc(categories.slice(0, 5).join(","))}` }));

  // ─── quick checks of the website ──────────────────────────────────────────
  const tools: Point[] = [];
  if (!site) tools.push(pt("no-site", "Website checks", "This business has no website to analyse", "missing", "Page speed, indexing, schema, robots.txt and the rest can only be checked once there is a website.", { fix: "Build a simple, mobile-friendly website, then these checks apply." }));
  else {
    const u = site.url, h = site.host;
    const t = (id: string, label: string, link: string, about: string) => tools.push(pt(id, label, link, "info", about, { link }));
    t("pagespeed", "Google PageSpeed", `https://pagespeed.web.dev/analysis?url=${enc(u)}`, "How fast the site loads on a phone. Slow sites lose visitors before they see anything.");
    t("schema", "Structured data (schema) check", `https://validator.schema.org/#url=${enc(u)}`, "Whether the site tells Google its name, address, hours and reviews in a form Google reads directly.");
    t("rich", "Google rich results test", `https://search.google.com/test/rich-results?url=${enc(u)}`, "Whether the site qualifies for stars, FAQs and other extras in Google results.");
    t("indexed", "Pages Google has indexed", `https://www.google.com/search?q=site:${enc(h)}`, "Every page of the site that Google knows. Far fewer than expected means Google cannot find or read them.");
    t("indexed-week", "Indexed in the last week", `https://www.google.com/search?q=site:${enc(h)}&tbs=qdr:w`, "Pages Google picked up recently. None means the site is not being refreshed.");
    t("indexed-month", "Indexed in the last month", `https://www.google.com/search?q=site:${enc(h)}&tbs=qdr:m`, "Pages Google picked up this month.");
    t("robots", "robots.txt", `${site.origin}/robots.txt`, "The file that tells search engines what they may read. A wrong line here can hide the whole site.");
    t("sitemap", "sitemap.xml", `${site.origin}/sitemap.xml`, "The list of pages the site offers to search engines. Missing means slower discovery of new pages.");
    t("og", "Open Graph (share preview)", `https://www.opengraph.xyz/url/${enc(u)}`, "How the site looks when its link is shared on WhatsApp, Facebook or LinkedIn.");
    t("whois", "Domain name lookup", `https://who.is/whois/${enc(h)}`, "Who owns the domain and when it expires. A domain that lapses takes the website and email down with it.");
    t("builtwith", "Technology used on the website", `https://builtwith.com/${enc(h)}`, "What the site is built with (WordPress, Wix, and so on), which shows how easily it can be improved.");
    t("wayback", "Website history", `https://web.archive.org/web/*/${enc(h)}`, "Old versions of the site. Shows how long it has existed and how it changed.");
    t("mentions", "Mentions of the domain on Google", `https://www.google.com/search?q=${enc(`"${h}" -site:${h}`)}`, "Other websites that mention the domain: directories, press and partners. More good mentions help the site rank.");
  }

  // ─── what GMB Everywhere's "Find more" shows ──────────────────────────────
  const findmore: Point[] = [];
  const fm = i.findMore;
  if (fm) {
    const how = "GMB Everywhere's Category Finder (the \"Find more\" button beside the categories on Google Maps) is only shown to a signed-in GMB Everywhere account.";
    if (fm.status === "ok") {
      sources.push("GMB Everywhere (Find more)");
      findmore.push(pt("fm-opened", "Category Finder opened for", fm.categories.join(", "), "info", "What the \"Find more\" button next to the categories on Google Maps opens: related categories and services for this kind of business.", { link: fm.url }));
      findmore.push(pt("fm-findings", "What GMB Everywhere found", `${fm.lines.length} line${fm.lines.length === 1 ? "" : "s"}`, "info", "Read from the Category Finder page exactly as GMB Everywhere shows it. Compare it with the categories and services on the profile, and add the ones that fit the business.", { lines: fm.lines.slice(0, 40) }));
    } else if (fm.status === "login") {
      findmore.push(pt("fm-login", "Find more findings", "Sign in to GMB Everywhere to see them", "info", `${how} The browser was not signed in, so nothing could be read. Press Connect GMB Everywhere in AI Audit (it signs the browser in), or sign in once in the live browser panel, then run the audit again.`, { link: fm.url }));
    } else {
      findmore.push(pt("fm-none", "Find more findings", fm.status === "empty" ? "The page showed nothing to read" : "Could not be read this time", "info", `${how} Open the link to see what it shows for this business.`, { link: fm.url }));
    }
  }

  const groups: PointGroup[] = [
    { key: "details", title: "Profile details", intro: "What the Google profile holds, and what each point does for the business.", points: details },
    ...(findmore.length ? [{ key: "findmore" as const, title: "GMB Everywhere: Find more", intro: "The detailed findings behind the Find more button: related categories and services.", points: findmore }] : []),
    { key: "maps", title: "Google Maps links", intro: "Ready-made links for this profile: send, check or bookmark them.", points: maps },
    { key: "directories", title: "Other maps and directories", intro: "The same business on other maps. Check it is listed, and that the name, address and phone match Google.", points: directories },
    { key: "social", title: "Social media and ads", intro: "Where the business is on social media, and whether it advertises.", points: social },
    { key: "tools", title: "Website quick checks", intro: "One-click checks of the website. They open the free tools; nothing is sent on your behalf.", points: tools },
  ];
  return { groups, sources };
}
