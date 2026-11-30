// Admin-only route wrapper for the control center: password + authenticator sign-in as everywhere, admin kind only.
// Gives the handler the acting admin (for the audit log).

import type { NextRequest } from "next/server";
import { failure } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import type { Actor } from "./workspaces";

type Handler<A extends unknown[]> = (request: NextRequest, actor: Actor, ...rest: A) => Promise<Response> | Response;

export function adminRoute<A extends unknown[]>(handler: Handler<A>): (request: NextRequest, ...rest: A) => Promise<Response> {
  return async (request, ...rest) => {
    const g = guard(request, ["admin"]);
    if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
    // Before the first admin exists (development only) the console is open and acts as the legacy admin.
    const actor: Actor = g.user ? { id: g.user.id, email: g.user.email } : { id: "u_admin", email: "admin (setup)" };
    return handler(request, actor, ...rest);
  };
}
