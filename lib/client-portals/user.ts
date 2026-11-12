// Client Portals — the signed-in agency user, read from the session cookie (lib/auth/actor.ts).
// Never trusted from the client. Before the first admin exists (development only) it falls back to the demo ids.

import { LEGACY_AGENCY_ID, LEGACY_USER_ID, currentActor } from "@/lib/auth/actor";

export const DEMO_AGENCY_ID = LEGACY_AGENCY_ID;
export const DEMO_USER_ID = LEGACY_USER_ID;

export async function currentAgencyId(): Promise<string> {
  return (await currentActor()).agencyId;
}

export async function currentUserId(): Promise<string> {
  return (await currentActor()).userId;
}

/** Permission gate for the access-code reveal control (CP-4): admins and resellers, never client accounts. */
export async function canRevealCode(): Promise<boolean> {
  const a = await currentActor();
  return a.kind === "admin" || a.kind === "reseller";
}
