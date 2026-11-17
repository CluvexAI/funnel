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
  allowedDevOrigins: ["192.168.31.94", "192.168.*.*"],
  experimental: {
    agentFeedback: true,
    // Bodies that do pass through proxy.ts are buffered up to this size (default 10MB, then silently cut).
    // Keep it above the 200MB video-upload cap so nothing is ever truncated.
    proxyClientMaxBodySize: "220mb",
  },
  // Opt-in, for trying a fast production build locally while type errors elsewhere are still being fixed (NEXT_IGNORE_TS_ERRORS=1). Never set
  // it for a real deploy: the build should fail on type errors.
  typescript: { ignoreBuildErrors: process.env.NEXT_IGNORE_TS_ERRORS === "1" },
  cacheComponents: true,
  partialPrefetching: true,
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
