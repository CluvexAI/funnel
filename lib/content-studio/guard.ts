// Content Studio — route guard (plan §3, §12). Every API route runs this server-side:
// RBAC permission check + tenant (portal) scoping. UI hiding is never the enforcement.

import type { NextRequest } from "next/server";
import { jsonError } from "@/lib/client-portals/api-helpers";
import { requireRole, type CsPermission, type CsRole } from "./rbac";

export type CsGuard = { ok: true; portalId: string; role: CsRole } | { ok: false; response: Response };

export function guardCs(request: NextRequest, portalId: string, permission: CsPermission): CsGuard {
  if (!portalId || portalId.trim().length === 0) {
    return { ok: false, response: jsonError("Missing client id.", "bad_request", 400) };
  }
  const role = requireRole(request, permission);
  if (!role.ok) return role;
  return { ok: true, portalId, role: role.role };
}
