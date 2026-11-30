// Anonymous per-browser state for public pages: GET ?keys=a,b -> {id, values}; PUT {key, value|null}.
// The browser is identified by a random HttpOnly cookie (minted here on first contact); the server only ever
// reads or writes rows for the visitor id in that cookie, and only for allow-listed key prefixes.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { clientIp, readJson } from "@/lib/auth/http";
import { getValues, isVisitorId, isVisitorKey, newVisitorId, publicVisitorId, setValue, VISITOR_COOKIE } from "@/lib/visitor/store";

const hits = new Map<string, number[]>();
function limited(ip: string, now: number): boolean {
  if (hits.size > 5000) hits.clear();
  const list = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
  hits.set(ip, list);
  if (list.length >= 120) return true;
  list.push(now);
  return false;
}

function identify(request: NextRequest): { vid: string; minted: boolean } {
  const existing = request.cookies.get(VISITOR_COOKIE)?.value;
  return isVisitorId(existing) ? { vid: existing, minted: false } : { vid: newVisitorId(), minted: true };
}

function reply(vid: string, minted: boolean, body: object, status = 200): NextResponse {
  const res = NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
  if (minted) {
    res.cookies.set(VISITOR_COOKIE, vid, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 365 * 86_400 });
  }
  return res;
}

export async function GET(request: NextRequest): Promise<Response> {
  await connection();
  if (limited(clientIp(request), Date.now())) return NextResponse.json({ ok: false, error: "Slow down." }, { status: 429 });
  const { vid, minted } = identify(request);
  const keys = (request.nextUrl.searchParams.get("keys") ?? "").split(",").filter(isVisitorKey);
  try {
    return reply(vid, minted, { ok: true, id: publicVisitorId(vid), values: minted ? {} : await getValues(vid, keys) });
  } catch {
    return reply(vid, minted, { ok: true, id: publicVisitorId(vid), values: {} }); // storage hiccup: behave like "nothing saved yet"
  }
}

export async function PUT(request: NextRequest): Promise<Response> {
  await connection();
  const r = await readJson(request); // same-site JSON only
  if ("blocked" in r) return r.blocked;
  if (limited(clientIp(request), Date.now())) return NextResponse.json({ ok: false, error: "Slow down." }, { status: 429 });
  const { vid, minted } = identify(request);
  const { key, value } = r.body;
  if (!isVisitorKey(key) || !(value === null || typeof value === "string")) return reply(vid, minted, { ok: false, error: "Invalid value." }, 400);
  try {
    const out = await setValue(vid, key, value);
    return out.ok ? reply(vid, minted, { ok: true, id: publicVisitorId(vid) }) : reply(vid, minted, { ok: false, error: out.error }, 400);
  } catch {
    return reply(vid, minted, { ok: false, error: "Could not save." }, 502);
  }
}
