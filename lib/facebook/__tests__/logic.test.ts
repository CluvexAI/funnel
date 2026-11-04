// Facebook re-auth — pure logic tests: CSRF state validation, the recent-reauth window,
// expired/revoked token handling (Marketing API 190/102) and gate derivation.

import { describe, expect, it } from "vitest";
import { classifyGraphError, deriveGateStatus, isRecentReauth, isTokenValid, validateCallbackState } from "../logic";

const NOW = 1_760_000_000_000; // fixed clock
const MIN = 60_000;

describe("isRecentReauth", () => {
  it("accepts a re-auth inside the window", () => {
    expect(isRecentReauth(NOW - 5 * MIN, NOW, 15)).toBe(true);
    expect(isRecentReauth(NOW, NOW, 15)).toBe(true);
    expect(isRecentReauth(NOW - 15 * MIN, NOW, 15)).toBe(true);
  });

  it("rejects a re-auth outside the window or missing", () => {
    expect(isRecentReauth(NOW - 15 * MIN - 1, NOW, 15)).toBe(false);
    expect(isRecentReauth(0, NOW, 15)).toBe(false);
    expect(isRecentReauth(Number.NaN, NOW, 15)).toBe(false);
    expect(isRecentReauth(NOW + MIN, NOW, 15)).toBe(false); // clock in the future
  });
});

describe("deriveGateStatus (expired-token path)", () => {
  const record = {
    fbUserId: "fb-1",
    expiresAt: NOW + 30 * MIN,
    reauthenticatedAt: NOW - 2 * MIN,
    adAccountIds: ["act_1"],
  };

  it("is ready with a valid token and recent re-auth", () => {
    expect(deriveGateStatus(record, NOW, 15)).toEqual({ state: "ready", adAccountIds: ["act_1"] });
  });

  it("is disconnected with no record", () => {
    expect(deriveGateStatus(null, NOW, 15)).toEqual({ state: "disconnected" });
  });

  it("flags an expired token", () => {
    expect(deriveGateStatus({ ...record, expiresAt: NOW - 1 }, NOW, 15).state).toBe("token_expired");
  });

  it("demands re-auth when the freshness window has passed", () => {
    const gate = deriveGateStatus({ ...record, reauthenticatedAt: NOW - 16 * MIN }, NOW, 15);
    expect(gate.state).toBe("needs_reauth");
  });

  it("isTokenValid boundary", () => {
    expect(isTokenValid(NOW + 1, NOW)).toBe(true);
    expect(isTokenValid(NOW, NOW)).toBe(false);
    expect(isTokenValid(0, NOW)).toBe(false);
  });
});

describe("validateCallbackState (CSRF)", () => {
  const session = { state: "st-123", issuedAt: NOW };

  it("accepts a matching state", () => {
    expect(validateCallbackState(session, { state: "st-123", code: "abc" }).ok).toBe(true);
  });

  it("rejects a missing or mismatched state", () => {
    expect(validateCallbackState(session, { state: "st-EVIL", code: "abc" }).ok).toBe(false);
    expect(validateCallbackState(session, { state: null, code: "abc" }).ok).toBe(false);
    expect(validateCallbackState(null, { state: "st-123", code: "abc" }).ok).toBe(false);
    expect(validateCallbackState({ state: undefined }, { state: "st-123", code: "abc" }).ok).toBe(false);
  });

  it("surfaces denial as a clear message", () => {
    const check = validateCallbackState(session, { state: "st-123", error: "access_denied" });
    expect(check.ok).toBe(false);
    expect(check.error).toContain("denied");
  });

  it("rejects a callback without a code", () => {
    expect(validateCallbackState(session, { state: "st-123", code: null }).ok).toBe(false);
  });
});

describe("classifyGraphError", () => {
  it("recognises token death (190 / 102 / 401)", () => {
    expect(classifyGraphError(400, { error: { code: 190, message: "Error validating access token" } }).tokenDead).toBe(true);
    expect(classifyGraphError(400, { error: { code: 102, message: "Session expired" } }).tokenDead).toBe(true);
    expect(classifyGraphError(401, {}).tokenDead).toBe(true);
  });

  it("recognises lost permissions", () => {
    const info = classifyGraphError(400, { error: { code: 200, message: "Requires ads_management permission" } });
    expect(info.permissionLost).toBe(true);
    expect(info.tokenDead).toBe(false);
  });
});
