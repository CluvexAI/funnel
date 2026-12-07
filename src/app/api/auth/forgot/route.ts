import type { NextRequest } from "next/server";
import { refreshAuthDb } from "@/lib/auth/store";
import { clientIp, done, failure, readJson, str } from "@/lib/auth/http";
import { requestPasswordReset } from "@/lib/auth/recovery";

// "Forgot password": always answers the same way whether or not the address has an account.
export async function POST(request: NextRequest) {
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  await refreshAuthDb(); // see changes made on another server instance (e.g. a password reset)
  const out = await requestPasswordReset(str(r.body.email), { ip: clientIp(request), now: Date.now() });
  if (!out.ok) return failure(out);
  return done({ message: "If that email has an account, a reset link is on its way. It works once and expires in 30 minutes." });
}
