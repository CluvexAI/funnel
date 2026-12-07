import type { NextRequest } from "next/server";
import { refreshAuthDb } from "@/lib/auth/store";
import { clientIp, done, failure, readJson, str } from "@/lib/auth/http";
import { redeemPasswordReset } from "@/lib/auth/recovery";
import { clearSessionCookie } from "@/lib/auth/session";

const attempts = new Map<string, number[]>();

// Choose a new password with an emailed link. Ends every session of the account; two-step stays on.
export async function POST(request: NextRequest) {
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  await refreshAuthDb(); // see changes made on another server instance (e.g. a password reset)
  const now = Date.now(), ip = clientIp(request);
  const recent = (attempts.get(ip) ?? []).filter((t) => now - t < 15 * 60_000);
  if (recent.length >= 20) return failure({ error: "Too many attempts. Try again in a few minutes.", code: "throttled", status: 429 });
  attempts.set(ip, [...recent, now]);
  const out = await redeemPasswordReset(str(r.body.token), str(r.body.password), now);
  if (!out.ok) return failure(out);
  const res = done({});
  clearSessionCookie(res);
  return res;
}
