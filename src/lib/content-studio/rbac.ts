// Content Studio — RBAC (plan §3, §12). Content Studio is PRIVATE: Owner role only,
// with an optional delegated Manager per client. Every API route runs `requireRole`
// server-side (not just UI hiding) and every accessor filters by portalId (tenant
// isolation). Mirrors components/pipeline/permissions.ts (CFG-14) with one enforcement
// point per route.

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

/** Server-side role. Whoever passes the sign-in and tenant checks (lib/content-studio/guard.ts) is the owner; the CS_ROLE
 * env var can only lower that. Never taken from the request: a browser must not choose its own role. */
export function currentRole(): CsRole {
  const raw = (process.env.CS_ROLE || "owner").toLowerCase();
  return raw === "manager" || raw === "viewer" ? raw : "owner";
}

export function currentActor(): { actor: string; actorType: AuditActorType } {
  return { actor: `cs:${currentRole()}`, actorType: "user" };
}

export type RoleGuard = { ok: true; role: CsRole } | { ok: false; response: Response };

/** The permission half of the route check. Routes call guardCs, which also checks sign-in and the client. */
export function requireRole(permission: CsPermission): RoleGuard {
  const role = currentRole();
  const denied = deniedReason(role, permission);
  if (denied) return { ok: false, response: jsonError(denied, "forbidden", 403) };
  return { ok: true, role };
}
