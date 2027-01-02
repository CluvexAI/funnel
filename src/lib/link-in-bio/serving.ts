// What a Link in Bio custom domain may serve. The host belongs to ONE page, so it shows that page and the few things the page needs, and
// nothing else: not the console, not other resellers' pages, not the API. Pure, so the proxy and the tests share the same rule.

import { servesNow, type HostEntry } from "./hosts";

export type HostDecision =
  | { kind: "rewrite"; path: string }
  | { kind: "redirect"; path: string }
  | { kind: "pass" }
  | { kind: "notfound" }
  | { kind: "unavailable" };

/** robots.txt, sitemap.xml and the llms files of a website, answered from its document on its own domain. */
const SEO_FILES = ["/robots.txt", "/sitemap.xml", "/llms.txt", "/llms-full.txt"];

export function decideCustomHost(pathname: string, entry: HostEntry, held: "paused" | "blocked" | null, now = Date.now()): HostDecision {
  if (held === "blocked") return { kind: "unavailable" };
  if (!servesNow(entry, now)) return { kind: "notfound" };
  const seg = pathname.split("/").filter(Boolean);
  if (entry.kind === "site") {
    // A website: its pages, its form posts and its media. Nothing else of the platform.
    if (pathname === "/") return { kind: "rewrite", path: `/site/${entry.slug}` };
    // The crawl files are the site's own, never the platform's: they come from the site's document.
    if (SEO_FILES.includes(pathname)) return { kind: "rewrite", path: `/api/site/${entry.slug}/seo${pathname}` };
    // An inner page has its own address: /<page-slug> shows that page. Only slugs the published site really has are served.
    // (An entry made before pages had addresses has no list yet: it rewrites any plain name, and the page answers 404 for one the site lacks.)
    if (seg.length === 1 && /^[a-z0-9-]+$/.test(seg[0]) && (entry.pages ? entry.pages.includes(seg[0]) : !["api", "site", "_next"].includes(seg[0]))) return { kind: "rewrite", path: `/site/${entry.slug}/${seg[0]}` };
    if (seg[0] === "go" && seg.length === 2) return { kind: "pass" }; // a funnel's campaign link; it checks the domain itself
    if (seg[0] === "site") return seg.length === 2 && seg[1] === entry.slug ? { kind: "redirect", path: "/" } : { kind: "notfound" };
    if (seg[0] === "api") {
      if (seg[1] === "site" && seg[2] === entry.slug && (seg.length === 3 || (seg.length === 5 && seg[3] === "seo") || (seg.length === 4 && seg[3] === "view"))) return { kind: "pass" };
      if (seg[1] === "crm" && seg[2] === "capture") return { kind: "pass" };
      if (seg[1] === "uploads" && seg.length === 3) return { kind: "pass" };
      return { kind: "notfound" };
    }
    if (seg[0] === "_next" || pathname === "/favicon.ico") return { kind: "pass" };
    return /\.[a-z0-9]{2,5}$/i.test(pathname) ? { kind: "pass" } : { kind: "notfound" };
  }
  if (pathname === "/") return { kind: "rewrite", path: `/bio/${entry.slug}` };
  if (seg[0] === "bio") return seg.length === 2 && seg[1] === entry.slug ? { kind: "redirect", path: "/" } : { kind: "notfound" };
  if (seg[0] === "api") {
    if (seg[1] === "bio" && seg[2] === entry.slug && seg.length >= 4) return { kind: "pass" }; // view beacon and link redirects of this page
    if (seg[1] === "uploads" && seg.length === 3) return { kind: "pass" }; // the page's images and videos
    return { kind: "notfound" };
  }
  if (seg[0] === "_next" || pathname === "/favicon.ico") return { kind: "pass" };
  return /\.[a-z0-9]{2,5}$/i.test(pathname) ? { kind: "pass" } : { kind: "notfound" }; // a static asset, or nothing
}
