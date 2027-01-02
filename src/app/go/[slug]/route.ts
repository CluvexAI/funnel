import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { ensureHostIndex } from "@/lib/link-in-bio/domain";
import { lookupHost } from "@/lib/link-in-bio/hosts";
import { publicRoute } from "@/lib/workspace-guard";
import { pickStart, startPages } from "@/lib/websites/funnels/campaign";
import { campaignOf, getFunnelByLink } from "@/lib/websites/funnels/store";
import { whereFor } from "@/lib/websites/serve";
import { getSite } from "@/lib/websites/store";

type Ctx = { params: Promise<{ slug: string }> };

const gone = () => new NextResponse("This link isn't active.", { status: 404, headers: { "cache-control": "no-store" } });
const go = (to: string) => new NextResponse(null, { status: 302, headers: { location: to, "cache-control": "no-store" } });
const keep = { path: "/", maxAge: 60 * 60 * 24 * 30, sameSite: "lax" as const };

// The campaign link: /go/<name> sends the visitor to one of the funnel's start pages, keeping their ad tags (UTM, click ids).
export const GET = publicRoute(
  async (_request: NextRequest, { params }: Ctx) => {
    await connection();
    const slug = (await params).slug.toLowerCase();
    return () => getFunnelByLink(slug)?.published;
  },
  async (request: NextRequest, { params }: Ctx) => {
    const funnel = getFunnelByLink((await params).slug.toLowerCase());
    const site = funnel ? getSite(funnel.siteId) : null;
    if (!funnel?.published || !site?.published) return gone();

    const host = (request.headers.get("host") ?? "").toLowerCase();
    const { onOwnDomain, liveHost } = whereFor(site, { host, proto: request.headers.get("x-forwarded-proto") ?? "https" });
    ensureHostIndex();
    const domain = lookupHost(host);
    if (domain && domain.pageId !== site.id) return gone(); // another website's domain must not show this funnel
    const query = new URLSearchParams(request.nextUrl.searchParams);
    query.delete("page");
    const q = query.size ? `?${query}` : "";
    // A website with its own domain runs the link there, so the cookies are on the same host as the pages.
    if (liveHost && !onOwnDomain) return go(`https://${liveHost}/go/${campaignOf(funnel).slug}${q}`);

    const campaign = campaignOf(funnel);
    if (campaign.redirect && request.cookies.has(`fnl_done_${funnel.id}`)) return go(campaign.redirect);
    const pages = site.published.doc.pages;
    const list = startPages(funnel.published.graph, campaign).filter((s) => pages.some((p) => p.id === s.pageId));
    const start = pickStart(list, request.cookies.get(`fnl_${funnel.id}`)?.value);
    const page = start && pages.find((p) => p.id === start.pageId);
    if (!start || !page) return gone();
    const base = onOwnDomain ? "" : `/site/${site.slug}`;
    const path = page.id === site.published.doc.startPageId ? base || "/" : `${base}/${page.slug}`;
    const res = go(`${path}${q}`);
    res.cookies.set(`fnl_${funnel.id}`, start.nodeId, keep);
    return res;
  },
);
