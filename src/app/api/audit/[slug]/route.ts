// GET /api/audit/[slug] — the public report a business owner opens from the WhatsApp link. Anyone with the link can read it;
// only what the report needs is returned (no internal ids, no website check internals). Runs inside the workspace that made it.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { contactFor, getAuditBySlug, profileOf, type Audit } from "@/lib/ai-audit/store";
import { fameLabel, fameTag } from "@/lib/ai-audit/local";
import { publicDeep } from "@/lib/ai-audit/deep";
import { buildPlan, compareTable } from "@/lib/ai-audit/plan";
import type { Signals } from "@/lib/ai-audit/signals";
import { networkLabel } from "@/lib/ai-audit/social";
import { publicRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ slug: string }> };

/** The audited business's own social networks and ad tags: its website plus the profiles found in Google. */
function yourPresence(a: Audit) {
  const p = a.facts?.presence;
  const nets = new Set([...(p?.social ?? []), ...(a.signals?.social ?? []).map((s) => networkLabel(s.network))]);
  return { social: [...nets], adTags: p?.adTags ?? [], analytics: p?.analytics ?? !!a.facts?.hasAnalytics, whatsapp: p?.whatsapp ?? !!a.facts?.hasWhatsApp, read: !!a.facts?.reachable };
}

/** Only what the report shows: no raw review text, no internal fields. */
function publicSignals(s: Signals | undefined) {
  if (!s) return null;
  return {
    gbp: s.gbp?.found ? { rating: s.gbp.rating, reviews: s.gbp.reviews, histogram: s.gbp.histogram, newest: s.gbp.recent[0]?.when ?? "", hasHours: s.gbp.hasHours, hasPhone: s.gbp.hasPhone } : null,
    ranks: s.ranks ?? [],
    // Only a successful lookup; account or billing problems are for the reseller, never the business owner.
    seo: s.seo && (s.seo.totalKeywords != null || s.seo.domainStrength != null || s.seo.backlinks != null)
      ? { domain: s.seo.domain, totalKeywords: s.seo.totalKeywords, top: s.seo.top, inTop10: s.seo.inTop10, estimatedTraffic: s.seo.estimatedTraffic, backlinks: s.seo.backlinks, referringDomains: s.seo.referringDomains, domainStrength: s.seo.domainStrength }
      : null,
    social: (s.social ?? []).map((x) => ({ network: x.network, url: x.url, name: x.name ?? "", followers: x.followers, posts: x.posts, readable: !!x.readable })),
    manual: s.manual ? { monthlyVisitors: s.manual.monthlyVisitors ?? null, instagramFollowers: s.manual.instagramFollowers ?? null, facebookFollowers: s.manual.facebookFollowers ?? null, viralPostReach: s.manual.viralPostReach ?? null, visitorHistory: s.manual.visitorHistory ?? [] } : null,
  };
}

async function GET_(_request: NextRequest, ctx: Ctx): Promise<Response> {
  await connection();
  const { slug } = await ctx.params;
  const a = getAuditBySlug(slug);
  if (!a || a.status !== "ready") return NextResponse.json({ ok: false, error: "This report isn't available." }, { status: 404 });
  const b = a.business;
  const fame = a.fame ?? a.scores.overall;
  const gb = a.signals?.gbp?.found ? a.signals.gbp : null;
  const rating = gb?.rating ?? b.rating ?? null, reviews = gb?.reviews ?? b.reviews ?? null;
  const compare = a.competitors?.length ? compareTable({ name: b.name, rating, reviews, website: b.website, fame, metrics: a.metrics ?? null, mapsPosition: a.signals?.ranks?.length ? (a.signals.ranks[0].position ?? null) : undefined }, a.competitors) : null;
  const plan = buildPlan(a.deep, a.signals, a.competitors ?? [], rating, reviews);
  return NextResponse.json({
    ok: true,
    report: {
      name: b.name, category: b.category ?? "", city: b.city ?? "", thumbnail: b.thumbnail ?? "", website: b.website, rating: b.rating ?? null, reviews: b.reviews ?? null,
      fame: a.fame ?? a.scores.overall, fameLabel: fameLabel(a.fame ?? a.scores.overall), fameTag: fameTag(a.fame ?? a.scores.overall),
      yourPresence: yourPresence(a), metrics: a.metrics ?? null, findings: a.localFindings ?? [], competitors: a.competitors ?? [], loss: a.loss ?? null, proposal: a.proposal ?? "",
      summary: a.narrative.summary, signals: publicSignals(a.signals), deep: publicDeep(a.deep), profile: profileOf(a) ?? null, compare, plan, notes: a.sectionNotes ?? null, preparedBy: a.preparedBy ?? "", contact: contactFor(a), createdAt: a.createdAt,
    },
  }, { headers: { "x-robots-tag": "noindex, nofollow", "cache-control": "no-store" } });
}

const owning = async (_request: unknown, ctx: Ctx) => { const { slug } = await ctx.params; return () => getAuditBySlug(slug); };
export const GET = publicRoute(owning, GET_);
