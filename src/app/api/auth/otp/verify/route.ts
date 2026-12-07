import type { NextRequest } from "next/server";
import { refreshAuthDb } from "@/lib/auth/store";
import { clientIp, done, failure, readJson, str } from "@/lib/auth/http";
import { verifySignInCode } from "@/lib/auth/otp";
import { setSessionCookie } from "@/lib/auth/session";

// Step 2 of code sign-in. Returns {step:"mfa", mfaToken} when the account also has an authenticator on.
export async function POST(request: NextRequest) {
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  await refreshAuthDb(); // see changes made on another server instance (trial extended, password reset)
  const out = verifySignInCode(str(r.body.email), str(r.body.code), {
    ip: clientIp(request), userAgent: request.headers.get("user-agent") ?? "", now: Date.now(), remember: r.body.remember === true,
  });
  if (!out.ok) return failure(out);
  if (out.step === "mfa") return done({ step: "mfa", mfaToken: out.mfaToken });
  if (out.step !== "done") return failure({ error: "Unexpected state.", code: "state", status: 500 }); // email codes are for admins, who never sign in here
  const res = done({ step: "done", user: out.user });
  setSessionCookie(res, out.session);
  return res;
}
