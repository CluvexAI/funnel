import { connection } from "next/server";
import { cookies, headers } from "next/headers";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import type { Metadata } from "next";
import { migrateDoc } from "@/components/builder/model";
import { PublicSite } from "@/components/websites/public-site";
import { settingsOf } from "@/lib/websites/store";
import { stripPixelBlock } from "@/lib/websites/funnels/pixel";
import { withoutCustomCode } from "@/lib/websites/custom-code";
import { asFunnelStep, funnelLinkFor } from "@/lib/websites/funnels/serve";
import { funnelAds, trackingFunnel } from "@/lib/websites/funnels/watch-page";
import { findPublished, whereFor } from "@/lib/websites/serve";
import { runInWorkspace } from "@/lib/workspace-context";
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
  return { rec: hit.rec, ws: hit.ws, atHome: !segs[0], doc, page, start, where, navBase, onOwnDomain, liveElsewhere: !!liveHost && !onOwnDomain, wantsHome: !!segs[0] && page?.id === start.id };
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const d = await load(params);
  if (!d || !d.page) return { title: "Not found" };
  const name = siteNameOf(d.doc, d.rec.name);
  const seo = resolveSeo(d.doc, d.page, name, d.where);
  // The owner's own meta tags. Through metadata so they are in the delivered HTML; the same name twice becomes two tags.
  const custom = new Map<string, string[]>();
  for (const t of d.page.meta ?? []) custom.set(t.name, [...(custom.get(t.name) ?? []), t.content]);
  return {
    ...(custom.size ? { other: Object.fromEntries(custom) } : {}),
    title: { absolute: seo.title },
    ...(seo.description ? { description: seo.description } : {}),
    alternates: { canonical: seo.canonical, ...(Object.keys(seo.languages).length ? { languages: seo.languages } : {}) },
    // On the platform address, a site that has its own live domain tells search engines the domain is the real one.
    ...(!seo.noindex && d.liveElsewhere ? { robots: { index: false, follow: true } } : {}),
    ...(seo.noindex ? { robots: { index: false, follow: false } } : {}),
    openGraph: { title: d.page.seo?.ogTitle || seo.title, ...(d.page.seo?.ogDescription || seo.description ? { description: d.page.seo?.ogDescription || seo.description } : {}), url: seo.canonical, siteName: name, type: "website", ...(seo.image ? { images: [seo.image] } : {}) },
    twitter: { card: seo.image ? "summary_large_image" : "summary", ...(d.doc.site?.twitter ? { site: d.doc.site.twitter } : {}), title: d.page.seo?.ogTitle || seo.title, ...(d.page.seo?.ogDescription || seo.description ? { description: d.page.seo?.ogDescription || seo.description } : {}), ...(seo.image ? { images: [seo.image] } : {}) },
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
  if (d.atHome) {
    const funnelLink = runInWorkspace(d.ws, () => funnelLinkFor(d.rec.id, d.start, d.doc.pages));
    if (funnelLink) {
      // The visitor's ad tags and personal tag travel with them.
      const query = new URLSearchParams(Object.entries(await searchParams).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));
      redirect(query.size ? `${funnelLink}?${query}` : funnelLink);
    }
  }
  const name = siteNameOf(d.doc, d.rec.name);
  const jar = await cookies();
  const pageNow = d.page;
  // A page that is a funnel step gets its "next step" buttons and forms pointed at the right page.
  const step = runInWorkspace(d.ws, () => asFunnelStep(d.rec.id, pageNow, new Set(d.doc.pages.map((p) => p.id)), (funnelId) => jar.has(`fnl_${funnelId}`)));
  const tracked = runInWorkspace(d.ws, () => trackingFunnel(d.rec.id, pageNow.id, (funnelId) => jar.has(`fnl_${funnelId}`)));
  const stepped = step === pageNow ? d.doc : { ...d.doc, pages: d.doc.pages.map((p) => (p.id === step.id ? step : p)) };
  // Removed here, on the server, so it is not even sent to a visitor on the console's address (lib/websites/custom-code.ts).
  const ads = runInWorkspace(d.ws, () => funnelAds(d.rec.id, pageNow.id, d.doc.tracking?.header ?? "", (funnelId) => jar.has(`fnl_${funnelId}`)));
  // Loaded from the setting below, so the old copy in the custom code must not load it a second time.
  const once = ads?.pixelId && stepped.tracking ? { ...stepped, tracking: { ...stepped.tracking, header: stripPixelBlock(stepped.tracking.header) } } : stepped;
  const shown = d.onOwnDomain ? once : withoutCustomCode(once);
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdText(jsonLd(d.doc, d.page, name, d.where, d.rec.published!.at)) }} />
      <PublicSite doc={shown} ads={ads ?? undefined} adEventUrl={ads ? `/api/site/${d.rec.slug}/ad-event` : undefined} pageId={d.page.id} navBase={d.navBase} viewUrl={settingsOf(d.rec).pageViews ? `/api/site/${d.rec.slug}/view` : undefined} watchUrl={tracked ? `/api/site/${d.rec.slug}/watch` : undefined} />
    </>
  );
}
