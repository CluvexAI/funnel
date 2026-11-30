// Google session cookie tests — the CSRF state travels in an httpOnly signed cookie;
// a tampered or expired payload is always rejected.

import { describe, expect, it } from "vitest";
import { parseSession, serializeSession } from "../session";

describe("google session cookie", () => {
  it("round-trips a payload", () => {
    const payload = { state: "state-abc", issuedAt: Date.now() };
    expect(parseSession(serializeSession(payload))).toEqual(payload);
  });

  it("rejects a tampered payload", () => {
    const raw = serializeSession({ state: "state-abc", issuedAt: Date.now() });
    const [body, sig] = raw.split(".");
    const tampered = `${Buffer.from(JSON.stringify({ state: "evil", issuedAt: Date.now() })).toString("base64url")}.${sig}`;
    expect(parseSession(tampered)).toBeNull();
    expect(parseSession(`${body}.AAAA${sig.slice(4)}`)).toBeNull();
  });

  it("rejects an expired payload", () => {
    const old = serializeSession({ state: "state-abc", issuedAt: Date.now() - 16 * 60 * 1000 });
    expect(parseSession(old)).toBeNull();
  });

  it("rejects empty and malformed values", () => {
    expect(parseSession(undefined)).toBeNull();
    expect(parseSession(null)).toBeNull();
    expect(parseSession("")).toBeNull();
    expect(parseSession("no-dot-separator")).toBeNull();
    expect(parseSession("body-only.")).toBeNull();
  });
});
