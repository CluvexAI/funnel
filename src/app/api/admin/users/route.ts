import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { createUser, listUsers } from "@/lib/auth/service";
import { guard } from "@/lib/auth/session";

export function GET(request: NextRequest) {
  const g = guard(request, ["admin"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  return done({ users: listUsers() });
}

// Admin creates an account; the response carries the one-time temporary password.
export async function POST(request: NextRequest) {
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const g = guard(request, ["admin"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const out = await createUser({
    kind: str(r.body.kind) as "admin" | "reseller" | "client",
    email: str(r.body.email),
    name: str(r.body.name),
    resellerId: str(r.body.resellerId) || null,
    portalId: str(r.body.portalId) || null,
  });
  return out.ok ? done({ user: out.user, temporaryPassword: out.temporaryPassword }) : failure(out);
}
