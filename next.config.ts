import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  // The "N" dev indicator overlays the bottom-left of the Store Studio panel
  // and covers accordion rows (appearance plan §4.2 #6). Production builds
  // never render it; disabling it in dev stops it overlapping the UI.
  devIndicators: false,
  // Dev assets (/_next/*, HMR) are blocked for cross-origin hosts by default,
  // which froze /shop/:slug on its "Loading…" skeleton when opened via the LAN
  // IP from a phone. Hostname-only entries (no scheme/port) per Next.js docs.
  allowedDevOrigins: ["192.168.31.94", "192.168.*.*"],
  experimental: {
    agentFeedback: true,
  },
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
