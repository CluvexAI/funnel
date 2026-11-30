// Public signup funnel API. GET ?ref=<code> -> who invited the visitor (the reseller's display name). POST submits an application.
// Open to the internet by design, so POST is same-site JSON only, size-limited and rate limited per address.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { clientIp, readJson } from "@/lib/auth/http";
import { findInviter } from "@/lib/signups/inviter";
import { offerClosed, offerEndsAt } from "@/lib/signups/offer";
import { submitApplication } from "@/lib/signups/store";

const noStore = { "Cache-Control": "no-store" };
const perIp = new Map<string, number[]>();
const all: number[] = [];

function over(list: number[], now: number, windowMs: number, max: number): boolean {
  while (list.length && now - list[0] > windowMs) list.shift();
  if (list.length >= max) return true;
  list.push(now);
  return false;
}

export async function GET(request: NextRequest): Promise<Response> {
  await connection();
  const inviter = findInviter(request.nextUrl.searchParams.get("ref") ?? "");
  // serverNow lets the browser count down against the server's clock, not a possibly wrong device clock.
  return NextResponse.json({ ok: true, inviter: inviter ? { name: inviter.name } : null, offerEndsAt: offerEndsAt(), serverNow: Date.now() }, { headers: noStore });
}

export async function POST(request: NextRequest): Promise<Response> {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const now = Date.now();
  const ip = clientIp(request);
  if (perIp.size > 5000) perIp.clear();
  const mine = perIp.get(ip) ?? [];
  perIp.set(ip, mine);
  if (over(mine, now, 3_600_000, 6) || over(all, now, 60_000, 120)) {
    return NextResponse.json({ ok: false, error: "Too many applications from this connection. Please try again later." }, { status: 429, headers: noStore });
  }
  // The countdown on the page is real: once the deadline has passed, applications are closed.
  if (offerClosed(now)) return NextResponse.json({ ok: false, code: "closed", error: "This offer has ended. Please ask for the next batch." }, { status: 410, headers: noStore });
  const out = submitApplication(r.body, { ip }, now);
  if (!out.ok) return NextResponse.json({ ok: false, code: out.code, error: out.error }, { status: out.code === "full" ? 503 : 400, headers: noStore });
  // Duplicates get the same answer as new applications.
  return NextResponse.json({ ok: true }, { headers: noStore });
}
