// Workspaces: each reseller has their own data space (lead magnets, funnels, builder pages, pipeline and CRM), so one
// reseller never sees another's, or the agency's. The agency (admin) workspace is `null` and keeps the original
// documents unchanged. The workspace id is always taken from the signed-in account, never from the request.

import { getAuthDb } from "@/lib/auth/store";

export type WorkspaceId = string | null;

export const workspaceOf = (u: { kind: string; resellerId: string | null } | null | undefined): WorkspaceId =>
  u && u.kind === "reseller" ? u.resellerId : null;

/** Document-name-safe form of a workspace id. */
export const safeWs = (ws: string): string => ws.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80);

/** Reseller workspaces that have a login (the only ones that can hold pages). */
export function resellerWorkspaces(): string[] {
  return [...new Set(getAuthDb().users.filter((u) => u.kind === "reseller" && u.resellerId).map((u) => u.resellerId as string))];
}
