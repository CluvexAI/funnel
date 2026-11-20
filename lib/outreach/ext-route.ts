import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { ownsCaptureToken } from "@/lib/outreach/extras";
import { publicRoute } from "@/lib/workspace-guard";

const recent = new Map<string, number[]>();
export const tokenOf = (request: NextRequest): string => (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
/** Same bearer token as LinkedIn capture. 60 calls a minute per token. */
export function throttled(token: string, max = 60): boolean {
  const now = Date.now();
  const hits = (recent.get(token) ?? []).filter((t) => now - t < 60_000);
  hits.push(now); recent.set(token, hits);
  if (recent.size > 500) recent.clear();
  return hits.length > max;
}
export const probe = (request: NextRequest) => { const t = tokenOf(request); return () => ownsCaptureToken(t); };
export const refuse = () => failure({ error: "Capture isn't set up or the token was revoked.", code: "forbidden", status: 401 });
export { connection, done, failure, publicRoute };
