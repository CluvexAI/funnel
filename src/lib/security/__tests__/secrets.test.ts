import { afterEach, describe, expect, it, vi } from "vitest";
import { LEGACY_DEV_KEY_SECRET, makeCipher, sessionSecret } from "../secrets";

afterEach(() => vi.unstubAllEnvs());

describe("secrets", () => {
  it("round-trips with a configured key", () => {
    vi.stubEnv("KEY_A", "a-real-random-secret");
    const c = makeCipher("salt-x", ["KEY_A"]);
    expect(c.decrypt(c.encrypt("hello"))).toBe("hello");
  });

  it("still decrypts data written with the legacy dev key once a real key is set, but never encrypts with it", () => {
    vi.stubEnv("KEY_A", "");
    const before = makeCipher("salt-x", ["KEY_A"]).encrypt("old-token"); // dev key (non-production)
    vi.stubEnv("KEY_A", "a-real-random-secret");
    const c = makeCipher("salt-x", ["KEY_A"]);
    expect(c.decrypt(before)).toBe("old-token");
    const fresh = c.encrypt("new-token");
    vi.stubEnv("KEY_A", "");
    expect(() => makeCipher("salt-x", ["KEY_A"]).decrypt(fresh)).toThrow(); // dev key can't open new data
  });

  it("fails closed in production when the key is missing", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("KEY_A", "");
    expect(() => makeCipher("s", ["KEY_A"]).encrypt("x")).toThrow(/Missing secret/);
    expect(() => sessionSecret(["SESSION_X"])).toThrow(/Missing secret/);
  });

  it("uses the configured session secret and different salts give different keys", () => {
    vi.stubEnv("SESSION_X", "sess");
    expect(sessionSecret(["SESSION_X"])).toBe("sess");
    vi.stubEnv("KEY_A", "k");
    const a = makeCipher("s1", ["KEY_A"]).encrypt("v");
    expect(() => makeCipher("s2", ["KEY_A"]).decrypt(a)).toThrow();
    expect(LEGACY_DEV_KEY_SECRET).toContain("dev-only");
  });
});
