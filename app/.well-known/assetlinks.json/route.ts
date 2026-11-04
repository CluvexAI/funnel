// GET /.well-known/assetlinks.json — Android Digital Asset Links, served from
// the store's own origin (plan §8). Host-keyed: statements are listed for every
// app registered under this host (each app verifies its own package name and
// signing-certificate fingerprint, so shared hosts stay tenant-safe).

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { assetLinksJson } from "@/lib/client-portals/storefront";
import { getPortalsDb } from "@/lib/client-portals/store";

export async function GET(request: NextRequest): Promise<Response> {
  await connection();
  const host = (request.headers.get("host") ?? "").toLowerCase();
  const db = getPortalsDb();

  const statements = db.appAssetLinks
    .filter((l) => l.host.toLowerCase() === host && l.sha256Fingerprints.length > 0)
    .flatMap((l) => JSON.parse(assetLinksJson(l.packageName, l.sha256Fingerprints)) as unknown[]);

  return new Response(JSON.stringify(statements, null, 2), {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "public, max-age=300",
    },
  });
}
