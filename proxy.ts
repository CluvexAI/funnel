// Per-store origins (plan §8 / PROBLEM 1): a store's own host — the verified
// custom domain or the per-store sub-domain `{slug}.shops.{base}` — serves the
// storefront at "/". Everything that is not a storefront path (the console,
// APIs, the install page, static assets) keeps its normal global routing.
//
// Next.js 16 proxy: Node runtime by default, runs before route rendering.

import { NextResponse, type NextRequest } from "next/server";
import { getPortalsDb } from "@/lib/client-portals/store";
import { findPortalByStorefrontHost } from "@/lib/client-portals/storefront";

/** Global (non-storefront) path prefixes — never rewritten to the shop. */
const GLOBAL_PREFIXES = [
  "/_next/",
  "/api/",
  "/app/",
  "/shop/",
  "/p/",
  "/f/",
  "/client-portals/",
  "/.well-known/",
  "/manifest.webmanifest",
  "/favicon.ico",
  "/thank-you",
];

export function proxy(request: NextRequest): NextResponse | undefined {
  const host = (request.headers.get("host") ?? "").toLowerCase();
  if (!host || host.startsWith("localhost") || host.startsWith("127.0.0.1")) return undefined;

  const portal = findPortalByStorefrontHost(getPortalsDb(), host);
  if (!portal) return undefined;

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
  matcher: ["/((?!_next/static|_next/image).*)"],
};
