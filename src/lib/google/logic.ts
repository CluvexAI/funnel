// Google sign-in — pure decision logic (callback validation, Google error
// classification, gate status derivation, customer-id formatting). No I/O so it is
// fully unit-testable.

export interface GoogleErrorInfo {
  /** OAuth `invalid_grant` / `invalid_client`, or Google Ads `UNAUTHENTICATED`/401. */
  tokenDead: boolean;
  /** OAuth `access_denied`, or Google Ads `PERMISSION_DENIED`/403. */
  permissionLost: boolean;
  message: string;
}

/**
 * Classify Google API error responses. Two shapes exist:
 *  • OAuth token endpoint:  { error: "invalid_grant", error_description: "…" }
 *  • Google Ads API:        { error: { code: 403, message: "…", status: "PERMISSION_DENIED" } }
 */
export function classifyGoogleError(status: number, body: unknown): GoogleErrorInfo {
  const raw =
    body && typeof body === "object" && "error" in body
      ? (body as { error?: unknown }).error
      : undefined;

  let code = "";
  let message = "";
  if (typeof raw === "string") {
    code = raw;
    const desc = (body as { error_description?: string }).error_description;
    message = desc || `Google OAuth error: ${raw}`;
  } else if (raw && typeof raw === "object") {
    const err = raw as { code?: number; message?: string; status?: string };
    code = err.status ?? (err.code != null ? String(err.code) : "");
    message = err.message || `Google API error (HTTP ${status})`;
  } else {
    message = `Google API error (HTTP ${status})`;
  }

  const tokenDead = code === "invalid_grant" || code === "invalid_client" || code === "UNAUTHENTICATED" || status === 401;
  const permissionLost = code === "access_denied" || code === "PERMISSION_DENIED" || status === 403;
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
          ? "Google permission denied — the requested permissions were not granted."
          : `Google returned an error: ${query.error}`,
    };
  }
  if (!query.state || query.state !== session.state) {
    return { ok: false, error: "Invalid OAuth state — possible CSRF. Please start again." };
  }
  if (!query.code) {
    return { ok: false, error: "Google did not return an authorization code." };
  }
  return { ok: true };
}

export interface GoogleTokenRecordLike {
  /** Access-token expiry, epoch ms. */
  expiresAt: number;
  /** Offline access was granted (refresh token stored) — survives access-token expiry. */
  hasRefreshToken: boolean;
  customerIds: string[];
  email: string;
}

export type GoogleGateStatus =
  | { state: "disconnected" }
  | { state: "token_expired" }
  | { state: "ready"; customerIds: string[]; email: string };

/** What the connect gate should do given the stored token record. */
export function deriveGoogleStatus(record: GoogleTokenRecordLike | null, now: number): GoogleGateStatus {
  if (!record) return { state: "disconnected" };
  const accessAlive = !!record.expiresAt && record.expiresAt > now;
  if (!accessAlive && !record.hasRefreshToken) return { state: "token_expired" };
  return { state: "ready", customerIds: record.customerIds ?? [], email: record.email };
}

/** 1234567890 → "123-456-7890" (Google Ads customer-id display format). */
export function formatCustomerId(customerId: string): string {
  const digits = customerId.replace(/\D/g, "");
  if (digits.length !== 10) return customerId;
  return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
}
