// The one function every owner-side route calls first: checks sign-in, reads the workspace from the account (never from
// the request), and refuses suspended or expired resellers on every tool, not only on the dashboard.

import type { NextRequest } from "next/server";
import { failure } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import type { AuthUser, UserKind } from "@/lib/auth/store";
import { accessRefusal, heldKind } from "@/lib/admin/access";
import { workspaceOf, type WorkspaceId } from "@/lib/workspace";

export type WorkspaceAccess = { ok: true; ws: WorkspaceId; user: AuthUser | null } | { ok: false; response: Response };

/** Why this account may not use the tools right now, or null when it may. */
export function toolsBlockedReason(u: Pick<AuthUser, "kind" | "accountState" | "resellerId">): string | null {
  if (u.kind !== "reseller") return null;
  if (!u.resellerId) return "This account isn't linked to a reseller.";
  if (u.accountState === "suspended") return "This account is suspended.";
  if (u.accountState === "expired") return "This account has expired. Renew to use the tools again.";
  return null;
}

export function workspaceGuard(request: NextRequest, kinds: UserKind[] = ["admin", "reseller"]): WorkspaceAccess {
  const g = guard(request, kinds);
  if (!g.ok) return { ok: false, response: failure({ error: g.error, code: "forbidden", status: g.status }) };
  if (g.user) {
    const why = toolsBlockedReason(g.user);
    if (why) return { ok: false, response: failure({ error: why, code: "forbidden", status: 403 }) };
    // The admin's switches for this reseller: held (paused / blocked) or this tool switched off.
    const off = g.user.kind === "reseller" ? accessRefusal(g.user.resellerId, g.user.accountState, request.nextUrl.pathname) : null;
    if (off) return { ok: false, response: failure({ error: off, code: "forbidden", status: 403 }) };
  }
  return { ok: true, ws: workspaceOf(g.user), user: g.user };
}

// ─── Route wrappers ─────────────────────────────────────────────────────────

import { runInWorkspace, findWorkspace } from "@/lib/workspace-context";

type Handler<A extends unknown[]> = (request: NextRequest, ...rest: A) => Promise<Response> | Response;

/** Owner-side route: signed-in admin or reseller, runs inside that account's workspace. */
export function ownerRoute<A extends unknown[]>(handler: Handler<A>, kinds: UserKind[] = ["admin", "reseller"]): (request: NextRequest, ...rest: A) => Promise<Response> {
  return async (request, ...rest) => {
    const a = workspaceGuard(request, kinds);
    if (!a.ok) return a.response;
    return runInWorkspace(a.ws, () => handler(request, ...rest));
  };
}

/**
 * Public route (student, webinar, booking, bio, pay pages): no sign-in. `probeFor` returns a function that says whether a
 * workspace owns what the visitor asked for (usually "does this slug exist here"); the handler then runs inside the
 * owning workspace. When nobody owns it the handler runs in the agency's workspace and finds nothing, as before.
 */
export function publicRoute<A extends unknown[]>(
  probeFor: (request: NextRequest, ...rest: A) => Promise<() => unknown> | (() => unknown),
  handler: Handler<A>,
): (request: NextRequest, ...rest: A) => Promise<Response> {
  return async (request, ...rest) => {
    const probe = await Promise.resolve(probeFor(request, ...rest));
    const ws = findWorkspace(probe);
    // A blocked reseller's public pages show an unavailable notice (a paused one keeps them live).
    if (heldKind(ws ?? null) === "blocked") return Response.json({ ok: false, error: "This page is unavailable." }, { status: 503 });
    return runInWorkspace(ws ?? null, () => handler(request, ...rest));
  };
}
