// AI Audit, step 1: deterministic checks of a prospect's website and listing. Everything here is measured from
// the fetched page (no model involved), so the scores are reproducible; the AI only writes the narrative on top
// (see narrative.ts).

import { socialProfilesFrom } from "./social";
import { presenceOf } from "./presence";

export type Severity = "critical" | "warning" | "info" | "good";
export type AuditCategory = "Website basics" | "SEO" | "Mobile & speed" | "Conversion" | "Local presence";

export interface Finding {
  category: AuditCategory;
  severity: Severity;
  title: string;
  detail: string;
  /** What to do about it (empty for "good"). */
  fix: string;
}

export interface BusinessInput {
  name: string;
  website: string;
  city?: string;
  phone?: string;
  /** From Google (Lead Finder), when known. */
  rating?: number | null;
  reviews?: number | null;
  /** Kind of business ("Restaurant"), used to find nearby competitors. */
  category?: string;
  /** A Google photo of the place (https only). */
  thumbnail?: string;
  /** Lead Finder: the Google place id, the Maps link and the email found on the website. They let the Sales Pipeline recognise the same business again. */
  placeId?: string;
  mapsUrl?: string;
  email?: string;
}

export interface PageFacts {
  reachable: boolean;
  status: number | null;
  https: boolean;
  finalUrl: string;
  loadMs: number | null;
  htmlKb: number | null;
  title: string;
  metaDescription: string;
  h1Count: number;
  hasViewport: boolean;
  hasCanonical: boolean;
  hasOpenGraph: boolean;
  hasSchema: boolean;
  hasLocalBusinessSchema: boolean;
  imageCount: number;
  imagesMissingAlt: number;
  hasTelLink: boolean;
  hasMailto: boolean;
  hasForm: boolean;
  hasWhatsApp: boolean;
  socialLinks: string[];
  /** Social networks and ad tags found on the homepage. */
  presence?: import("./presence").Presence;
  /** The business's own profile pages linked from its website (share buttons and posts excluded). */
  socialUrls: string[];
  hasAnalytics: boolean;
  hasFavicon: boolean;
  wordCount: number;
  error?: string;
}

export interface Scores { overall: number; byCategory: Record<AuditCategory, number> }

const strip = (s: string) => s.replace(/\s+/g, " ").trim();
const attr = (tag: string, name: string) => new RegExp(`${name}\\s*=\\s*["']([^"']*)["']`, "i").exec(tag)?.[1] ?? "";

export function emptyFacts(finalUrl: string, error: string): PageFacts {
  return {
    reachable: false, status: null, https: finalUrl.startsWith("https:"), finalUrl, loadMs: null, htmlKb: null, title: "", metaDescription: "",
    h1Count: 0, hasViewport: false, hasCanonical: false, hasOpenGraph: false, hasSchema: false, hasLocalBusinessSchema: false,
    imageCount: 0, imagesMissingAlt: 0, hasTelLink: false, hasMailto: false, hasForm: false, hasWhatsApp: false, socialLinks: [], socialUrls: [],
    hasAnalytics: false, hasFavicon: false, wordCount: 0, error,
  };
}

/** Read the signals out of the HTML. Regex-based on purpose: robust against broken markup, no DOM dependency. */
export function extractFacts(html: string, meta: { status: number; finalUrl: string; ms: number; bytes: number }): PageFacts {
  const head = html.slice(0, 200_000);
  const tags = (name: string) => [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, "gi"))].map((m) => m[0]);
  const metas = tags("meta");
  const metaByName = (n: string) => metas.find((t) => attr(t, "name").toLowerCase() === n || attr(t, "property").toLowerCase() === n);
  const links = tags("a");
  const hrefs = links.map((t) => attr(t, "href"));
  const imgs = tags("img");
  const text = strip(html.replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " "));
  const social = new Set<string>();
  for (const h of hrefs) {
    const m = /(facebook|instagram|linkedin|youtube|twitter|x)\.com/i.exec(h);
    if (m) social.add(m[1].toLowerCase());
  }
  const jsonLd = [...html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  return {
    reachable: meta.status >= 200 && meta.status < 400,
    status: meta.status,
    https: meta.finalUrl.startsWith("https:"),
    finalUrl: meta.finalUrl,
    loadMs: meta.ms,
    htmlKb: Math.round(meta.bytes / 1024),
    title: strip(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1] ?? "").slice(0, 200),
    metaDescription: strip(attr(metaByName("description") ?? "", "content")).slice(0, 400),
    h1Count: (html.match(/<h1\b/gi) ?? []).length,
    hasViewport: !!metaByName("viewport"),
    hasCanonical: tags("link").some((t) => attr(t, "rel").toLowerCase() === "canonical"),
    hasOpenGraph: metas.some((t) => attr(t, "property").toLowerCase().startsWith("og:")),
    hasSchema: jsonLd.length > 0 || /itemtype\s*=\s*["']https?:\/\/schema\.org/i.test(html),
    hasLocalBusinessSchema: jsonLd.some((j) => /LocalBusiness|Restaurant|Store|Dentist|MedicalBusiness|ProfessionalService|HealthAndBeautyBusiness/i.test(j)),
    imageCount: imgs.length,
    imagesMissingAlt: imgs.filter((t) => !/\balt\s*=\s*["'][^"']+["']/i.test(t)).length,
    hasTelLink: hrefs.some((h) => /^tel:/i.test(h)),
    hasMailto: hrefs.some((h) => /^mailto:/i.test(h)),
    hasForm: /<form\b/i.test(html),
    hasWhatsApp: hrefs.some((h) => /wa\.me|api\.whatsapp\.com|whatsapp:\/\//i.test(h)),
    socialLinks: [...social],
    presence: presenceOf(html, meta.finalUrl),
    socialUrls: socialProfilesFrom(hrefs.map((h) => { try { return new URL(h, meta.finalUrl).toString(); } catch { return ""; } })).map((p) => p.url),
    hasAnalytics: /googletagmanager\.com|google-analytics\.com|gtag\(|fbq\(|connect\.facebook\.net|plausible\.io|clarity\.ms/i.test(html),
    hasFavicon: tags("link").some((t) => /icon/i.test(attr(t, "rel"))),
    wordCount: text ? text.split(" ").length : 0,
  };
}

export function buildFindings(biz: BusinessInput, f: PageFacts): Finding[] {
  const out: Finding[] = [];
  const add = (category: AuditCategory, severity: Severity, title: string, detail: string, fix = "") => out.push({ category, severity, title, detail, fix });

  if (!f.reachable) {
    !biz.website
      ? add("Website basics", "critical", "No website found", "The business has no website address on file, so people searching for it online can't find anything to visit or contact.", "Build a simple mobile-friendly site with services, reviews, a phone button and an enquiry form.")
      : add("Website basics", "critical", "Website could not be opened", f.error ?? `The site answered with status ${f.status ?? "no response"}.`, "Check the domain, hosting and SSL certificate — customers can't reach the business online right now.");
    // Local presence still applies without a working site.
  } else {
    // Website basics
    f.https
      ? add("Website basics", "good", "Secure connection (HTTPS)", "The site loads over HTTPS.")
      : add("Website basics", "critical", "Site is not secure (no HTTPS)", "Browsers warn visitors that the site is 'Not secure', which hurts trust and Google ranking.", "Install an SSL certificate and redirect all pages to https.");
    f.title
      ? add("Website basics", "good", "Page title present", `Title: "${f.title}"`)
      : add("Website basics", "warning", "Missing page title", "Search results and browser tabs have nothing to show for this page.", "Add a clear title with the business name, service and city.");
    f.hasFavicon ? add("Website basics", "good", "Site icon present", "A favicon is set.") : add("Website basics", "info", "No site icon", "No favicon was found, which makes the brand look unfinished in tabs and bookmarks.", "Add a favicon.");

    // SEO
    if (!f.title) { /* already reported */ } else if (f.title.length < 20 || f.title.length > 65) {
      add("SEO", "warning", "Page title length is off", `The title is ${f.title.length} characters; 30–60 displays best in Google.`, "Rewrite it to 30–60 characters, leading with the main service and city.");
    } else add("SEO", "good", "Page title length is good", `${f.title.length} characters.`);
    if (!f.metaDescription) add("SEO", "warning", "No meta description", "Google will pick random text for the snippet under your listing.", "Write a 120–155 character description with a call to action.");
    else if (f.metaDescription.length < 70 || f.metaDescription.length > 170) add("SEO", "info", "Meta description length is off", `It is ${f.metaDescription.length} characters; 120–155 is ideal.`, "Tighten or extend the description.");
    else add("SEO", "good", "Meta description present", `${f.metaDescription.length} characters.`);
    f.h1Count === 1 ? add("SEO", "good", "One main heading (H1)", "The page has a single H1.") : f.h1Count === 0
      ? add("SEO", "warning", "No main heading (H1)", "Search engines use the H1 to understand the page topic.", "Add one H1 that states what the business does and where.")
      : add("SEO", "info", "Several H1 headings", `${f.h1Count} H1 tags were found.`, "Keep a single H1 and use H2/H3 for the rest.");
    f.hasCanonical || add("SEO", "info", "No canonical link", "Duplicate versions of the page (www / non-www, tracking links) can compete with each other.", "Add a canonical link tag.");
    f.hasSchema
      ? add("SEO", f.hasLocalBusinessSchema ? "good" : "info", f.hasLocalBusinessSchema ? "Local business markup present" : "Structured data present, but not for a local business", f.hasLocalBusinessSchema ? "Google can read name, address and hours directly." : "Schema was found but no LocalBusiness type.", f.hasLocalBusinessSchema ? "" : "Add LocalBusiness schema with address, phone and opening hours.")
      : add("SEO", "warning", "No structured data", "Without LocalBusiness markup Google gets fewer signals for local results and rich snippets.", "Add LocalBusiness JSON-LD (name, address, phone, hours).");
    f.hasOpenGraph || add("SEO", "info", "No social sharing preview", "Links shared on WhatsApp / Facebook show no proper title or image.", "Add Open Graph tags (og:title, og:description, og:image).");
    if (f.imageCount > 0) {
      const pct = Math.round((f.imagesMissingAlt / f.imageCount) * 100);
      pct === 0 ? add("SEO", "good", "Images have descriptions", "Every image has alt text.")
        : add("SEO", pct > 50 ? "warning" : "info", "Images missing alt text", `${f.imagesMissingAlt} of ${f.imageCount} images (${pct}%) have no alt text.`, "Describe each image in a few words — helps image search and accessibility.");
    }

    // Mobile & speed
    f.hasViewport ? add("Mobile & speed", "good", "Mobile-ready layout tag", "The viewport tag is set.")
      : add("Mobile & speed", "critical", "Not set up for mobile", "No viewport tag: phones show a shrunken desktop page, and most local searches happen on phones.", "Make the site responsive and add the viewport meta tag.");
    if (f.loadMs != null) {
      f.loadMs < 1500 ? add("Mobile & speed", "good", "Fast server response", `The page came back in ${f.loadMs} ms.`)
        : f.loadMs < 3500 ? add("Mobile & speed", "info", "Page could be faster", `The page came back in ${f.loadMs} ms.`, "Compress images, enable caching and use a CDN.")
          : add("Mobile & speed", "warning", "Slow to load", `The page took ${f.loadMs} ms to arrive — visitors leave after about 3 seconds.`, "Compress images, enable caching, and consider better hosting.");
    }
    if (f.htmlKb != null && f.htmlKb > 500) add("Mobile & speed", "info", "Heavy page", `The HTML alone is ${f.htmlKb} KB.`, "Remove unused scripts and inline bloat.");

    // Conversion
    f.hasTelLink ? add("Conversion", "good", "Tap-to-call link", "Phone number is clickable on mobile.")
      : add("Conversion", "warning", "No tap-to-call link", "Mobile visitors can't call with one tap.", "Make the phone number a tel: link and add a Call button.");
    f.hasWhatsApp ? add("Conversion", "good", "WhatsApp contact", "A WhatsApp link is available.")
      : add("Conversion", "info", "No WhatsApp button", "In India most customers prefer to message first.", "Add a WhatsApp chat button.");
    f.hasForm || f.hasMailto ? add("Conversion", "good", "A way to enquire", "A contact form or email link exists.")
      : add("Conversion", "warning", "No enquiry form", "There's no form or email link to capture a lead.", "Add a short enquiry form (name, phone, need) — and follow up fast.");
    f.hasAnalytics ? add("Conversion", "good", "Tracking installed", "Analytics / pixel code was detected.")
      : add("Conversion", "warning", "No analytics or ad pixel", "There is no way to see where visitors come from, and ads can't be optimised or retargeted.", "Install Google Analytics and the Meta pixel.");
    f.wordCount < 150 && add("Conversion", "info", "Very little text", `Only about ${f.wordCount} words on the page.`, "Add what you offer, prices or ranges, proof (reviews) and a clear call to action.");
    f.socialLinks.length === 0 && add("Conversion", "info", "No social profiles linked", "Visitors can't verify the business on social media.", "Link Instagram / Facebook / YouTube pages.");
  }

  // Local presence (from the Google listing, when known)
  if (biz.reviews != null) {
    biz.reviews >= 50 ? add("Local presence", "good", "Strong review count", `${biz.reviews} Google reviews.`)
      : biz.reviews >= 15 ? add("Local presence", "info", "Moderate review count", `${biz.reviews} Google reviews; competitors in busy categories often have 100+.`, "Ask every happy customer for a Google review (send the direct link on WhatsApp).")
        : add("Local presence", "warning", "Few Google reviews", `Only ${biz.reviews} reviews — new customers rely on them to choose.`, "Run a review-request campaign after each job.");
  }
  if (biz.rating != null) {
    biz.rating >= 4.3 ? add("Local presence", "good", "Good Google rating", `${biz.rating.toFixed(1)} stars.`)
      : biz.rating >= 3.8 ? add("Local presence", "info", "Rating has room to improve", `${biz.rating.toFixed(1)} stars.`, "Respond to every review and fix recurring complaints.")
        : add("Local presence", "critical", "Low Google rating", `${biz.rating.toFixed(1)} stars puts the business below most competitors.`, "Reply to negative reviews, resolve issues, and collect fresh positive ones.");
  }
  if (biz.reviews == null && biz.rating == null) {
    add("Local presence", "info", "Google listing not checked", "No rating or review data was supplied for this business.", "Use Lead Finder to import the business so its Google rating and review count are included.");
  }
  return out;
}

const WEIGHT: Record<Severity, number> = { critical: 3, warning: 2, info: 1, good: 0 };

/** 0–100 per category: start from 100 and take off points per issue; unreachable site caps the website categories low. */
export function scoreFindings(findings: Finding[], f: PageFacts): Scores {
  const cats: AuditCategory[] = ["Website basics", "SEO", "Mobile & speed", "Conversion", "Local presence"];
  const byCategory = {} as Record<AuditCategory, number>;
  for (const c of cats) {
    const list = findings.filter((x) => x.category === c);
    if (list.length === 0) { byCategory[c] = 0; continue; }
    const max = list.length * 3;
    const lost = list.reduce((s, x) => s + WEIGHT[x.severity], 0);
    byCategory[c] = Math.max(0, Math.round(100 - (lost / max) * 100));
  }
  if (!f.reachable) for (const c of ["Website basics", "SEO", "Mobile & speed", "Conversion"] as const) byCategory[c] = Math.min(byCategory[c], 10);
  const scored = cats.filter((c) => findings.some((x) => x.category === c));
  const overall = scored.length ? Math.round(scored.reduce((s, c) => s + byCategory[c], 0) / scored.length) : 0;
  return { overall, byCategory };
}

export const gradeFor = (score: number): "A" | "B" | "C" | "D" | "F" => (score >= 85 ? "A" : score >= 70 ? "B" : score >= 55 ? "C" : score >= 40 ? "D" : "F");
