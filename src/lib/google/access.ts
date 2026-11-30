// Google API access — one place that hands back a usable access token: it
// returns the stored token while fresh, refreshes it in place when expired
// (offline access), and clears the grant when the refresh itself dies. Shared
// by every Google API route so the refresh logic lives in exactly one place.

import { GoogleApiError, refreshAccessToken } from "./oauth";
import {
  deleteToken,
  getRecord,
  revealAccessToken,
  revealRefreshToken,
  saveToken,
  type GoogleTokenRecord,
} from "./store";
import { currentUserId } from "./user";

/** The stored grant for the acting user (server-side, encrypted at rest). */
export async function storedRecord(): Promise<GoogleTokenRecord | null> {
  return getRecord(await currentUserId());
}

/** A usable access token, or null when the grant is unusable (and cleared). */
export async function freshAccessToken(record: GoogleTokenRecord): Promise<string | null> {
  if (Date.now() < record.expiresAt) return revealAccessToken(record);
  if (!record.encryptedRefreshToken) return null;
  try {
    const tokens = await refreshAccessToken(revealRefreshToken(record));
    saveToken({
      userId: record.userId,
      googleUserId: record.googleUserId,
      email: record.email,
      name: record.name,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken ?? revealRefreshToken(record),
      expiresAt: tokens.expiresAt,
      scopes: record.scopes,
      customerIds: record.customerIds,
    });
    return tokens.accessToken;
  } catch (e) {
    // Expired or revoked grant — clear it so the client can prompt a fresh sign-in.
    if (e instanceof GoogleApiError && e.info.tokenDead) deleteToken(record.userId);
    return null;
  }
}
