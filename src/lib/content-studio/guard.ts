// Content Studio — route guard (plan §3, §12). Every API route runs this server-side: who is asking (sign-in), whether
// this client is theirs (tenant), then the RBAC permission. UI hiding is never the enforcement.
//
// Who may use a client's studio: an admin, the reseller whose agency owns the portal, or the portal's owner (the code-gate
// session of /p/[slug]). Like the rest of the app it stays open before the first admin exists, in development only.

import type { NextRequest } from "next/server";
import { jsonError } from "@/lib/client-portals/api-helpers";
import { verifyOwnerSession } from "@/lib/client-portals/sessions";
import { findPortal, getPortalsDb } from "@/lib/client-portals/store";
import { workspaceGuard } from "@/lib/workspace-guard";
import { requireRole, type CsPermission, type CsRole } from "./rbac";

export type CsGuard = { ok: true; portalId: string; role: CsRole } | { ok: false; response: Response };

/** null when this request may act for this client, otherwise the refusal to send. */
function refusal(request: NextRequest, portalId: string): Response | null {
  const account = workspaceGuard(request);
  if (account.ok && !account.user) return null; // development, before the first admin exists

  const db = getPortalsDb();
  const portal = findPortal(db, portalId);
  const live = portal && portal.status !== "deleted" ? portal : null;
  if (account.ok && account.user && live) {
    if (account.user.kind === "admin" || live.agencyId === account.user.resellerId) return null;
  }
  if (live && verifyOwnerSession(db, request, live).ok) return null;

  // Signed in but not their client: the same answer whether or not the portal exists.
  return account.ok ? jsonError("You don't have access to this.", "forbidden", 403) : account.response;
}

export function guardCs(request: NextRequest, portalId: string, permission: CsPermission): CsGuard {
  if (!portalId || portalId.trim().length === 0) {
    return { ok: false, response: jsonError("Missing client id.", "bad_request", 400) };
  }
  const refused = refusal(request, portalId);
  if (refused) return { ok: false, response: refused };
  const role = requireRole(permission);
  if (!role.ok) return role;
  return { ok: true, portalId, role: role.role };
}
