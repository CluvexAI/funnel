// POST /api/google/disconnect — deletes the stored tokens and revokes the grant at
// Google (oauth2.googleapis.com/revoke) where possible. Tokens never leave the server.

import { NextResponse } from "next/server";
import { deleteToken, getRecord, revealAccessToken, revealRefreshToken } from "@/lib/google/store";
import { GoogleApiError, revokeToken } from "@/lib/google/oauth";
import { currentUserId } from "@/lib/google/user";

export async function POST(): Promise<Response> {
  const userId = (await currentUserId());
  const record = getRecord(userId);
  let revokedAtProvider = false;
  let warning: string | undefined;

  if (record) {
    try {
      // Revoking the refresh token kills the whole grant; fall back to the access token.
      const token = record.encryptedRefreshToken ? revealRefreshToken(record) : revealAccessToken(record);
      await revokeToken(token);
      revokedAtProvider = true;
    } catch (e) {
      // Best effort: local deletion always happens. Surface non-token errors as warnings.
      warning =
        e instanceof GoogleApiError && e.info.tokenDead
          ? "Token was already invalid at Google — local copy deleted."
          : "Could not revoke at Google (local copy deleted anyway).";
    }
  }

  deleteToken(userId);
  return NextResponse.json({ ok: true, revokedAtProvider, warning });
}
