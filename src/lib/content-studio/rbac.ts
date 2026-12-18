// Content Studio — RBAC (plan §3, §12). Content Studio is PRIVATE: Owner role only,
// with an optional delegated Manager per client. Every API route runs `requireRole`
// server-side (not just UI hiding) and every accessor filters by portalId (tenant
// isolation). Mirrors components/pipeline/permissions.ts (CFG-14) with one enforcement
// point per route.

import type { NextRequest } from "next/server";
import { jsonError } from "@/lib/client-portals/api-helpers";
import type { AuditActorType } from "./types";

export type CsRole = "owner" | "manager" | "viewer";

export type CsPermission =
  | "studio.view"
  | "ideas.draft"
  | "items.edit"
  | "variants.edit"
  | "variants.approve"
  | "media.upload"
  | "connections.manage"
  | "publish.manage"
  | "kill_switch"
  | "brand.edit"
  | "settings.edit"
  | "research.run"
  | "flyer.view"
  | "flyer.edit";

export const MATRIX: Record<CsRole, CsPermission[]> = {
  owner: [
    "studio.view",
    "ideas.draft",
    "items.edit",
    "variants.edit",
    "variants.approve",
    "media.upload",
    "connections.manage",
    "publish.manage",
    "kill_switch",
    "brand.edit",
    "settings.edit",
    "research.run",
    "flyer.view",
    "flyer.edit",
  ],
  manager: [
    "studio.view",
    "ideas.draft",
    "items.edit",
    "variants.edit",
    "variants.approve",
    "media.upload",
    "publish.manage",
    "research.run",
    "flyer.view",
    "flyer.edit",
  ],
  viewer: ["studio.view", "flyer.view"],
};

export function roleHas(role: CsRole, permission: CsPermission): boolean {
  return MATRIX[role].includes(permission);
}

export function deniedReason(role: CsRole, permission: CsPermission): string | null {
  return roleHas(role, permission) ? null : `Role "${role}" may not ${permission}.`;
}

/** Server-side role resolution. The console has no session layer yet (see
 * lib/client-portals/user.ts) — the role defaults to owner and can be downgraded via the
 * `x-cs-role` header so delegated-manager enforcement is testable today and plugs into a
 * real identity layer later. */
export function currentRole(request?: NextRequest): CsRole {
  const raw = (process.env.CS_ROLE || request?.headers.get("x-cs-role") || "owner").toLowerCase();
  return raw === "manager" || raw === "viewer" ? raw : "owner";
}

export function currentActor(request?: NextRequest): { actor: string; actorType: AuditActorType } {
  return { actor: `cs:${currentRole(request)}`, actorType: "user" };
}

export type RoleGuard = { ok: true; role: CsRole } | { ok: false; response: Response };

/** Route enforcement point: role check before any tenant-scoped work. */
export function requireRole(request: NextRequest, permission: CsPermission): RoleGuard {
  const role = currentRole(request);
  const denied = deniedReason(role, permission);
  if (denied) return { ok: false, response: jsonError(denied, "forbidden", 403) };
  return { ok: true, role };
}
