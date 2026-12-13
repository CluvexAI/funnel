import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  // The "N" dev indicator overlays the bottom-left of the Store Studio panel
  // and covers accordion rows (appearance plan §4.2 #6). Production builds
  // never render it; disabling it in dev stops it overlapping the UI.
  devIndicators: false,
  // e2e (Playwright) builds into its own folder so it never clobbers a running `next dev`.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Dev assets (/_next/*, HMR) are blocked for cross-origin hosts by default,
  // which froze /shop/:slug on its "Loading…" skeleton when opened via the LAN
  // IP from a phone. Hostname-only entries (no scheme/port) per Next.js docs.
  // *.trycloudflare.com: the tunnel that lets guests and Recall reach AI Meeting rooms (/room/...) while developing. Without it Next refuses the page's own
  // scripts (403) from that address, so the join page shows but its buttons do nothing.
  allowedDevOrigins: ["192.168.31.94", "192.168.*.*", "*.trycloudflare.com"],
  experimental: {
    agentFeedback: true,
    // No on-disk Turbopack cache for `next dev`. A cache left by a dev server that was stopped abruptly (or by one that ran while other tools wrote into
    // the project folder) could keep the next server rebuilding and reloading every open page in a loop until `.next` was deleted. A cold start
    // is a little slower; reloads never come back. (Production builds keep their own cache.)
    turbopackFileSystemCacheForDev: false,
    // Bodies that do pass through proxy.ts are buffered up to this size (default 10MB, then silently cut).
    // Keep it above the 200MB video-upload cap so nothing is ever truncated.
    proxyClientMaxBodySize: "220mb",
  },
  // Opt-in, for trying a fast production build locally while type errors elsewhere are still being fixed (NEXT_IGNORE_TS_ERRORS=1). Never set
  // it for a real deploy: the build should fail on type errors.
  typescript: { ignoreBuildErrors: process.env.NEXT_IGNORE_TS_ERRORS === "1" },
  cacheComponents: true,
  partialPrefetching: true,
  // Embedded forms (public/t/embed.js): when EMBED_ALLOWED_ORIGINS is set (space-separated origins, e.g. "https://client.com https://www.client.com"),
  // funnel pages may only be framed by this app and those sites. Unset = framing is not restricted (as before).
  async headers() {
    const allowed = (process.env.EMBED_ALLOWED_ORIGINS ?? "").trim();
    if (!allowed) return [];
    return [{ source: "/f/:path*", headers: [{ key: "Content-Security-Policy", value: `frame-ancestors 'self' ${allowed}` }] }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
