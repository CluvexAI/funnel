// GET /api/internal/tls-allow?domain=host: the "ask" for Caddy's on-demand TLS. Caddy calls this before it asks Let's Encrypt for a
// certificate, and only a 200 lets it. 200 means: this host is a Link in Bio domain whose DNS is proven, whose page is published and which
// an admin has not suspended. Anyone else gets 403, so nobody can make the server request certificates for arbitrary names.
// Needs the shared secret in `x-tls-secret` (TLS_ALLOW_SECRET); refuses when it is not configured.

import { timingSafeEqual } from "node:crypto";
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { ensureHostIndex } from "@/lib/link-in-bio/domain";
import { lookupHost, mayHaveCertificate } from "@/lib/link-in-bio/hosts";

const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 120;
let hits: number[] = [];

export function secretMatches(given: string | null, wanted: string | undefined): boolean {
  if (!wanted || wanted.length < 16 || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(wanted);
  return a.length === b.length && timingSafeEqual(a, b);
}

const text = (status: number, body: string) => new Response(body, { status, headers: { "Cache-Control": "no-store", "content-type": "text/plain" } });

export async function GET(request: NextRequest): Promise<Response> {
  await connection();
  const wanted = process.env.TLS_ALLOW_SECRET?.trim();
  if (!wanted) return text(503, "Not configured.");
  const now = Date.now();
  hits = hits.filter((t) => now - t < WINDOW_MS);
  if (hits.length >= MAX_PER_WINDOW) return text(429, "Slow down.");
  hits.push(now);
  if (!secretMatches(request.headers.get("x-tls-secret"), wanted)) return text(403, "Forbidden.");
  ensureHostIndex();
  const entry = lookupHost(request.nextUrl.searchParams.get("domain") ?? "");
  return entry && mayHaveCertificate(entry, now) ? text(200, "ok") : text(403, "Not allowed.");
}
