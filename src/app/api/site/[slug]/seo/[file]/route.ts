import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { failure } from "@/lib/auth/http";
import { publicRoute } from "@/lib/workspace-guard";
import { findPublished, whereFor } from "@/lib/websites/serve";
import { settingsOf } from "@/lib/websites/store";
import { llmsTxt, robotsTxt, siteNameOf, sitemapXml } from "@/lib/websites/seo";

type Ctx = { params: Promise<{ slug: string; file: string }> };
const FILES = ["robots.txt", "sitemap.xml", "llms.txt", "llms-full.txt"];

// Public: robots.txt, sitemap.xml, llms.txt and llms-full.txt of a PUBLISHED website, built from its published document. A draft or unknown
// name is a plain 404. On the site's own domain the proxy answers /robots.txt and the others with this route.
export const GET = publicRoute(
  async (_request: NextRequest, { params }: Ctx) => { const slug = (await params).slug.toLowerCase(); return () => findPublished(slug); },
  async (request: NextRequest, { params }: Ctx) => {
    await connection();
    const { slug, file } = await params;
    if (!FILES.includes(file)) return failure({ error: "Not found.", code: "not_found", status: 404 });
    const hit = findPublished(slug);
    if (!hit) return failure({ error: "This website is not published.", code: "not_found", status: 404 });
    const { rec } = hit;
    const { sitemap } = settingsOf(rec);
    if (file === "sitemap.xml" && !sitemap) return failure({ error: "Not found.", code: "not_found", status: 404 });
    const doc = rec.published!.doc;
    const { where } = whereFor(rec, { host: request.headers.get("host") ?? "", proto: request.headers.get("x-forwarded-proto") ?? "https" });
    const name = siteNameOf(doc, rec.name);
    const body = file === "robots.txt" ? robotsTxt(doc.site, where, sitemap) : file === "sitemap.xml" ? sitemapXml(doc, where, rec.published!.at) : file === "llms.txt" && rec.llms ? rec.llms : llmsTxt(doc, name, where, file === "llms-full.txt");
    return new Response(body, { status: 200, headers: { "content-type": file === "sitemap.xml" ? "application/xml; charset=utf-8" : "text/plain; charset=utf-8", "cache-control": "public, max-age=300" } });
  },
);
