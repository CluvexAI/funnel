// Who may touch a private file: admins any file; a reseller only files that belong to their own reseller record.
// `user === null` is the pre-first-admin "legacy open" state (see lib/auth/session.ts guard).

import type { AuthUser } from "@/lib/auth/store";
import type { PrivateFileRecord } from "./private-store";

export function canAccessFile(user: AuthUser | null, record: Pick<PrivateFileRecord, "ownerKind" | "ownerId">): boolean {
  if (user === null) return true;
  if (user.kind === "admin") return true;
  return user.kind === "reseller" && record.ownerKind === "reseller" && !!user.resellerId && user.resellerId === record.ownerId;
}

/** The owner an upload is filed under: resellers always their own record; admins whatever they choose. */
export function resolveOwner(user: AuthUser | null, requestedOwnerId: string): { ownerKind: "reseller" | "admin"; ownerId: string } | null {
  if (user && user.kind === "reseller") return user.resellerId ? { ownerKind: "reseller", ownerId: user.resellerId } : null;
  return requestedOwnerId ? { ownerKind: "reseller", ownerId: requestedOwnerId } : null;
}
