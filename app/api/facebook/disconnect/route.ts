// POST /api/facebook/disconnect — deletes the stored token and revokes the grant at
// Facebook (DELETE /me/permissions) where possible. Tokens never leave the server.

import { NextResponse } from "next/server";
import { deleteToken, getRecord, revealToken } from "@/lib/facebook/store";
import { revokePermissions, FacebookApiError } from "@/lib/facebook/graph";
import { currentUserId } from "@/lib/facebook/user";

export async function POST(): Promise<Response> {
  const userId = (await currentUserId());
  const record = getRecord(userId);
  let revokedAtProvider = false;
  let warning: string | undefined;

  if (record) {
    try {
      await revokePermissions(revealToken(record));
      revokedAtProvider = true;
    } catch (e) {
      // Best effort: local deletion always happens. Surface non-token errors as warnings.
      warning =
        e instanceof FacebookApiError && e.info.tokenDead
          ? "Token was already invalid at Facebook — local copy deleted."
          : "Could not revoke at Facebook (local copy deleted anyway).";
    }
  }

  deleteToken(userId);
  return NextResponse.json({ ok: true, revokedAtProvider, warning });
}
