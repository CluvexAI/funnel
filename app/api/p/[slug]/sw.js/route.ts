// GET /api/p/:slug/sw.js — minimal service worker for the owner dashboard PWA.
// Chrome requires a fetch handler to treat the page as installable. It never
// caches: the dashboard shows private data, so everything goes to the network.

import { connection } from "next/server";
import type { NextRequest } from "next/server";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const scope = `/p/${encodeURIComponent(slug)}`;
  const source = `/* Cluvex owner dashboard — network only, no caching of private data. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});
`;
  return new Response(source, {
    headers: {
      "Content-Type": "text/javascript; charset=utf-8",
      "Service-Worker-Allowed": scope,
      "Cache-Control": "no-cache",
    },
  });
}
