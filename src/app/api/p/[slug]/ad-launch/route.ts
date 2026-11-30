// POST /api/p/:slug/ad-launch — "Launch Facebook Ad" / "Launch Google Ad" in the Instant Ad Builder.
// Really creates the campaign on the ad platform(s) the owner linked from their portal (Ad Accounts tab):
//   Facebook: campaign → ad set → creative → ad (Marketing API)
//   Google:   conversion action → budget → campaign → targeting → ad group → keywords → responsive search ad
// Everything is created PAUSED (safe by default, same as the agency launch flow): the ad is in the platform's own
// manager, and the owner switches delivery on there. Tokens never leave the server and are never returned.
// Behind the owner code-gate session; the owner's own grant is the account allowlist.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { readJsonBody } from "@/lib/client-portals/api-helpers";
import { failure } from "@/lib/auth/http";
import { guardOwner } from "@/lib/client-portals/guard";
import { portalLinks } from "@/lib/client-portals/store";
import { makeLimiter } from "@/lib/client-portals/rate-limit";
import { adBusinessFrom, analyzeForAds, imageScene } from "@/lib/client-portals/ad-brief";
import { fillAdVariables, googleAssets, pickDestination, clampWords, type LaunchPlatform, type PlatformOutcome } from "@/lib/client-portals/ad-launch";
import { insertVars, sanitizeInserts } from "@/lib/client-portals/ad-inserts";
import { prepareAdImage } from "@/lib/client-portals/ad-image-prep";
import { generateStoreImage } from "@/lib/client-portals/ai-content";
// Facebook
import { isRealOAuth as fbConfigured } from "@/lib/facebook/config";
import { getRecord as fbRecord, deleteToken as fbDelete, revealToken as fbToken } from "@/lib/facebook/store";
import { ownerUserId as fbOwnerId } from "@/lib/facebook/owner";
import { isTokenValid } from "@/lib/facebook/logic";
import { buildSpecs, createMetaLaunch, MAX_DAILY_BUDGET, type MetaCreatedObject } from "@/lib/facebook/ads";
import { FacebookApiError, fetchPages } from "@/lib/facebook/graph";
// Google
import { isRealOAuth as ggConfigured } from "@/lib/google/config";
import { getRecord as ggRecord, deleteToken as ggDelete } from "@/lib/google/store";
import { ownerUserId as ggOwnerId } from "@/lib/google/owner";
import { freshAccessToken } from "@/lib/google/access";
import { GoogleApiError } from "@/lib/google/oauth";
import { createGoogleLaunch } from "@/lib/google/ads-write";

const limit = makeLimiter(6, 10 * 60 * 1000);

interface Body {
  platforms?: unknown;
  name?: unknown;
  niche?: unknown;
  headline?: unknown;
  primaryText?: unknown;
  dailyBudget?: unknown;
  targetArea?: unknown;
  destinationUrl?: unknown;
  image?: unknown;
  business?: unknown;
  /** The Paid Ads → Inserts values: website, area, phone, custom inserts… used to fill the ad. */
  inserts?: unknown;
}

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, max) : "");

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const guard = guardOwner(request, slug);
  if (!guard.ok) return guard.response;
  const portal = guard.portal;

  const gate = limit(portal.id);
  if (!gate.ok) {
    return failure({ error: "Too many launches in a short time. Try again in a few minutes.", code: "throttled", status: 429, retryInMs: gate.retryInMs });
  }

  const parsed = await readJsonBody<Body>(request);
  if (!parsed.ok) return parsed.response;
  const b = parsed.body;

  const platforms = (Array.isArray(b.platforms) ? b.platforms : []).filter((p): p is LaunchPlatform => p === "facebook" || p === "google");
  if (!platforms.length) return failure({ error: "Pick at least one ad platform.", code: "bad_request", status: 400 });
  const name = str(b.name, 120);
  const niche = str(b.niche, 80);
  const headline = str(b.headline, 100);
  const primaryText = str(b.primaryText, 1000);
  if (!name || !niche || !headline || !primaryText) return failure({ error: "The ad needs a name, a niche, a headline and ad copy.", code: "bad_request", status: 400 });
  const dailyBudget = Number(b.dailyBudget);
  if (!Number.isFinite(dailyBudget) || dailyBudget < 1) return failure({ error: "Daily budget must be a positive number.", code: "bad_request", status: 400 });
  if (dailyBudget > MAX_DAILY_BUDGET()) return failure({ error: `Daily budget is above the server cap of ${MAX_DAILY_BUDGET()}.`, code: "bad_request", status: 400 });

  const ins = sanitizeInserts(b.inserts);
  const given = b.business && typeof b.business === "object" ? (b.business as Record<string, unknown>) : {};
  const biz = adBusinessFrom(portal, { ...given, ...(ins.businessName ? { name: ins.businessName } : {}) });
  const area = str(b.targetArea, 80) || ins.area || biz.city || portal.city;
  const destination = pickDestination(str(b.destinationUrl, 300), ins.website, portal.website, portalLinks(slug).shopUrl);
  if (!destination) {
    return failure({
      error: "Ad platforms need an https:// link to send people to. Add your website under Ad Settings (or set APP_ORIGIN to your public https address).",
      code: "no_destination",
      status: 400,
    });
  }

  const extra = insertVars(ins);
  const message = fillAdVariables(primaryText, { business: biz.businessName, area, extra });
  const headlineText = fillAdVariables(headline, { business: biz.businessName, area, extra });

  const results: PlatformOutcome[] = [];

  // ── Facebook ──────────────────────────────────────────────────────────────
  if (platforms.includes("facebook")) {
    results.push(await launchFacebook());
  }
  // ── Google ────────────────────────────────────────────────────────────────
  if (platforms.includes("google")) {
    results.push(await launchGoogle());
  }

  return NextResponse.json({ ok: results.some((r) => r.ok), results });

  async function launchFacebook(): Promise<PlatformOutcome> {
    const fail = (error: string, code: string): PlatformOutcome => ({ platform: "facebook", ok: false, error, code });
    if (!fbConfigured()) return fail("Facebook isn't configured on this server yet (FB_APP_ID / FB_APP_SECRET).", "not_configured");
    const owner = fbOwnerId(portal.id);
    const record = fbRecord(owner);
    if (!record) return fail("Link your Facebook account first — Ad Accounts tab → Facebook → Link Account.", "not_linked");
    if (!isTokenValid(record.expiresAt, Date.now())) return fail("Your Facebook link has expired — reconnect it in the Ad Accounts tab.", "token_expired");
    const accountId = record.adAccountIds[0];
    if (!accountId) return fail("No Facebook ad account is selected — pick one in the Ad Accounts tab.", "not_linked");

    try {
      const token = fbToken(record);
      const pages = await fetchPages(token);
      const page = pages.find((p) => p.tasks.includes("ADVERTISE")) ?? pages[0];
      if (!page) return fail("No Facebook Page found on this login — Meta needs a Page to publish the ad from.", "no_page");

      const imageBase64 = (await adPicture()) ?? undefined;
      const spec = {
        ...buildSpecs(
          {
            name,
            goal: "traffic",
            dailyBudget,
            destinationUrl: destination as string,
            headline: clampWords(headlineText, 100),
            primaryText: message,
            cta: "Learn more",
            locations: area ? [area] : [],
            ageRange: [18, 65],
            accounts: [accountId],
            ...(imageBase64 ? { imageBase64 } : {}),
          },
          [accountId],
        )[0],
        pageId: page.id,
      };
      const created: MetaCreatedObject = await createMetaLaunch(token, spec);
      return { platform: "facebook", ok: true, status: "PAUSED", ids: { accountId: created.accountId, campaignId: created.campaignId, adId: created.adId } };
    } catch (e) {
      const info = e instanceof FacebookApiError ? e.info : null;
      if (info?.tokenDead) {
        fbDelete(owner);
        return fail("Facebook says your login expired — reconnect it in the Ad Accounts tab.", "token_expired");
      }
      return fail(info?.message ?? "Facebook rejected the ad. Check the Ad Accounts tab and try again.", info?.permissionLost ? "permission_missing" : "platform_error");
    }
  }

  async function launchGoogle(): Promise<PlatformOutcome> {
    const fail = (error: string, code: string): PlatformOutcome => ({ platform: "google", ok: false, error, code });
    if (!ggConfigured()) return fail("Google isn't configured on this server yet (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).", "not_configured");
    const owner = ggOwnerId(portal.id);
    const record = ggRecord(owner);
    if (!record) return fail("Link your Google account first — Ad Accounts tab → Google → Link Account.", "not_linked");
    const customerId = record.customerIds[0];
    if (!customerId) return fail("No Google Ads account is selected — pick one in the Ad Accounts tab.", "not_linked");
    const accessToken = await freshAccessToken(record);
    if (!accessToken) return fail("Your Google link has expired — reconnect it in the Ad Accounts tab.", "token_expired");

    try {
      const assets = googleAssets({ headline: headlineText, businessName: biz.businessName, niche, copy: message, area });
      const created = await createGoogleLaunch(
        accessToken,
        {
          customerId,
          campaignName: name,
          dailyBudget,
          destinationUrl: destination as string,
          headlines: assets.headlines,
          descriptions: assets.descriptions,
          locations: area ? [area] : [],
          ageRange: [18, 65],
          keywords: assets.keywords,
          status: "PAUSED",
        },
        Date.now(),
        record.customerIds.filter((id) => id !== customerId),
      );
      return { platform: "google", ok: true, status: "PAUSED", ids: { customerId, campaign: created.campaign, adGroup: created.adGroup, ad: created.ad } };
    } catch (e) {
      const info = e instanceof GoogleApiError ? e.info : null;
      if (info?.tokenDead) {
        ggDelete(owner);
        return fail("Google says your login expired — reconnect it in the Ad Accounts tab.", "token_expired");
      }
      return fail(e instanceof Error ? e.message.slice(0, 300) : "Google Ads rejected the ad.", info?.permissionLost ? "permission_missing" : "platform_error");
    }
  }

  /** The builder's picture as a platform-ready JPEG; when it can't be used, make a fresh one (designed art needs no key). */
  async function adPicture(): Promise<string | null> {
    const own = await prepareAdImage(typeof b.image === "string" ? b.image : null);
    if (own) return own;
    const profile = await analyzeForAds({ id: portal.id, niche: portal.niche, ...biz }, niche);
    const fresh = await generateStoreImage({ kind: "cover", name: headlineText, businessName: biz.businessName, niche, scene: imageScene(profile, headlineText, niche) });
    return prepareAdImage(fresh.url);
  }
}
