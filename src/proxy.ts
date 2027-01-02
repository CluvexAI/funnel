// Per-store origins (plan §8 / PROBLEM 1): a store's own host — the verified
// custom domain or the per-store sub-domain `{slug}.shops.{base}` — serves the
// storefront at "/". Everything that is not a storefront path (the console,
// APIs, the install page, static assets) keeps its normal global routing.
//
// Next.js 16 proxy: Node runtime by default, runs before route rendering.

import { NextResponse, type NextRequest } from "next/server";
import { getPortalsDb } from "@/lib/client-portals/store";
import { findPortalByStorefrontHost } from "@/lib/client-portals/storefront";
import { ensureHostIndex } from "@/lib/link-in-bio/domain";
import { liveSiteHost, lookupHost } from "@/lib/link-in-bio/hosts";
import { decideCustomHost } from "@/lib/link-in-bio/serving";
import { resolveSession, SESSION_COOKIE } from "@/lib/auth/session";
import { TWO_STEP_REQUIRED_MESSAGE, needsEmailVerification, needsTwoStepSetup } from "@/lib/auth/policy";
import { authActive, getAuthDb } from "@/lib/auth/store";
import { toolsBlockedReason } from "@/lib/workspace-guard";
import { OUTREACH_CREDITS_MESSAGE, accessRefusal, heldKind } from "@/lib/admin/access";
import { CLIENT_DENIED_PAGES } from "@/lib/white-label/tools";
import { clientMayOpenPage } from "@/lib/white-label/page-gate";
import { PREVIEW_PREFIX, previewOrigin } from "@/lib/ai-coding/live-preview";

/** Console (owner/admin) pages. Everything else is public: storefronts, checkout, booking, course player, webhooks. */
const CONSOLE_PREFIXES = [
  "/ai-ads", "/analytics", "/automation", "/calendar", "/client-portals", "/contacts", "/courses",
  "/inbox", "/lead-magnets", "/pipeline", "/reselling", "/settings", "/tasks", "/webinars", "/account",
  "/lead-finder", "/assistant", "/ai-audit", "/sales-pipeline", "/record-sale", "/digital-products", "/online-store", "/social-media", "/short-video-reels", "/link-in-bio", "/coming-soon", "/apps", "/control", "/support", "/notifications", "/tool-library", "/website-builder", "/logo-maker", "/thumbnail-generator", "/seo-geo", "/ai-video", "/ai-voice-assistant", "/ai-meeting", "/whatsapp-automation", "/outreach", "/reactivation", "/vsl", "/ai-coding-agent", "/ideal-persona",
];
/** What non-admin accounts may open. Admins may open every console page. */
export const KIND_HOME: Record<string, { home: string; allow: string[] }> = {
  // Resellers open the Apps dashboard and the tools in it. The data behind those tools (CRM, funnels, settings, ad
  // accounts) is still admin-only on the server, so a reseller sees their own empty workspace, never the agency's.
  // Settings stays admin-only. Per-reseller workspaces will fill these pages later.
  // Only tools whose data is already separated per workspace are open (see lib/workspace.ts). Every other tool shows
  // "Coming soon" until it has its own workspace store, so a reseller can never see the Company's data in it.
  reseller: {
    home: "/",
    allow: [
      "/", "/apps", "/reselling", "/account", "/coming-soon", "/lead-magnets", "/pipeline", "/inbox", "/contacts", "/client-portals",
      "/courses", "/webinars", "/link-in-bio", "/calendar", "/digital-products", "/online-store", "/social-media", "/ai-audit", "/lead-finder", "/ai-ads", "/analytics",
      "/tasks", "/automation", "/record-sale", "/sales-pipeline", "/assistant", "/settings", "/support", "/notifications", "/tool-library", "/website-builder", "/logo-maker", "/thumbnail-generator", "/seo-geo", "/ai-video", "/ai-voice-assistant", "/ai-meeting", "/whatsapp-automation", "/short-video-reels", "/outreach", "/reactivation", "/vsl", "/ai-coding-agent", "/ideal-persona",
    ],
  },
  client: { home: "/account", allow: ["/account"] },
};

const isConsolePath = (pathname: string) =>
  pathname === "/" || CONSOLE_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));

/**
 * Sign-in gate for console pages. It switches on when the first admin account exists (so a fresh install is
 * never locked out) and always applies in production. API routes enforce their own checks via `guard()`.
 */
function gateConsole(request: NextRequest): NextResponse | undefined {
  const { pathname } = request.nextUrl;
  if (!isConsolePath(pathname)) return undefined;
  const db = getAuthDb();
  if (!authActive(db) && process.env.NODE_ENV !== "production") return undefined;
  const r = resolveSession(request.cookies.get(SESSION_COOKIE)?.value, db);
  // "/" is for reseller accounts only. Signed out, or signed in as anyone else (an admin), it shows the public front
  // page (app/welcome) at the same address; its Login button opens the reseller sign-in at /reseller/login (email + code).
  // Admins use /admin/login and the Control Center at /control.
  if (pathname === "/" && r?.user.kind !== "reseller") {
    const front = request.nextUrl.clone();
    front.pathname = "/welcome";
    return NextResponse.rewrite(front);
  }
  if (!r) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname)}`;
    return NextResponse.redirect(url);
  }
  const rule = KIND_HOME[r.user.kind];
  // Trial (or paid year) over: the only page is "Free Trial Ended". Support stays open so they can ask to upgrade.
  if (r.user.kind === "reseller" && r.user.accountState === "expired" && pathname !== "/support" && !pathname.startsWith("/support/")) {
    const ended = request.nextUrl.clone();
    ended.pathname = r.user.clientOf ? "/account-paused" : "/trial-ended";
    ended.search = "";
    return NextResponse.redirect(ended);
  }
  // A white-label client (Tool Library) lands on its Apps page, and never sees the reseller's own program, Client Portals or the Tool Library itself.
  if (r.user.kind === "reseller" && r.user.clientOf && (pathname === "/" || CLIENT_DENIED_PAGES.some((p) => pathname === p || pathname.startsWith(`${p}/`)))) {
    const home = request.nextUrl.clone();
    home.pathname = "/apps";
    home.search = "";
    return NextResponse.redirect(home);
  }
  // A white-label client opens only the pages of the tools it was given (everything else, listed anywhere or not, goes back to its Apps page).
  if (r.user.kind === "reseller" && r.user.clientOf && !clientMayOpenPage(r.user.id, pathname)) {
    const home = request.nextUrl.clone();
    home.pathname = "/apps";
    home.search = "";
    return NextResponse.redirect(home);
  }
  // A tool the admin switched off for this reseller shows "Coming soon", also when the address is typed by hand.
  const refused = r.user.kind === "reseller" && pathname !== "/coming-soon" ? accessRefusal(r.user.resellerId, r.user.accountState, pathname) : null;
  if (refused) {
    const off = request.nextUrl.clone();
    off.pathname = "/coming-soon";
    off.search = refused === OUTREACH_CREDITS_MESSAGE ? "?needs=outreach-credits" : ""; // Outreach is locked by credits, not "coming soon"
    return NextResponse.redirect(off);
  }
  const forcedChange = (r.user.mustChangePassword || needsTwoStepSetup(r.user) || needsEmailVerification(r.user)) && pathname !== "/account";
  if (forcedChange || (rule && !rule.allow.some((p) => pathname === p || pathname.startsWith(`${p}/`)))) {
    const url = request.nextUrl.clone();
    // A reseller opening a tool that isn't separated yet sees "Coming soon", not a bounce to the dashboard.
    url.pathname = forcedChange ? "/account" : r.user.kind === "reseller" && pathname !== "/" ? "/coming-soon" : rule.home;
    url.search = "";
    return NextResponse.redirect(url);
  }
  return undefined;
}

/** Agency-side APIs: admin accounts only. They act for the signed-in user (see lib/auth/actor.ts). */
// Also the owner-side routes of Courses, Webinars, Calendar/Booking, voice and phone keys, Twilio and payment settings.
// They had no sign-in check of their own; the public student, webinar and booking pages use /api/c, /api/w, /api/book.
export const AGENCY_API_PREFIXES = [
  "/api/client-portals", "/api/facebook", "/api/google", "/api/snapshots",
  "/api/courses", "/api/webinars", "/api/booking", "/api/voice-keys", "/api/twilio", "/api/settings/payments", "/api/reactivation",
  "/api/control", // the admin control center: admin accounts only (resellerMayCall refuses everything else)
];
/** Idempotent, time-driven job that outside schedulers may call; the calendar feed is protected by its own token. */
export const AGENCY_API_OPEN = ["/api/client-portals/billing-jobs", "/api/booking/feed"];

/**
 * What a reseller may call under the agency API prefixes: create and manage THEIR OWN client portals from the
 * template snapshots. Everything is checked here in one place: portal routes only for portals the reseller owns
 * (a portal's agencyId is the reseller id), snapshot browsing read-only. Ad accounts (/api/facebook, /api/google),
 * snapshot import/export, AI "magic" create, paying from the shared credit pool and backfills stay admin-only.
 */
export function resellerMayCall(method: string, pathname: string, resellerId: string | null): boolean {
  if (!resellerId) return false;
  const seg = pathname.split("/").filter(Boolean); // ["api","client-portals",...]
  // Tools with their own workspace store: each route signs the account in and runs inside its workspace (ownerRoute), so a
  // reseller reaches only their own records. Ad accounts and payment/phone keys are per account too, with no fallback.
  if (["courses", "webinars", "booking", "voice-keys", "twilio", "settings", "facebook", "google", "reactivation"].includes(seg[1])) return true;
  if (seg[1] === "snapshots") {
    if (method !== "GET") return false;
    return seg.length === 2 || (seg.length === 3 && !["import", "from-portal"].includes(seg[2]));
  }
  if (seg[1] !== "client-portals") return false;
  if (seg.length === 2) return method === "GET" || method === "POST";
  if (seg.length === 3 && (seg[2] === "overview" || seg[2] === "categories") && method === "GET") return true;
  if (seg[2] === "create-jobs") return method === "GET";
  // The create wizard (Client Portals and Online Store): the Google lookup, the 360° analysis and the launch itself. Each route signs the
  // account in, scopes its jobs to that account (never the admin's pool: a reseller's portals are created as Due) and enforces the quota.
  if (seg[2] === "lookup") return seg.length === 3 && method === "GET";
  if (seg[2] === "analyze") return (seg.length === 3 && method === "POST") || (seg.length === 4 && method === "GET");
  if (seg[2] === "launch") return seg.length === 3 && method === "POST";
  if (["magic", "parity", "billing-jobs"].includes(seg[2])) return false;
  const portal = getPortalsDb().portals.find((p) => p.id === seg[2]);
  if (!portal || portal.agencyId !== resellerId) return false;
  if (seg.length === 3) return true;
  return seg.length === 4 && ["code", "lifecycle", "notifications", "resend-links", "domains", "repair"].includes(seg[3]);
}

function gateAgencyApi(request: NextRequest): NextResponse | undefined {
  const { pathname } = request.nextUrl;
  if (!AGENCY_API_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`)) || AGENCY_API_OPEN.includes(pathname)) return undefined;
  const db = getAuthDb();
  if (!authActive(db) && process.env.NODE_ENV !== "production") return undefined;
  const deny = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status, headers: { "Cache-Control": "no-store" } });
  const r = resolveSession(request.cookies.get(SESSION_COOKIE)?.value, db);
  if (!r) return deny(401, "Sign in required.");
  if (r.user.kind === "reseller") {
    if (needsEmailVerification(r.user)) return deny(403, "Verify your email address first (Account page).");
    const blocked = toolsBlockedReason(r.user) ?? accessRefusal(r.user.resellerId, r.user.accountState, pathname);
    if (blocked) return deny(403, blocked);
    return resellerMayCall(request.method, pathname, r.user.resellerId) ? undefined : deny(403, "You don't have access to this.");
  }
  if (r.user.kind !== "admin") return deny(403, "You don't have access to this.");
  if (r.user.mustChangePassword) return deny(403, "Choose a new password first.");
  if (needsTwoStepSetup(r.user)) return deny(403, TWO_STEP_REQUIRED_MESSAGE);
  return undefined;
}

/** Global (non-storefront) path prefixes — never rewritten to the shop. */
const GLOBAL_PREFIXES = [
  "/_next/",
  "/api/",
  "/app/",
  "/shop/",
  "/p/",
  "/f/",
  "/w/",
  "/c/",
  "/pay/",
  "/book/",
  "/bio/",
  "/s/",
  "/site/",
  "/go/",
  "/audit/",
  "/seo-report/",
  "/signup",
  "/privacy/",
  "/disclaimer/",
  "/refund/",
  "/terms/",
  "/gmb-everywhere/",
  "/login",
  "/signin",
  "/admin/login",
  "/reseller/",
  "/client-portals/",
  "/.well-known/",
  "/manifest.webmanifest",
  "/favicon.ico",
  "/thank-you",
];

/** A blocked reseller's client stores show an unavailable notice (paused ones stay live). */
function gateBlockedStore(request: NextRequest): NextResponse | undefined {
  const m = /^\/(?:api\/)?shop\/([^/]+)/.exec(request.nextUrl.pathname);
  if (!m) return undefined;
  const portal = getPortalsDb().portals.find((p) => p.slug === m[1]);
  if (!portal || heldKind(portal.agencyId) !== "blocked") return undefined;
  const api = request.nextUrl.pathname.startsWith("/api/");
  return api
    ? NextResponse.json({ ok: false, error: "This store is unavailable." }, { status: 503 })
    : new NextResponse("<!doctype html><meta charset=utf-8><title>Unavailable</title><body style=\"font-family:system-ui;text-align:center;padding:4rem\"><h1>This page is unavailable</h1><p>Please check back later.</p>", { status: 503, headers: { "content-type": "text/html; charset=utf-8" } });
}

/**
 * A website that is live on its own domain should only be indexed there. Its platform-address pages (/site/<name>...) carry
 * X-Robots-Tag: noindex, follow, so search engines keep to the domain and the same page is never indexed twice.
 */
export function proxy(request: NextRequest): NextResponse | undefined {
  const res = route(request);
  const m = /^\/site\/([^/]+)/.exec(request.nextUrl.pathname);
  if (m && liveSiteHost(m[1].toLowerCase())) {
    const out = res ?? NextResponse.next();
    out.headers.set("X-Robots-Tag", "noindex, follow");
    return out;
  }
  return res;
}

function route(request: NextRequest): NextResponse | undefined {
  // The AI Coding live preview has its own hostname, and that hostname serves nothing but previews: no console, no API,
  // no sign-in, so a project's scripts have nothing of ours to reach.
  const previewHost = previewOrigin()?.host;
  if (previewHost && (request.headers.get("host") ?? "").toLowerCase() === previewHost) {
    return request.nextUrl.pathname.startsWith(PREVIEW_PREFIX) ? NextResponse.next() : new NextResponse("Not found", { status: 404 });
  }
  const blocked = gateAgencyApi(request) ?? gateBlockedStore(request);
  if (blocked) return blocked;
  const host = (request.headers.get("host") ?? "").toLowerCase();
  if (!host || host.startsWith("localhost") || host.startsWith("127.0.0.1")) return gateConsole(request);

  const portal = findPortalByStorefrontHost(getPortalsDb(), host);
  if (!portal) {
    // A Link in Bio custom domain shows its one page and what that page needs. The index answers without opening any workspace.
    ensureHostIndex();
    const entry = lookupHost(host);
    if (!entry) return gateConsole(request);
    const d = decideCustomHost(request.nextUrl.pathname, entry, heldKind(entry.ws || null));
    if (d.kind === "pass") return undefined;
    if (d.kind === "unavailable") return new NextResponse("This page is unavailable.", { status: 503 });
    if (d.kind === "notfound") return new NextResponse("Not found", { status: 404 });
    const url = request.nextUrl.clone();
    url.pathname = d.path;
    return d.kind === "redirect" ? NextResponse.redirect(url, 308) : NextResponse.rewrite(url);
  }
  if (heldKind(portal.agencyId) === "blocked") return new NextResponse("This store is unavailable.", { status: 503 });

  const { pathname } = request.nextUrl;
  const isGlobal =
    GLOBAL_PREFIXES.some((p) => pathname === p.replace(/\/$/, "") || pathname.startsWith(p)) ||
    /\.[a-z0-9]{2,5}$/i.test(pathname); // asset-looking paths (icon.png, .apk, …)
  if (isGlobal) return undefined;

  // Storefront path: serve the shop under the store's own origin.
  const url = request.nextUrl.clone();
  url.pathname = pathname === "/" ? `/shop/${portal.slug}` : `/shop/${portal.slug}${pathname}`;
  return NextResponse.rewrite(url);
}

export const config = {
  // /api/upload is skipped on purpose: Next buffers (and silently truncates at the size limit) any body
  // that passes through the proxy, which broke video uploads — and APIs are never storefront paths anyway.
  matcher: ["/((?!_next/static|_next/image|api/upload$).*)"],
};
