// Public lead capture: landing pages and builder forms post here instead of writing the CRM from the visitor's
// browser. The lead is stored in InsForge immediately (the "crm-inbox" document) and the console files it into
// the pipeline. Open to the internet by design, so it is size- and rate-limited and whitelists every field.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { clientIp } from "@/lib/auth/http";
import { appendCapture } from "@/lib/crm/store";

const MAX_BODY = 30_000;
const perIp = new Map<string, number[]>();
const global_: number[] = [];

function over(list: number[], now: number, windowMs: number, max: number): boolean {
  while (list.length && now - list[0] > windowMs) list.shift();
  if (list.length >= max) return true;
  list.push(now);
  return false;
}

export async function POST(request: NextRequest): Promise<Response> {
  await connection();
  const now = Date.now();
  const ip = clientIp(request);
  if (perIp.size > 5000) perIp.clear();
  const mine = perIp.get(ip) ?? [];
  perIp.set(ip, mine);
  if (over(mine, now, 60_000, 15) || over(global_, now, 60_000, 300)) return NextResponse.json({ ok: false, error: "Too many submissions. Try again in a minute." }, { status: 429 });

  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return NextResponse.json({ ok: false, error: "Submission too large." }, { status: 413 });
  let body: unknown;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY) return NextResponse.json({ ok: false, error: "Submission too large." }, { status: 413 });
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid submission." }, { status: 400 });
  }
  const out = appendCapture(body, now);
  return out.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ ok: false, error: out.error }, { status: out.status });
}
