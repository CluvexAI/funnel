// Client Portals — shared route-handler helpers (Next.js 16: params arrive as a
// Promise, and every handler starts with `await connection()` so cacheComponents
// never freezes store reads into a prerender).

import { NextResponse, type NextRequest } from "next/server";

export function jsonError(error: string, code: string, status: number): Response {
  return NextResponse.json({ error, code }, { status });
}

export function jsonOk(payload: Record<string, unknown> = {}): Response {
  return NextResponse.json({ ok: true, ...payload });
}

export type BodyResult<T> = { ok: true; body: T } | { ok: false; response: Response };

export async function readJsonBody<T extends object>(request: NextRequest): Promise<BodyResult<T>> {
  try {
    const body = (await request.json()) as T;
    if (!body || typeof body !== "object") {
      return { ok: false, response: jsonError("Invalid JSON payload.", "bad_request", 400) };
    }
    return { ok: true, body };
  } catch {
    return { ok: false, response: jsonError("Invalid JSON payload.", "bad_request", 400) };
  }
}

export function clientIp(request: NextRequest): string {
  const fwd = request.headers.get("x-forwarded-for");
  return (fwd?.split(",")[0] ?? "").trim() || "127.0.0.1";
}

export async function routeParams<T extends Record<string, string>>(params: Promise<T>): Promise<T> {
  return params;
}
