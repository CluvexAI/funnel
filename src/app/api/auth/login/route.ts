import type { NextRequest } from "next/server";
import { clientIp, done, failure, readJson, str } from "@/lib/auth/http";
import { loginWithPassword } from "@/lib/auth/service";
import { refreshAuthDb } from "@/lib/auth/store";
import { setSessionCookie } from "@/lib/auth/session";

// Step 1 of sign-in. Returns {step:"mfa", mfaToken} when the account has an authenticator on, or {step:"email-code", mfaToken, sentTo}
// when an admin must enter the code just emailed (POST /api/auth/admin-otp).
export async function POST(request: NextRequest) {
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  await refreshAuthDb(); // see changes made on another server instance (e.g. a password reset)
  const out = await loginWithPassword(
    { email: str(r.body.email), password: str(r.body.password) },
    { ip: clientIp(request), userAgent: request.headers.get("user-agent") ?? "", now: Date.now(), remember: r.body.remember === true },
  );
  if (!out.ok) return failure(out);
  if (out.step === "mfa") return done({ step: "mfa", mfaToken: out.mfaToken });
  if (out.step === "email-code") return done({ step: "email-code", mfaToken: out.mfaToken, sentTo: out.sentTo });
  const res = done({ step: "done", user: out.user });
  setSessionCookie(res, out.session);
  return res;
}
