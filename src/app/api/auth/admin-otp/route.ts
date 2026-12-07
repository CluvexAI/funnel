import type { NextRequest } from "next/server";
import { refreshAuthDb } from "@/lib/auth/store";
import { resendAdminCode, verifyAdminCode } from "@/lib/auth/admin-otp";
import { clientIp, done, failure, readJson, str } from "@/lib/auth/http";
import { ipHit, ipWait } from "@/lib/auth/service";
import { setSessionCookie } from "@/lib/auth/session";

// Step 2 of admin sign-in: the 6-digit code emailed after the password. {mfaToken, code} signs in; {mfaToken, resend: true} emails a new code.
export async function POST(request: NextRequest) {
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  await refreshAuthDb(); // see changes made on another server instance (e.g. a password reset)
  const ip = clientIp(request), now = Date.now();
  const wait = ipWait(ip, now);
  if (wait) return failure({ status: 429, code: "throttled", error: `Too many attempts from this address. Try again in ${wait}s.`, retryInMs: wait * 1000 });
  ipHit(ip, now);
  if (r.body.resend === true) {
    const out = await resendAdminCode(str(r.body.mfaToken), now);
    if (!out.ok) return failure(out);
    return done({ step: "email-code", mfaToken: out.mfaToken, sentTo: out.sentTo });
  }
  const out = verifyAdminCode({ mfaToken: str(r.body.mfaToken), code: str(r.body.code) }, { ip, userAgent: request.headers.get("user-agent") ?? "", now, remember: r.body.remember === true });
  if (!out.ok) return failure(out);
  if (out.step !== "done") return failure({ error: "Unexpected state.", code: "state", status: 500 });
  const res = done({ step: "done", user: out.user });
  setSessionCookie(res, out.session);
  return res;
}
