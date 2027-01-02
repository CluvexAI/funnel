// Website SEO: what a published site tells search engines and AI crawlers (title, description, canonical, JSON-LD, robots, sitemap, llms.txt),
// the cleaning of the new fields, the single H1, and how a custom domain serves inner pages and the crawl files.
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { migrateDoc, type AnyNode, type FunnelDoc } from "@/components/builder/model";
import { DocRenderer } from "@/components/builder/renderer";
import { decideCustomHost } from "@/lib/link-in-bio/serving";
import type { HostEntry } from "@/lib/link-in-bio/hosts";
import { TEMPLATES, templateDoc } from "../templates";
import { jsonLd, jsonLdText, llmsTxt, pageFacts, pageUrl, resolveSeo, robotsTxt, sitemapXml, type Where } from "../seo";

const el = (type: string, props: Record<string, unknown>, id: string): AnyNode => ({ id, name: type, type, props, styles: {} } as unknown as AnyNode);
const wrap = (children: AnyNode[], id: string): AnyNode => ({ id: `s${id}`, name: "S", type: "section", styles: {}, children: [{ id: `r${id}`, name: "R", type: "row", styles: {}, children: [{ id: `c${id}`, name: "C", type: "column", styles: {}, children }] }] } as unknown as AnyNode);

const home = { id: "p1", name: "Home", slug: "home", pageType: "content", popups: [], tree: [wrap([
  el("headline", { text: "Fresh sourdough baked every morning" }, "h1"),
  el("paragraph", { text: "Hearth Bakery bakes sourdough, rye and seeded loaves from 4 a.m. in Pune, using stone-ground flour from local mills." }, "pa"),
  el("image", { url: "https://example.com/loaf.jpg", alt: "A sourdough loaf" }, "im"),
  el("faq", { items: ["Do you deliver? | Yes, within 8 km of the shop.", "Are you open on Sundays? | Yes, from 7 to 1."] }, "fq"),
], "1")] };
const about = { id: "p2", name: "About us", slug: "about", pageType: "content", popups: [], tree: [wrap([el("headline", { text: "Our story" }, "h2"), el("paragraph", { text: "We started in 2012." }, "p3")], "2")] };
const thanks = { id: "p3", name: "Thanks", slug: "thanks", pageType: "thankyou", popups: [], tree: [wrap([el("headline", { text: "Thanks" }, "h3")], "3")] };

const mk = (extra: Record<string, unknown> = {}): FunnelDoc => migrateDoc({ id: "d", title: "Hearth Bakery", startPageId: "p1", pages: [home, about, thanks], ...extra })!;
const W: Where = { origin: "https://hearth.example", prefix: "" };
const PW: Where = { origin: "https://cluvex.in", prefix: "/site/hearth" };

describe("SEO fields", () => {
  it("carry through migrateDoc, cleaned: plain text, https links, no markup", () => {
    const d = mk({ pages: [{ ...home, seo: { title: "<b>Best</b> bread", description: "d".repeat(400), image: "javascript:alert(1)", noindex: true } }, about, thanks], site: { businessName: "Hearth <script>", kind: "local", phone: "+91 98765 43210 <x>", email: "not-an-email", sameAs: ["https://facebook.com/hearth", "http://insecure.example", "javascript:x"], ai: { policy: "nope" }, language: "en-IN" } });
    expect(d.pages[0].seo?.title).toBe("bBest/b bread");
    expect(d.pages[0].seo?.title).not.toMatch(/[<>]/);
    expect(d.pages[0].seo?.description.length).toBeLessThanOrEqual(170);
    expect(d.pages[0].seo?.image).toBe("");
    expect(d.pages[0].seo?.noindex).toBe(true);
    expect(d.site?.businessName).not.toMatch(/[<>]/);
    expect(d.site?.email).toBe("");
    expect(d.site?.sameAs).toEqual(["https://facebook.com/hearth"]);
    expect(d.site?.ai.policy).toBe("allow-all");
    expect(d.site?.language).toBe("en-IN");
  });
  it("leave older documents alone: no seo and no site unless one was given", () => {
    const d = mk();
    expect(d.site).toBeUndefined();
    expect(d.pages[0].seo).toBeUndefined();
  });
});

describe("title, description and canonical", () => {
  it("derive from the page itself when the owner has written nothing", () => {
    const d = mk();
    const r = resolveSeo(d, d.pages[0], "Hearth Bakery", W);
    expect(r.title).toBe("Hearth Bakery | Fresh sourdough baked every morning");
    expect(r.description).toMatch(/^Hearth Bakery bakes sourdough/);
    expect(r.image).toBe("https://example.com/loaf.jpg");
    expect(r.canonical).toBe("https://hearth.example/");
    expect(resolveSeo(d, d.pages[1], "Hearth Bakery", W).title).toBe("About us | Hearth Bakery");
    expect(resolveSeo(d, d.pages[1], "Hearth Bakery", W).canonical).toBe("https://hearth.example/about");
    const decorated = mk({ pages: [{ ...home, tree: [wrap([el("headline", { text: "[HEARTH BAKERY]." }, "hx")], "8")] }, about, thanks] });
    expect(resolveSeo(decorated, decorated.pages[0], "Hearth Bakery", W).title).toBe("Hearth Bakery");
    expect(pageUrl(PW, d, d.pages[1])).toBe("https://cluvex.in/site/hearth/about");
    expect(pageUrl(PW, d, d.pages[0])).toBe("https://cluvex.in/site/hearth");
  });
  it("use the owner's own words first, keep within the length guides, and make upload paths absolute", () => {
    const d = mk({ pages: [{ ...home, seo: { title: "T".repeat(80), description: "Our own description of the bakery in Pune and what we make.", image: "/api/uploads/a/b.jpg", noindex: false } }, about, thanks] });
    const r = resolveSeo(d, d.pages[0], "Hearth Bakery", W);
    expect(r.title.length).toBeLessThanOrEqual(70);
    expect(r.description).toBe("Our own description of the bakery in Pune and what we make.");
    expect(r.image).toBe("https://hearth.example/api/uploads/a/b.jpg");
  });
});

describe("structured data", () => {
  it("is a LocalBusiness only when the owner gave an address, otherwise an Organization", () => {
    const plain = jsonLd(mk(), mk().pages[0], "Hearth Bakery", W)["@graph"] as { "@type": string }[];
    expect(plain[0]["@type"]).toBe("Organization");
    const d = mk({ site: { businessName: "Hearth Bakery", kind: "local", phone: "+91 20 5555 0101", address: { street: "12 MG Road", city: "Pune", country: "India" }, sameAs: ["https://facebook.com/hearth"], foundingYear: "2012" } });
    const g = jsonLd(d, d.pages[0], "Hearth Bakery", W)["@graph"] as Record<string, unknown>[];
    expect(g[0]["@type"]).toBe("LocalBusiness");
    expect(g[0].telephone).toBe("+91 20 5555 0101");
    expect((g[0].address as Record<string, string>).addressLocality).toBe("Pune");
    expect(g[0].sameAs).toEqual(["https://facebook.com/hearth"]);
  });
  it("adds FAQPage from the page's FAQ and a breadcrumb on inner pages, and invents nothing", () => {
    const d = mk();
    const home = (jsonLd(d, d.pages[0], "Hearth Bakery", W)["@graph"] as Record<string, unknown>[]);
    const faq = home.find((n) => n["@type"] === "FAQPage") as { mainEntity: { name: string; acceptedAnswer: { text: string } }[] };
    expect(faq.mainEntity).toHaveLength(2);
    expect(faq.mainEntity[0].name).toBe("Do you deliver?");
    expect(home.some((n) => n["@type"] === "BreadcrumbList")).toBe(false);
    const inner = jsonLd(d, d.pages[1], "Hearth Bakery", W)["@graph"] as Record<string, unknown>[];
    expect(inner.some((n) => n["@type"] === "BreadcrumbList")).toBe(true);
    expect(inner.some((n) => n["@type"] === "FAQPage")).toBe(false);
    expect(JSON.stringify(home)).not.toMatch(/telephone|address|aggregateRating/);
  });
  it("can never close its own script tag", () => {
    const d = mk({ site: { businessName: "A </script><script>alert(1)</script>", kind: "other" } });
    const txt = jsonLdText(jsonLd(d, d.pages[0], d.site!.businessName, W));
    expect(txt).not.toContain("</script");
    expect(txt).not.toContain("<");
  });
  it("reads FAQ pairs and image alt text from the page", () => {
    const f = pageFacts(mk().pages[0]);
    expect(f.faqs).toHaveLength(2);
    expect(f.images[0]).toEqual({ url: "https://example.com/loaf.jpg", alt: "A sourdough loaf" });
    expect(f.h1).toBe("Fresh sourdough baked every morning");
  });
});

describe("crawl files", () => {
  it("robots.txt allows everyone by default and points at the sitemap", () => {
    const t = robotsTxt(undefined, W);
    expect(t).toContain("User-agent: *\nAllow: /");
    expect(t).toContain("Sitemap: https://hearth.example/sitemap.xml");
    expect(t).not.toContain("GPTBot");
    expect(robotsTxt(undefined, PW)).toContain("Sitemap: https://cluvex.in/site/hearth/sitemap.xml");
  });
  it("blocks only the training crawlers under the other policies, never the search ones", () => {
    const t = robotsTxt({ ...mk({ site: { businessName: "H", kind: "other", ai: { policy: "search-only" } } }).site! }, W);
    for (const b of ["GPTBot", "CCBot", "Google-Extended", "anthropic-ai"]) expect(t).toContain(`User-agent: ${b}\nDisallow: /`);
    for (const b of ["OAI-SearchBot", "ChatGPT-User", "PerplexityBot", "ClaudeBot", "Googlebot"]) expect(t).not.toContain(`User-agent: ${b}`);
  });
  it("sitemap lists published pages but not noindex or thank-you pages", () => {
    const d = mk({ pages: [home, { ...about, seo: { title: "", description: "", image: "", noindex: true } }, thanks] });
    const x = sitemapXml(d, W, Date.UTC(2026, 10, 17));
    expect(x).toContain("<loc>https://hearth.example/</loc>");
    expect(x).not.toContain("/about");
    expect(x).not.toContain("/thanks");
    expect(x).toContain("<lastmod>2026-11-17</lastmod>");
    expect(sitemapXml(mk(), W, 0)).toContain("<loc>https://hearth.example/about</loc>");
  });
  it("llms.txt has a title, a summary from the home page and links; the full file has the text", () => {
    const d = mk();
    const t = llmsTxt(d, "Hearth Bakery", W);
    expect(t.startsWith("# Hearth Bakery\n")).toBe(true);
    expect(t).toMatch(/^> Hearth Bakery bakes sourdough/m);
    expect(t).toContain("[About us](https://hearth.example/about)");
    const full = llmsTxt(d, "Hearth Bakery", W, true);
    expect(full).toContain("Q: Do you deliver?");
    expect(full).toContain("A: Yes, within 8 km of the shop.");
    expect(full).not.toContain("Thanks");
  });
});

describe("one H1 and server rendering", () => {
  const html = (d: FunnelDoc, p = 0) => renderToStaticMarkup(createElement(DocRenderer, { tree: d.pages[p].tree, global: d.global, mode: "live", pipelineId: null }));
  it("makes the first headline the H1 and the rest H2", () => {
    const d = mk({ pages: [{ ...home, tree: [wrap([el("headline", { text: "One" }, "a"), el("headline", { text: "Two" }, "b"), el("headline", { text: "Three" }, "c")], "9")] }, about, thanks] });
    const h = html(d);
    expect((h.match(/<h1/g) ?? []).length).toBe(1);
    expect(h).toMatch(/<h1[^>]*>One</);
    expect(h).toMatch(/<h2[^>]*>Two</);
  });
  it("renders on the server with the page's own words in the HTML", () => {
    const h = html(mk());
    expect(h).toContain("Fresh sourdough baked every morning");
    expect(h).toContain("Do you deliver?");
  });
  it("renders every template without a browser", () => {
    for (const t of TEMPLATES) {
      const d = templateDoc(t, "Test Biz", "x");
      const out = html(d);
      expect(out.length, t.key).toBeGreaterThan(500);
      expect((out.match(/<h1/g) ?? []).length, t.key).toBe(1);
    }
  });
});

describe("a custom domain serves the site's own pages and crawl files", () => {
  const entry: HostEntry = { ws: "rs_1", pageId: "site_1", slug: "hearth", published: true, status: "verified", ssl: "active", kind: "site", pages: ["about", "contact"] } as HostEntry;
  const d = (p: string, e: HostEntry = entry) => decideCustomHost(p, e, null);
  it("rewrites /<page> to the page, only for pages the published site has", () => {
    expect(d("/about")).toEqual({ kind: "rewrite", path: "/site/hearth/about" });
    expect(d("/contact")).toEqual({ kind: "rewrite", path: "/site/hearth/contact" });
    for (const p of ["/pricing", "/control", "/website-builder", "/about/team"]) expect(d(p).kind, p).toBe("notfound");
  });
  it("answers robots.txt, sitemap.xml and llms files from the site, not the platform", () => {
    for (const f of ["robots.txt", "sitemap.xml", "llms.txt", "llms-full.txt"]) expect(d(`/${f}`)).toEqual({ kind: "rewrite", path: `/api/site/hearth/seo/${f}` });
    expect(d("/api/site/hearth/seo/robots.txt").kind).toBe("pass");
    expect(d("/api/site/other/seo/robots.txt").kind).toBe("notfound");
    expect(d("/api/site/hearth/seo/robots.txt/extra").kind).toBe("notfound");
  });
  it("keeps the old behaviour: home, the platform path redirect, assets, and nothing else of the platform", () => {
    expect(d("/")).toEqual({ kind: "rewrite", path: "/site/hearth" });
    expect(d("/site/hearth").kind).toBe("redirect");
    expect(d("/logo.png").kind).toBe("pass");
    expect(d("/api/auth/me").kind).toBe("notfound");
  });
  it("serves nothing for an unpublished site, and an entry from before pages had addresses lets the page decide", () => {
    expect(d("/about", { ...entry, published: false }).kind).toBe("notfound");
    const old = { ...entry } as Partial<HostEntry>; delete old.pages;
    expect(d("/about", old as HostEntry)).toEqual({ kind: "rewrite", path: "/site/hearth/about" });
    expect(d("/api", old as HostEntry).kind).toBe("notfound");
    expect(d("/", old as HostEntry).kind).toBe("rewrite");
  });
});

describe("other-language versions and template titles", () => {
  it("make hreflang alternates for the home page only, with x-default, and drop bad addresses", () => {
    const d = mk({ site: { businessName: "Hearth", kind: "local", language: "en", languages: [{ code: "hi", url: "https://hindi.hearth.example" }, { code: "mr", url: "http://insecure.example" }, { code: "bad code", url: "https://x.example" }, { code: "fr", url: "/relative" }] } });
    expect(d.site?.languages).toEqual([{ code: "hi", url: "https://hindi.hearth.example/" }]);
    const home = resolveSeo(d, d.pages[0], "Hearth", W);
    expect(home.languages).toEqual({ en: "https://hearth.example/", hi: "https://hindi.hearth.example/", "x-default": "https://hearth.example/" });
    expect(resolveSeo(d, d.pages[1], "Hearth", W).languages).toEqual({});
    expect(resolveSeo(mk(), mk().pages[0], "Hearth", W).languages).toEqual({});
  });
  it("give every template a proper home title and a business profile, whatever its headline says", () => {
    for (const t of TEMPLATES.slice(0, 12)) {
      const d = templateDoc(t, "Iron Forge", "x");
      const home = d.pages.find((p) => p.id === d.startPageId)!;
      expect(home.seo?.title, t.key).toBe(`Iron Forge | ${t.category}`);
      expect(d.site?.businessName, t.key).toBe("Iron Forge");
      expect(resolveSeo(d, home, "Iron Forge", W).title.length, t.key).toBeLessThanOrEqual(70);
    }
  });
});

describe("Build structured data", () => {
  const withSeo = (seo: Record<string, unknown>): FunnelDoc => {
    const d = mk();
    d.pages[0] = { ...d.pages[0], seo: { title: "", description: "", image: "", noindex: false, ...seo } } as (typeof d.pages)[number];
    return migrateDoc(JSON.parse(JSON.stringify(d)))!;
  };
  const graphOf = (d: FunnelDoc) => jsonLd(d, d.pages[0], "Hearth Bakery", W)["@graph"] as Record<string, unknown>[];

  it("writes the page types from the dropdown", () => {
    for (const [schema, type] of [["localbusiness", "LocalBusiness"], ["organization", "Organization"], ["product", "Product"], ["event", "Event"]] as const) {
      const d = withSeo({ schema });
      expect(graphOf(d).some((n) => n["@id"] === "https://hearth.example/#page" && n["@type"] === type), schema).toBe(true);
    }
  });

  it("turns a block into JSON-LD, leaves empty properties out and turns an address into a PostalAddress", () => {
    const d = withSeo({ blocks: [{ type: "LocalBusiness", props: [
      { name: "name", value: "Hearth Bakery" }, { name: "telephone", value: "+91 20 5550 1234" }, { name: "priceRange", value: "" },
      { name: "address", value: "12 Baker Street, Pune" }, { name: "image", value: "/api/uploads/u1/shop.jpg" },
    ] }] });
    const node = graphOf(d).find((n) => n["@type"] === "LocalBusiness")!;
    expect(node.name).toBe("Hearth Bakery");
    expect(node.telephone).toBe("+91 20 5550 1234");
    expect("priceRange" in node).toBe(false);
    expect(node.address).toEqual({ "@type": "PostalAddress", streetAddress: "12 Baker Street, Pune" });
    expect(node.image).toBe("https://hearth.example/api/uploads/u1/shop.jpg");
  });

  it("drops what is not allowed: unknown types, bad property names, markup, non-https links, empty blocks, and caps the count", () => {
    const d = withSeo({ blocks: [
      { type: "Hacker", props: [{ name: "name", value: "x" }] },
      { type: "Product", props: [{ name: "@type", value: "Evil" }, { name: "bad name", value: "x" }, { name: "name", value: "<b>Loaf</b>" }, { name: "url", value: "javascript:alert(1)" }, { name: "image", value: "http://insecure.example/a.png" }] },
      { type: "Event", props: [{ name: "name", value: "" }] },
      ...Array.from({ length: 10 }, (_, i) => ({ type: "Person", props: [{ name: "name", value: `P${i}` }] })),
    ] });
    const blocks = d.pages[0].seo!.blocks!;
    expect(blocks.length).toBe(6);
    expect(blocks[0]).toEqual({ type: "Product", props: [{ name: "name", value: "bLoafb" }] });
    expect(jsonLdText(jsonLd(d, d.pages[0], "Hearth Bakery", W))).not.toContain("javascript:");
  });
});
