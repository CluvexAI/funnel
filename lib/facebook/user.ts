// Facebook — the acting user, read from the signed-in session (lib/auth/actor.ts). Never trusted from the client.
// Each admin has their own connection. The single connection made before sign-in existed (stored under
// "u_admin") is handed to the primary admin the first time they use it.

import { LEGACY_USER_ID, currentActor, isPrimaryAdmin } from "@/lib/auth/actor";
import { moveRecord } from "./store";

export const DEMO_USER_ID = LEGACY_USER_ID;

export async function currentUserId(): Promise<string> {
  const actor = await currentActor();
  if (!actor.legacyOpen && actor.kind === "admin" && isPrimaryAdmin(actor.userId)) moveRecord(LEGACY_USER_ID, actor.userId);
  return actor.userId;
}
