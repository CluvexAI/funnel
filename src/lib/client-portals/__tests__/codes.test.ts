// Client Portals — access-code rules (CP-3, CP-6).
import { describe, expect, it } from "vitest";
import {
  generateCode,
  hashCode,
  isLocked,
  isWeakCode,
  makeCaptcha,
  needsCaptcha,
  recordFailure,
  recordSuccess,
  verifyCode,
  CAPTCHA_AFTER_FAILURES,
  LOCKOUT_MINUTES,
  MAX_CODE_ATTEMPTS,
} from "@/lib/client-portals/codes";
import { captchaFor } from "@/lib/client-portals/sessions";

describe("generateCode", () => {
  it("produces the requested digit count (default 6)", () => {
    expect(generateCode()).toMatch(/^\d{6}$/);
    expect(generateCode(4)).toMatch(/^\d{4}$/);
    expect(generateCode(6)).toMatch(/^\d{6}$/);
  });

  it("never returns a trivially guessable pattern", () => {
    for (let i = 0; i < 200; i++) {
      expect(isWeakCode(generateCode(6))).toBe(false);
      expect(isWeakCode(generateCode(4))).toBe(false);
    }
  });

  it("is random across calls (CSPRNG smoke test)", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 50; i++) seen.add(generateCode(6));
    expect(seen.size).toBeGreaterThan(45);
  });
});

describe("isWeakCode", () => {
  it("flags repeats, sequences and non-numeric input", () => {
    expect(isWeakCode("000000")).toBe(true);
    expect(isWeakCode("111111")).toBe(true);
    expect(isWeakCode("123456")).toBe(true);
    expect(isWeakCode("654321")).toBe(true);
    expect(isWeakCode("1234")).toBe(true);
    expect(isWeakCode("abcdef")).toBe(true);
  });

  it("accepts ordinary codes", () => {
    expect(isWeakCode("482913")).toBe(false);
    expect(isWeakCode("138752")).toBe(false);
  });
});

describe("hashCode / verifyCode", () => {
  it("round-trips and rejects wrong codes", () => {
    const stored = hashCode("482913");
    expect(verifyCode(stored, "482913")).toBe(true);
    expect(verifyCode(stored, "482914")).toBe(false);
  });

  it("never stores the plaintext", () => {
    const stored = hashCode("482913");
    expect(stored).not.toContain("482913");
    expect(stored).toMatch(/^[a-z0-9]+\$[0-9a-f]{64}$/);
  });

  it("salts each hash differently", () => {
    expect(hashCode("482913")).not.toBe(hashCode("482913"));
  });
});

describe("brute-force lockout (CP-6)", () => {
  const base = { codeFailedAttempts: 0, codeLockedUntil: null as number | null };
  const now = 1_000_000_000_000;

  it("locks after the 5th failure for 15 minutes", () => {
    let state = { ...base };
    for (let i = 0; i < MAX_CODE_ATTEMPTS - 1; i++) state = recordFailure(state, now);
    expect(isLocked(state, now)).toBe(false);
    state = recordFailure(state, now);
    expect(isLocked(state, now)).toBe(true);
    expect(state.codeLockedUntil).toBe(now + LOCKOUT_MINUTES * 60_000);
    expect(state.codeFailedAttempts).toBe(0); // counter resets with the lock
  });

  it("requests a CAPTCHA after 3 failures", () => {
    let state = { ...base };
    expect(needsCaptcha(state)).toBe(false);
    for (let i = 0; i < CAPTCHA_AFTER_FAILURES; i++) state = recordFailure(state, now);
    expect(needsCaptcha(state)).toBe(true);
  });

  it("clears everything on success", () => {
    const state = recordSuccess();
    expect(state.codeFailedAttempts).toBe(0);
    expect(state.codeLockedUntil).toBeNull();
  });
});

describe("captcha challenge", () => {
  it("is deterministic for the same portal + failure window", () => {
    expect(captchaFor("cp_1", 3)).toEqual(captchaFor("cp_1", 3));
    expect(captchaFor("cp_1", 3).answer).not.toBe(captchaFor("cp_2", 3).answer);
    expect(captchaFor("cp_1", 3).question).toMatch(/What is \d × \d\?/);
  });

  it("makeCaptcha stays random (generic challenge)", () => {
    expect(makeCaptcha().answer).toBeGreaterThanOrEqual(4);
  });
});
