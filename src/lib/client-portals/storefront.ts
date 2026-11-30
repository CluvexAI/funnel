// Public storefront resolution for the store's Android app (Store Studio ▸
// Mobile App). The app is an independent, customer-facing store app: its
// launch URL is the PUBLIC storefront origin — the verified custom domain or
// the per-store sub-domain — and never any owner/admin surface.
//
// Everything that decides "where does the app open, and is that allowed?" lives
// here so the build pipeline, the Android templates, the web manifest and the
// Digital Asset Links service all agree.

import { originOf, findPortalBySlug, findPortal } from "./store";
import type { ClientPortal, PortalsDb } from "./types";

/**
 * Owner/admin path prefixes the app must never show. Navigating to one inside
 * the app redirects to the storefront home (plan: "never the owner/admin
 * area"). Mirrored into both Android templates and unit-tested.
 */
export const APP_BLOCKED_PATH_PREFIXES = [
  "/client-portals",
  "/owner",
  "/studio",
  "/admin",
  "/login-owner",
  "/dashboard",
  "/p/",
  "/api/p/",
];

/** True when a path belongs to the owner/admin area rather than the shop. */
export function isBlockedAppPath(pathname: string): boolean {
  let p = pathname.toLowerCase();
  try {
    p = decodeURIComponent(p);
  } catch {
    /* keep the raw path */
  }
  // Normalise: collapse duplicate slashes so "//admin" can't slip through.
  p = "/" + p.replace(/^\/+/, "");
  return APP_BLOCKED_PATH_PREFIXES.some((prefix) => p === prefix.replace(/\/$/, "") || p.startsWith(prefix));
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]", "::1", "0.0.0.0"]);

export function isLoopbackHost(host: string): boolean {
  return LOOPBACK.has(host.toLowerCase());
}

export interface Storefront {
  /** custom_domain | subdomain | shared — how the store's origin is hosted. */
  kind: "custom_domain" | "subdomain" | "shared";
  /** Host serving this store's storefront, e.g. "kaltivater.shops.example.com". */
  host: string;
  /** Public origin, e.g. "https://kaltivater.shops.example.com". */
  origin: string;
  /** The app's launch URL — storefront home, never an owner path. */
  launchUrl: string;
  /** Path prefix the shop occupies on this origin ("/" for dedicated origins). */
  pathPrefix: string;
  /** Whether the store has its own origin (TWA verification possible). */
  dedicated: boolean;
}

/** Per-store sub-domain base, e.g. SHOPS_BASE_DOMAIN=shops.example.com. */
export function shopsBaseDomain(): string {
  return (process.env.SHOPS_BASE_DOMAIN ?? "").trim().toLowerCase();
}

function hostOf(url: string): string {
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return "";
  }
}

/**
 * Resolve the public storefront for a store:
 *   1. verified custom domain (Store Studio ▸ Domain) — https://{hostname}
 *   2. per-store sub-domain — https://{slug}.{SHOPS_BASE_DOMAIN}
 *   3. shared deployment origin — {origin}/shop/{slug} (development / single-host)
 */
export function resolveStorefront(db: PortalsDb, portal: ClientPortal): Storefront {
  const custom = db.domains.find(
    (d) => d.portalId === portal.id && d.type === "shop" && d.status === "verified" && d.hostname,
  );
  if (custom) {
    const host = custom.hostname.toLowerCase();
    return {
      kind: "custom_domain",
      host,
      origin: `https://${host}`,
      launchUrl: `https://${host}/`,
      pathPrefix: "/",
      dedicated: true,
    };
  }

  const base = shopsBaseDomain();
  if (base && /^[a-z0-9-]+$/.test(portal.slug)) {
    const host = `${portal.slug}.${base}`;
    return {
      kind: "subdomain",
      host,
      origin: `https://${host}`,
      launchUrl: `https://${host}/`,
      pathPrefix: "/",
      dedicated: true,
    };
  }

  const origin = originOf().replace(/\/+$/, "");
  return {
    kind: "shared",
    host: hostOf(origin),
    origin,
    launchUrl: `${origin}/shop/${portal.slug}`,
    pathPrefix: `/shop/${portal.slug}/`,
    dedicated: false,
  };
}

/**
 * Validate a launch URL before a build may run (build-time check, plan §6.3):
 * it must be the public storefront — public path, right host, HTTPS unless the
 * host is loopback (development). Returns human-readable errors.
 */
export function validateLaunchUrl(launchUrl: string, storefront: Storefront): string[] {
  const errors: string[] = [];
  let url: URL;
  try {
    url = new URL(launchUrl);
  } catch {
    return ["Launch URL is not a valid absolute URL."];
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    errors.push(`Launch URL must use HTTPS (found ${url.protocol.replace(":", "")}).`);
  } else if (url.protocol === "http:" && !isLoopbackHost(url.hostname)) {
    errors.push("Launch URL must use HTTPS — plain HTTP is only allowed on localhost for development.");
  }

  if (isBlockedAppPath(url.pathname)) {
    errors.push(
      `Launch URL points at a private area (${url.pathname}) — the app must open the public storefront, never the owner/admin dashboard.`,
    );
  }

  if (storefront.host && url.host.toLowerCase() !== storefront.host.toLowerCase()) {
    errors.push(
      `Launch URL host (${url.host}) does not match the store's public origin (${storefront.host}).`,
    );
  }

  return errors;
}

// ─── Host → store lookup (proxy, manifest and assetlinks serving) ────────────

/** Which store does this Host serve? Custom domain, then per-store sub-domain. */
export function findPortalByStorefrontHost(db: PortalsDb, host: string): ClientPortal | null {
  const h = host.toLowerCase();
  const custom = db.domains.find(
    (d) => d.type === "shop" && d.status === "verified" && d.hostname.toLowerCase() === h,
  );
  if (custom) {
    const portal = findPortal(db, custom.portalId);
    if (portal && portal.status !== "deleted") return portal;
  }

  const base = shopsBaseDomain();
  if (base && h.endsWith(`.${base}`)) {
    const slug = h.slice(0, -(base.length + 1));
    if (/^[a-z0-9-]+$/.test(slug)) {
      const portal = findPortalBySlug(db, slug);
      if (portal) return portal;
    }
  }
  return null;
}

/** Digital Asset Links statement for one app on one host (plan §8). */
export function assetLinksJson(packageName: string, fingerprints: string[]): string {
  return JSON.stringify(
    [
      {
        relation: ["delegate_permission/common.handle_all_urls"],
        target: {
          namespace: "android_app",
          package_name: packageName,
          sha256_cert_fingerprints: fingerprints,
        },
      },
    ],
    null,
    2,
  );
}

export interface AssetLinksCheck {
  ok: boolean;
  /** verified | skipped (shared origin) | failed */
  status: "verified" | "skipped" | "failed";
  message: string;
}

// ─── Origin health (reachability + TLS) ──────────────────────────────────────

export interface OriginHealth {
  reachable: boolean;
  tlsValid: boolean;
  /** HTTP status of the origin root, or 0 when unreachable. */
  status: number;
  /** True when the final URL after redirects is still on the store's origin. */
  sameOrigin: boolean;
  message: string;
}

/**
 * Pre-build health check for the store's public origin (acceptance 4/5):
 * the origin must be reachable over HTTPS with a valid TLS certificate, and
 * must not redirect to a private/owner page. Returns a human-readable report
 * the build pipeline and the Studio panel surface.
 */
export async function checkOriginHealth(
  storefront: Storefront,
  fetchImpl: typeof fetch = fetch,
): Promise<OriginHealth> {
  const url = storefront.launchUrl;

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { reachable: false, tlsValid: false, status: 0, sameOrigin: false, message: `Invalid URL: ${url}` };
  }

  // Loopback dev origins are exempt from the network check.
  if (isLoopbackHost(parsed.hostname)) {
    return {
      reachable: true,
      tlsValid: true,
      status: 200,
      sameOrigin: true,
      message: `Development origin (${parsed.hostname}) — network check skipped.`,
    };
  }

  try {
    const res = await fetchImpl(url, {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(15_000),
      headers: { "User-Agent": "CluvexBuildCheck/1.0" },
    });

    const finalUrl = res.url || url;
    let finalHost = "";
    try {
      finalHost = new URL(finalUrl).host.toLowerCase();
    } catch {
      /* keep empty */
    }
    const sameOrigin = !finalHost || finalHost === storefront.host.toLowerCase();

    // A redirect to a blocked path (login, dashboard) means the storefront
    // is being guarded — the build must not proceed.
    let finalPath = "/";
    try {
      finalPath = new URL(finalUrl).pathname;
    } catch {
      /* keep "/" */
    }
    const redirectedToPrivate = isBlockedAppPath(finalPath);

    const reachable = res.status > 0 && res.status < 500;
    const tlsValid = parsed.protocol === "https:";

    let message: string;
    if (!reachable) {
      message = `Origin unreachable — HTTP ${res.status} from ${url}`;
    } else if (redirectedToPrivate) {
      message = `Origin redirects to a private page (${finalPath}) — the storefront must be publicly accessible.`;
    } else if (!sameOrigin) {
      message = `Origin redirects to ${finalHost} — expected ${storefront.host}.`;
    } else if (res.status >= 400) {
      message = `Origin returned HTTP ${res.status} from ${url}`;
    } else {
      message = `Origin reachable (HTTP ${res.status}) · TLS ${tlsValid ? "valid" : "N/A"}`;
    }

    return {
      reachable: reachable && !redirectedToPrivate,
      tlsValid,
      status: res.status,
      sameOrigin: sameOrigin && !redirectedToPrivate,
      message,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      reachable: false,
      tlsValid: parsed.protocol === "https:",
      status: 0,
      sameOrigin: false,
      message: `Origin unreachable — ${msg}`,
    };
  }
}

/**
 * Build-time Digital Asset Links verification: the store's own origin must
 * serve /.well-known/assetlinks.json listing the build's package name and
 * signing-certificate fingerprint.
 *
 * Dedicated origins (custom domain / per-store sub-domain) are verified over
 * the network — a build fails when the origin does not answer or lists the
 * wrong fingerprint. Shared development origins cannot give each store its own
 * /.well-known document, so the local statement is authoritative there.
 */
export async function verifyAssetLinks(
  storefront: Storefront,
  packageName: string,
  certSha256: string,
  localStatements: string,
  fetchImpl: typeof fetch = fetch,
): Promise<AssetLinksCheck> {
  const url = `${storefront.origin}/.well-known/assetlinks.json`;

  const containsBuild = (text: string): boolean => {
    try {
      const parsed = JSON.parse(text) as Array<{ target?: { package_name?: string; sha256_cert_fingerprints?: string[] } }>;
      const cert = certSha256.replace(/:/g, "").toLowerCase();
      return parsed.some(
        (s) =>
          s.target?.package_name === packageName &&
          (s.target?.sha256_cert_fingerprints ?? []).some((f) => f.replace(/:/g, "").toLowerCase() === cert),
      );
    } catch {
      return false;
    }
  };

  if (!containsBuild(localStatements)) {
    return {
      ok: false,
      status: "failed",
      message: `assetlinks.json does not list ${packageName} with the build's certificate fingerprint.`,
    };
  }

  if (!storefront.dedicated) {
    return {
      ok: true,
      status: "skipped",
      message: `Shared origin — local assetlinks statement verified (per-store verification needs a dedicated origin at ${url}).`,
    };
  }

  try {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(15_000), redirect: "error" });
    if (!res.ok) {
      return { ok: false, status: "failed", message: `${url} responded with HTTP ${res.status}.` };
    }
    const text = await res.text();
    if (!containsBuild(text)) {
      return {
        ok: false,
        status: "failed",
        message: `${url} does not list ${packageName} with the build's certificate fingerprint.`,
      };
    }
    return { ok: true, status: "verified", message: `Verified ${url}` };
  } catch (err) {
    return {
      ok: false,
      status: "failed",
      message: `${url} could not be fetched (${err instanceof Error ? err.message : String(err)}).`,
    };
  }
}
