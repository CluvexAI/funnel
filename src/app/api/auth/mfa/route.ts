import type { NextRequest } from "next/server";
import { refreshAuthDb } from "@/lib/auth/store";
import { clientIp, done, failure, readJson, str } from "@/lib/auth/http";
import { loginWithMfa } from "@/lib/auth/service";
import { setSessionCookie } from "@/lib/auth/session";

// Step 2 of sign-in: authenticator code or a single-use recovery code.
export async function POST(request: NextRequest) {
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  await refreshAuthDb(); // see changes made on another server instance (e.g. a password reset)
  const out = loginWithMfa(
    { mfaToken: str(r.body.mfaToken), code: str(r.body.code) },
    { ip: clientIp(request), userAgent: request.headers.get("user-agent") ?? "", now: Date.now(), remember: r.body.remember === true },
  );
  if (!out.ok) return failure(out);
  if (out.step !== "done") return failure({ error: "Unexpected state.", code: "state", status: 500 });
  const res = done({ step: "done", user: out.user });
  setSessionCookie(res, out.session);
  return res;
}
