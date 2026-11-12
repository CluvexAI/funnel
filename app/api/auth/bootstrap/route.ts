import type { NextRequest } from "next/server";
import { clientIp, done, failure, readJson, str } from "@/lib/auth/http";
import { bootstrapAdmin, loginWithPassword } from "@/lib/auth/service";
import { setSessionCookie } from "@/lib/auth/session";

// Create the first admin (only works while no admin exists). In production ADMIN_BOOTSTRAP_TOKEN is required.
export async function POST(request: NextRequest) {
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const made = await bootstrapAdmin({ email: str(r.body.email), name: str(r.body.name), password: str(r.body.password), token: str(r.body.token) });
  if (!made.ok) return failure(made);
  const login = await loginWithPassword(
    { email: str(r.body.email), password: str(r.body.password) },
    { ip: clientIp(request), userAgent: request.headers.get("user-agent") ?? "", now: Date.now() },
  );
  const res = done({ user: made.user });
  if (login.ok && login.step === "done") setSessionCookie(res, login.session);
  return res;
}
