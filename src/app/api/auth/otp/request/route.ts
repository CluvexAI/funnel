import type { NextRequest } from "next/server";
import { refreshAuthDb } from "@/lib/auth/store";
import { clientIp, done, failure, readJson, str } from "@/lib/auth/http";
import { requestSignInCode } from "@/lib/auth/otp";

// Step 1 of code sign-in. Always the same answer, whether or not the email can sign in.
export async function POST(request: NextRequest) {
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  await refreshAuthDb(); // see changes made on another server instance (trial extended, password reset)
  const out = requestSignInCode(str(r.body.email), { ip: clientIp(request), now: Date.now() });
  if (!out.ok) return failure(out);
  return done({ message: "If that email has an account, a code is on its way." });
}
