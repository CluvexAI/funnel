import { describe, expect, it } from "vitest";
import { safeNext } from "../shared";
import {
  burnPasswordCheck, checkPassword, generatePassword, hashPassword, hashToken, makeLimiter, newSessionToken,
  normalizeEmail, sessionCookieName, verifyPassword,
} from "../students";

describe("passwords", () => {
  it("verifies the right password and rejects the wrong one", () => {
    const h = hashPassword("correct horse");
    expect(verifyPassword("correct horse", h)).toBe(true);
    expect(verifyPassword("correct horsf", h)).toBe(false);
    expect(verifyPassword("", h)).toBe(false);
  });
  it("salts every hash and never stores the password", () => {
    const a = hashPassword("same-password"), b = hashPassword("same-password");
    expect(a).not.toBe(b);
    expect(a).not.toContain("same-password");
    expect(a.startsWith("scrypt$")).toBe(true);
  });
  it("treats malformed stored values as a failed check, not a crash", () => {
    for (const bad of ["", "plain", "scrypt$", "scrypt$zz$zz", "md5$aa$bb"]) expect(verifyPassword("x", bad)).toBe(false);
    expect(() => burnPasswordCheck("anything")).not.toThrow();
  });
  it("enforces length", () => {
    expect(checkPassword("short")).toMatch(/at least 8/);
    expect(checkPassword("longenough")).toBe("");
    expect(checkPassword("x".repeat(201))).toMatch(/too long/);
    expect(checkPassword(undefined)).not.toBe("");
  });
  it("generates readable passwords without look-alike characters", () => {
    const p = generatePassword();
    expect(p).toHaveLength(12);
    expect(p).not.toMatch(/[01OIl]/);
    expect(generatePassword()).not.toBe(p);
  });
});

describe("sessions", () => {
  it("stores only a hash of the cookie value", () => {
    const t = newSessionToken();
    expect(t.length).toBeGreaterThanOrEqual(43);
    expect(hashToken(t)).not.toBe(t);
    expect(hashToken(t)).toBe(hashToken(t));
    expect(newSessionToken()).not.toBe(t);
  });
  it("uses a cookie name that is safe in a header and unique per academy", () => {
    expect(sessionCookieName("acad_x1")).toBe("cx_stu_acad_x1");
    expect(sessionCookieName("a;b c=d")).toBe("cx_stu_abcd");
  });
  it("normalizes emails", () => expect(normalizeEmail("  Asha@Example.COM ")).toBe("asha@example.com"));
});

describe("limiter", () => {
  it("blocks after the limit and frees up when the window passes", () => {
    const l = makeLimiter(3, 60_000);
    for (let i = 0; i < 3; i++) { expect(l.wait("k", 1000)).toBe(0); l.hit("k", 1000); }
    expect(l.wait("k", 2000)).toBeGreaterThan(0);
    expect(l.wait("other", 2000)).toBe(0);
    expect(l.wait("k", 1000 + 60_001)).toBe(0);
  });
  it("reset clears the count (a good login)", () => {
    const l = makeLimiter(1, 60_000);
    l.hit("k", 0);
    expect(l.wait("k", 1)).toBeGreaterThan(0);
    l.reset("k");
    expect(l.wait("k", 2)).toBe(0);
  });
});

describe("safeNext (where to go after sign-in)", () => {
  it("keeps pages of this academy", () => {
    expect(safeNext("/c/acme/intro", "acme")).toBe("/c/acme/intro");
    expect(safeNext("/c/acme", "acme")).toBe("/c/acme");
    expect(safeNext("/c/acme/learn", "acme")).toBe("/c/acme/learn");
  });
  it("refuses anything that could leave the site or another academy", () => {
    for (const bad of ["https://evil.example", "//evil.example", "/c/acme-evil/x", "/c/other/x", "/admin", "/c/acme/..\\x", "javascript:alert(1)", "", null, undefined]) {
      expect(safeNext(bad as string, "acme")).toBe("/c/acme/learn");
    }
  });
});
