import type { NextRequest } from "next/server";
import { refreshAuthDb } from "@/lib/auth/store";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { changePassword } from "@/lib/auth/service";
import { sessionFromRequest } from "@/lib/auth/session";

// Change your own password (also the forced change after an admin-issued temporary password).
// Ends every other session of this account; this one stays signed in.
export async function POST(request: NextRequest) {
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  await refreshAuthDb(); // see changes made on another server instance (e.g. a password reset)
  const s = sessionFromRequest(request);
  if (!s) return failure({ error: "Sign in required.", code: "unauthenticated", status: 401 });
  const out = await changePassword(s.user.id, { current: str(r.body.current), next: str(r.body.next) }, s.session.id);
  return out.ok ? done({}) : failure(out);
}
