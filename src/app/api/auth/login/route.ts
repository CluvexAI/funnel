import type { NextRequest } from "next/server";
import { clientIp, done, failure, readJson, str } from "@/lib/auth/http";
import { loginWithPassword } from "@/lib/auth/service";
import { setSessionCookie } from "@/lib/auth/session";

// Step 1 of sign-in. Returns {step:"mfa", mfaToken} when the account has two-step sign-in on.
export async function POST(request: NextRequest) {
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const out = await loginWithPassword(
    { email: str(r.body.email), password: str(r.body.password) },
    { ip: clientIp(request), userAgent: request.headers.get("user-agent") ?? "", now: Date.now(), remember: r.body.remember === true },
  );
  if (!out.ok) return failure(out);
  if (out.step === "mfa") return done({ step: "mfa", mfaToken: out.mfaToken });
  const res = done({ step: "done", user: out.user });
  setSessionCookie(res, out.session);
  return res;
}
