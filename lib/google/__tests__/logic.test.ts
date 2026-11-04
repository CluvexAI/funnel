// Google logic tests — error classification (OAuth + Google Ads shapes), CSRF callback
// validation, gate status derivation and customer-id formatting.

import { describe, expect, it } from "vitest";
import { classifyGoogleError, deriveGoogleStatus, formatCustomerId, validateCallbackState } from "../logic";

describe("classifyGoogleError", () => {
  it("marks invalid_grant as a dead token (OAuth token endpoint shape)", () => {
    const info = classifyGoogleError(400, { error: "invalid_grant", error_description: "Token has been expired or revoked." });
    expect(info.tokenDead).toBe(true);
    expect(info.message).toContain("expired or revoked");
  });

  it("marks access_denied as a lost permission", () => {
    const info = classifyGoogleError(400, { error: "access_denied" });
    expect(info.permissionLost).toBe(true);
    expect(info.tokenDead).toBe(false);
  });

  it("classifies Google Ads API errors (object error shape)", () => {
    const denied = classifyGoogleError(403, {
      error: { code: 403, message: "User does not have permission.", status: "PERMISSION_DENIED" },
    });
    expect(denied.permissionLost).toBe(true);
    expect(denied.message).toBe("User does not have permission.");

    const unauth = classifyGoogleError(401, {
      error: { code: 401, message: "Request had invalid credentials.", status: "UNAUTHENTICATED" },
    });
    expect(unauth.tokenDead).toBe(true);
  });

  it("falls back to the HTTP status text", () => {
    const info = classifyGoogleError(500, null);
    expect(info.message).toContain("HTTP 500");
  });
});

describe("validateCallbackState", () => {
  const session = { state: "st-1" };
  const okQuery = { state: "st-1", error: null, code: "code-1" };

  it("accepts a matching state with a code", () => {
    expect(validateCallbackState(session, okQuery)).toEqual({ ok: true });
  });

  it("rejects a missing session (CSRF)", () => {
    expect(validateCallbackState(null, okQuery).ok).toBe(false);
  });

  it("explains a user denial", () => {
    const check = validateCallbackState(session, { state: "st-1", error: "access_denied", code: null });
    expect(check.ok).toBe(false);
    expect(check.error).toContain("permission denied");
  });

  it("rejects a state mismatch (CSRF)", () => {
    expect(validateCallbackState(session, { ...okQuery, state: "st-2" }).ok).toBe(false);
  });

  it("rejects a missing code", () => {
    expect(validateCallbackState(session, { ...okQuery, code: null }).ok).toBe(false);
  });
});

describe("deriveGoogleStatus", () => {
  const now = 1_000_000;
  const base = { expiresAt: now + 3_600_000, hasRefreshToken: true, customerIds: ["1234567890"], email: "a@gmail.com" };

  it("reports disconnected without a record", () => {
    expect(deriveGoogleStatus(null, now)).toEqual({ state: "disconnected" });
  });

  it("is ready while the access token is alive", () => {
    expect(deriveGoogleStatus(base, now)).toEqual({
      state: "ready",
      customerIds: ["1234567890"],
      email: "a@gmail.com",
    });
  });

  it("stays ready after access-token expiry when offline access (refresh token) exists", () => {
    expect(deriveGoogleStatus({ ...base, expiresAt: now - 1 }, now).state).toBe("ready");
  });

  it("reports token_expired when the access token died with no refresh token", () => {
    expect(deriveGoogleStatus({ ...base, expiresAt: now - 1, hasRefreshToken: false }, now)).toEqual({
      state: "token_expired",
    });
  });
});

describe("formatCustomerId", () => {
  it("formats 10 digits as 3-3-4", () => {
    expect(formatCustomerId("1234567890")).toBe("123-456-7890");
  });

  it("returns anything else unchanged", () => {
    expect(formatCustomerId("123")).toBe("123");
    expect(formatCustomerId("customers/123")).toBe("customers/123");
  });
});
