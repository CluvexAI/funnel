// Route plumbing for the identity endpoints: same-site JSON only, client address, uniform error shape.

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { sameSiteJson } from "@/lib/twilio/http";

export function clientIp(request: NextRequest): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "local";
}

export async function readJson(request: NextRequest): Promise<{ body: Record<string, unknown> } | { blocked: Response }> {
  const blocked = sameSiteJson(request);
  if (blocked) return { blocked };
  try {
    const body = await request.json();
    return { body: body && typeof body === "object" ? (body as Record<string, unknown>) : {} };
  } catch {
    return { body: {} };
  }
}

export const str = (v: unknown): string => (typeof v === "string" ? v : "");

export function failure(f: { error: string; code: string; status: number; retryInMs?: number }): Response {
  const res = NextResponse.json({ ok: false, error: f.error, code: f.code, retryInMs: f.retryInMs }, { status: f.status });
  if (f.retryInMs) res.headers.set("Retry-After", String(Math.ceil(f.retryInMs / 1000)));
  res.headers.set("Cache-Control", "no-store");
  return res;
}

export function done(body: object, init?: ResponseInit): NextResponse {
  const res = NextResponse.json({ ok: true, ...body }, init);
  res.headers.set("Cache-Control", "no-store");
  return res;
}
