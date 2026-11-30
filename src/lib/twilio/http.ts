// Shared route plumbing for the Twilio endpoints. Server-only.
// These endpoints spend money and contact people, so a request must come from this site and be JSON:
// a page on another origin can't make the owner's browser buy a number or place a call.

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import type { Fail, Outcome } from "./actions";

export function sameSiteJson(request: NextRequest): Response | null {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (origin) {
    let ok = false;
    try { ok = new URL(origin).host === host; } catch { /* malformed */ }
    if (!ok) return NextResponse.json({ ok: false, error: "Cross-site requests aren't allowed here." }, { status: 403 });
  }
  if (request.headers.get("sec-fetch-site") === "cross-site") return NextResponse.json({ ok: false, error: "Cross-site requests aren't allowed here." }, { status: 403 });
  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) return NextResponse.json({ ok: false, error: "Send JSON." }, { status: 415 });
  return null;
}

export async function handle<T extends object>(request: NextRequest, run: (body: unknown) => Promise<Outcome<T>>): Promise<Response> {
  const blocked = sameSiteJson(request);
  if (blocked) return blocked;
  let body: unknown = {};
  try { body = await request.json(); } catch { /* empty */ }
  const r = await run(body);
  if (r.ok === false) { const f = r as Fail; return NextResponse.json({ ok: false, error: f.error, code: f.code }, { status: f.status }); }
  return NextResponse.json(r);
}
