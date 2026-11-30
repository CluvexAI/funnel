// Facebook re-auth — pure decision logic (recent-sign-in window, status derivation,
// Graph error classification). No I/O so it is fully unit-testable.

export interface TokenRecordLike {
  fbUserId: string;
  expiresAt: number; // epoch ms
  reauthenticatedAt: number; // epoch ms
  adAccountIds: string[];
}

/** Is the last re-authentication inside the freshness window? (default 15 minutes) */
export function isRecentReauth(
  reauthenticatedAt: number,
  now: number,
  windowMinutes: number,
): boolean {
  if (!reauthenticatedAt || !Number.isFinite(reauthenticatedAt)) return false;
  const windowMs = Math.max(windowMinutes, 0) * 60_000;
  return now - reauthenticatedAt >= 0 && now - reauthenticatedAt <= windowMs;
}

export function isTokenValid(expiresAt: number, now: number): boolean {
  return !!expiresAt && expiresAt > now;
}

export type GateStatus =
  | { state: "disconnected" }
  | { state: "token_expired" }
  | { state: "needs_reauth"; reason: string }
  | { state: "ready"; adAccountIds: string[] };

/** What the launch gate should do given the stored token record. */
export function deriveGateStatus(
  record: TokenRecordLike | null,
  now: number,
  windowMinutes: number,
): GateStatus {
  if (!record) return { state: "disconnected" };
  if (!isTokenValid(record.expiresAt, now)) return { state: "token_expired" };
  if (!isRecentReauth(record.reauthenticatedAt, now, windowMinutes)) {
    return {
      state: "needs_reauth",
      reason: "The last Facebook sign-in is older than the freshness window — a fresh sign-in is required before launching ads.",
    };
  }
  return { state: "ready", adAccountIds: record.adAccountIds ?? [] };
}

export interface GraphErrorInfo {
  /** Marketing API error 190 (expired/invalid token) or 102 (session revoked). */
  tokenDead: boolean;
  /** User removed the permission from their Facebook settings. */
  permissionLost: boolean;
  message: string;
}

/** Classify Graph API error responses (plan edge cases: 190 and 102). */
export function classifyGraphError(status: number, body: unknown): GraphErrorInfo {
  const err =
    body && typeof body === "object" && "error" in body
      ? ((body as { error?: { code?: number; error_subcode?: number; message?: string; type?: string; error_user_msg?: string } }).error ?? {})
      : {};
  const code = err.code ?? status;
  // Meta sends both a generic `message` ("Invalid parameter") and a human-readable
  // `error_user_msg` — surface the specific one when present.
  const userMsg = (err as { error_user_msg?: string }).error_user_msg;
  const message = userMsg || err.message || `Graph API error (HTTP ${status})`;
  const tokenDead = code === 190 || code === 102 || status === 401;
  const permissionLost =
    code === 200 || // Permissions error
    /permission/i.test(message);
  return { tokenDead, permissionLost, message };
}

export interface CallbackCheck {
  ok: boolean;
  error?: string;
}

/** Validate the OAuth callback against the session values (CSRF protection). */
export function validateCallbackState(
  session: { state?: string } | null,
  query: { state?: string | null; error?: string | null; code?: string | null },
): CallbackCheck {
  if (!session || !session.state) {
    return { ok: false, error: "No authentication session found — please start again." };
  }
  if (query.error) {
    return {
      ok: false,
      error:
        query.error === "access_denied"
          ? "Facebook permission denied — the requested permissions were not granted."
          : `Facebook returned an error: ${query.error}`,
    };
  }
  if (!query.state || query.state !== session.state) {
    return { ok: false, error: "Invalid OAuth state — possible CSRF. Please start again." };
  }
  if (!query.code) {
    return { ok: false, error: "Facebook did not return an authorization code." };
  }
  return { ok: true };
}
