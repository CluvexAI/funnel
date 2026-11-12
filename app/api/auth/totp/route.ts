import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { beginTotp, confirmTotp, disableTotp } from "@/lib/auth/service";
import { sessionFromRequest } from "@/lib/auth/session";

// Two-step sign-in for the signed-in user:
//   {action:"begin"}                      -> secret + otpauth URI for the authenticator app
//   {action:"confirm", code}              -> turns it on, returns recovery codes (shown once)
//   {action:"disable", password, code}    -> turns it off (needs password and a current or recovery code)
export async function POST(request: NextRequest) {
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const s = sessionFromRequest(request);
  if (!s) return failure({ error: "Sign in required.", code: "unauthenticated", status: 401 });
  const action = str(r.body.action);
  if (action === "begin") {
    const out = beginTotp(s.user.id);
    return out.ok ? done({ secret: out.secret, uri: out.uri }) : failure(out);
  }
  if (action === "confirm") {
    const out = confirmTotp(s.user.id, str(r.body.code));
    return out.ok ? done({ recoveryCodes: out.recoveryCodes }) : failure(out);
  }
  if (action === "disable") {
    const out = await disableTotp(s.user.id, { password: str(r.body.password), code: str(r.body.code) }, s.session.id);
    return out.ok ? done({}) : failure(out);
  }
  return failure({ error: "Unknown action.", code: "action", status: 400 });
}
