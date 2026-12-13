// /ai-video/studio/*: the Open-Higgsfield studio, shown on Cluvex's own address. Signed-in admins and resellers only (the studio itself has no sign-in);
// the request is forwarded to the studio the server is configured for (OPEN_HIGGSFIELD_URL) with a private token, and the answer is streamed back.
// Resellers cannot reach the provider settings or the calls that change provider keys and models.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { guard } from "@/lib/auth/session";
import { ownerRoute } from "@/lib/workspace-guard";
import { studioOrigin } from "@/lib/ai-video/studio";
import { adminOnly, answerHeaders, forwardHeaders, hideProviderLinks, isInternal, sameSiteChange, startingPage, studioTarget, wantsPage } from "@/lib/ai-video/forward";
import { ensureStudio, studioToken } from "@/lib/ai-video/supervisor";


const NO_STORE = { "Cache-Control": "no-store" };
const deny = (status: number, error: string) => Response.json({ ok: false, error }, { status, headers: NO_STORE });

async function forward(request: NextRequest): Promise<Response> {
  await connection();
  const origin = studioOrigin();
  if (!origin.ok) return deny(503, origin.error);
  const t = studioTarget(request.nextUrl.pathname, request.nextUrl.search, origin.origin);
  if (!t.ok) return deny(400, "Not a studio address.");
  const method = request.method.toUpperCase();
  if (isInternal(t.rest)) return deny(403, "You don't have access to this.");
  if (!sameSiteChange(method, request.headers.get("origin"), request.headers.get("host"))) return deny(403, "Cross-site request refused.");
  const admin = guard(request, ["admin"]).ok;
  if (adminOnly(method, t.rest) && !admin) return deny(403, "Only an admin can change the providers.");

  const token = studioToken();
  // A browser opening the studio gets a plain "getting ready" page that refreshes itself; scripts and API calls keep the JSON answer.
  const page = wantsPage(method, request.headers.get("accept"));
  const starting = () => ensureStudio().then(() => page
    ? new Response(startingPage(), { status: 503, headers: { ...NO_STORE, "Retry-After": "3", "Content-Type": "text/html; charset=utf-8" } })
    : Response.json({ ok: false, error: "ERR_STUDIO_STARTING" }, { status: 503, headers: { ...NO_STORE, "Retry-After": "3" } }));
  if (!token) return starting(); // never started: ensureStudio starts it (and makes the token)

  let upstream: Response;
  try {
    const init: RequestInit & { duplex: "half" } = {
      method,
      headers: forwardHeaders(request.headers, token, origin.origin),
      body: method === "GET" || method === "HEAD" ? undefined : request.body,
      duplex: "half", // Node's fetch needs this to stream a request body
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(310_000)]),
    };
    upstream = await fetch(t.url, init);
  } catch {
    return starting();
  }
  const headers = answerHeaders(upstream.headers, origin.origin, request.nextUrl.origin);
  const noBody = upstream.status === 204 || upstream.status === 304 || method === "HEAD";
  // A reseller's pages come without the provider links: the admin connects the providers.
  if (!admin && !noBody && (upstream.headers.get("content-type") ?? "").includes("text/html")) {
    return new Response(hideProviderLinks(await upstream.text()), { status: upstream.status, statusText: upstream.statusText, headers });
  }
  return new Response(noBody ? null : upstream.body, { status: upstream.status, statusText: upstream.statusText, headers });
}

export const GET = ownerRoute(forward);
export const HEAD = ownerRoute(forward);
export const POST = ownerRoute(forward);
export const PUT = ownerRoute(forward);
export const PATCH = ownerRoute(forward);
export const DELETE = ownerRoute(forward);
