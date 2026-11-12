import type { NextRequest } from "next/server";
import { confirmVerificationCode, sendVerificationCode } from "@/lib/auth/email-verify";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { sessionFromRequest } from "@/lib/auth/session";
import { toPublic } from "@/lib/auth/service";

// Email verification for the signed-in account. send: mail a 6-digit code to the account's own address.
// confirm: check the code. Works while the account is otherwise locked out (it is how it gets unlocked).
export async function POST(request: NextRequest) {
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const s = sessionFromRequest(request);
  if (!s) return failure({ status: 401, code: "auth", error: "Sign in required." });
  const action = str(r.body.action);
  if (action === "send") {
    const out = await sendVerificationCode(s.user.id);
    if (!out.ok) return failure(out);
    return done({ message: `We sent a 6-digit code to ${s.user.email}.`, alreadyVerified: !!out.alreadyVerified });
  }
  if (action === "confirm") {
    const out = confirmVerificationCode(s.user.id, str(r.body.code));
    if (!out.ok) return failure(out);
    const fresh = sessionFromRequest(request);
    return done({ message: "Email verified.", user: fresh ? toPublic(fresh.user) : null });
  }
  return failure({ status: 400, code: "action", error: "Unknown action." });
}
