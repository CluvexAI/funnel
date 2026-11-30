import { connection } from "next/server";
import { headers } from "next/headers";
import { notFound, permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import { migrateDoc } from "@/components/builder/model";
import { PublicSite } from "@/components/websites/public-site";
import { findPublished, whereFor } from "@/lib/websites/serve";
import { jsonLd, jsonLdText, pagePath, resolveSeo, siteNameOf } from "@/lib/websites/seo";

// A published website, rendered on the server: the first response already holds the page's text, title, description and structured data, so
// search engines and AI crawlers (most of which run no JavaScript) can read it. A missing or unpublished site is a real 404.
export const instant = false;

type Params = Promise<{ slug: string; page?: string[] }>;

async function load(params: Params) {
  await connection();
  const { slug, page: segs = [] } = await params;
  const hit = findPublished(slug);
  const doc = hit ? migrateDoc(hit.rec.published!.doc) : null;
  if (!hit || !doc || segs.length > 1) return null;
  const h = await headers();
  const { where, onOwnDomain, liveHost } = whereFor(hit.rec, { host: h.get("host") ?? "", proto: h.get("x-forwarded-proto") ?? "https" });
  const start = doc.pages.find((p) => p.id === doc.startPageId) ?? doc.pages[0];
  const page = segs[0] ? doc.pages.find((p) => p.slug === segs[0]) : start;
  const navBase = onOwnDomain ? "" : `/site/${hit.rec.slug}`;
  return { rec: hit.rec, doc, page, start, where, navBase, liveElsewhere: !!liveHost && !onOwnDomain, wantsHome: !!segs[0] && page?.id === start.id };
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const d = await load(params);
  if (!d || !d.page) return { title: "Not found" };
  const name = siteNameOf(d.doc, d.rec.name);
  const seo = resolveSeo(d.doc, d.page, name, d.where);
  return {
    title: { absolute: seo.title },
    ...(seo.description ? { description: seo.description } : {}),
    alternates: { canonical: seo.canonical, ...(Object.keys(seo.languages).length ? { languages: seo.languages } : {}) },
    // On the platform address, a site that has its own live domain tells search engines the domain is the real one.
    ...(!seo.noindex && d.liveElsewhere ? { robots: { index: false, follow: true } } : {}),
    ...(seo.noindex ? { robots: { index: false, follow: false } } : {}),
    openGraph: { title: seo.title, ...(seo.description ? { description: seo.description } : {}), url: seo.canonical, siteName: name, type: "website", ...(seo.image ? { images: [seo.image] } : {}) },
    twitter: { card: seo.image ? "summary_large_image" : "summary", title: seo.title, ...(seo.description ? { description: seo.description } : {}), ...(seo.image ? { images: [seo.image] } : {}) },
  };
}

export default async function SitePage({ params, searchParams }: { params: Promise<{ slug: string; page?: string[] }>; searchParams: Promise<{ page?: string | string[] }> }) {
  const d = await load(params);
  if (!d || !d.page) notFound();
  // The page's own address is its only address: /site/<name>/<home-slug> and the old ?page=<slug> links answer with a permanent redirect.
  if (d.wantsHome) permanentRedirect(d.navBase || "/");
  const q = (await searchParams).page;
  const wanted = typeof q === "string" ? q : undefined;
  if (wanted) {
    const t = d.doc.pages.find((p) => p.slug === wanted || p.id === wanted);
    if (t) permanentRedirect(`${d.navBase}${pagePath(d.doc, t)}` || "/");
  }
  const name = siteNameOf(d.doc, d.rec.name);
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdText(jsonLd(d.doc, d.page, name, d.where)) }} />
      <PublicSite doc={d.doc} pageId={d.page.id} navBase={d.navBase} />
    </>
  );
}
