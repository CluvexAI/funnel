// Facebook Login popup — session cookie tests: the signed state survives tampering and expiry.

import { describe, expect, it } from "vitest";
import { parseSession, serializeSession, type SessionPayload } from "../session";

const payload = (): SessionPayload => ({ state: "st-abc", issuedAt: Date.now() });

describe("session signing", () => {
  it("round-trips a valid session", () => {
    const raw = serializeSession(payload());
    const parsed = parseSession(raw);
    expect(parsed?.state).toBe("st-abc");
  });

  it("rejects a tampered payload", () => {
    const raw = serializeSession(payload());
    const [body, sig] = raw.split(".");
    const tampered = `${Buffer.from(JSON.stringify({ state: "st-EVIL", issuedAt: Date.now() })).toString("base64url")}.${sig}`;
    expect(parseSession(tampered)).toBeNull();
    expect(parseSession(`${body}.fakesig`)).toBeNull();
  });

  it("rejects garbage and expired sessions", () => {
    expect(parseSession(undefined)).toBeNull();
    expect(parseSession("not-a-cookie")).toBeNull();
    const stale: SessionPayload = { state: "st", issuedAt: Date.now() - 20 * 60_000 };
    expect(parseSession(serializeSession(stale))).toBeNull();
  });
});
