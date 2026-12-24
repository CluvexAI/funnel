// The signed note sent to the coding runner must be byte-for-byte what the runner's own signer makes, or the runner refuses every call.

import { describe, expect, it } from "vitest";
import { ASSERTION_TTL_MS, signTenant, tenantId } from "../assertion";

const SECRET = "k".repeat(32) + "-golden-test-secret";
const NOW = 1_800_000_000_000;

// Made by ruflo/src/coding-agent/tenant.js: signTenant({ ws: "ws_demo", userId: "u_demo", projectId: "p_demo", mode: "edit",
// limits: { maxTurns: 10, budgetUsd: 0.5 }, exp: NOW + 60000 }, SECRET, NOW)
const FROM_RUNNER =
  "eyJ3cyI6IndzX2RlbW8iLCJ1c2VySWQiOiJ1X2RlbW8iLCJwcm9qZWN0SWQiOiJwX2RlbW8iLCJtb2RlIjoiZWRpdCIsImxpbWl0cyI6eyJtYXhUdXJucyI6MTAsImJ1ZGdldFVzZCI6MC41fSwiZXhwIjoxODAwMDAwMDYwMDAwfQ.23u0pSl08GCuH7H4I9Zz6hMofJhs3Va-uXaXrj-YbN4";

describe("tenant assertion", () => {
  it("matches the value the runner's own signer produces", () => {
    const mine = signTenant({ ws: "ws_demo", userId: "u_demo", projectId: "p_demo", mode: "edit", limits: { maxTurns: 10, budgetUsd: 0.5 }, exp: NOW + 60_000 }, SECRET, NOW);
    expect(mine).toBe(FROM_RUNNER);
  });

  it("expires after a few minutes, never later than the runner accepts", () => {
    const token = signTenant({ ws: "a", userId: "b", projectId: "c" }, SECRET, NOW);
    const claims = JSON.parse(Buffer.from(token.split(".")[0], "base64url").toString("utf8")) as { exp: number };
    expect(claims.exp).toBe(NOW + ASSERTION_TTL_MS);
    expect(ASSERTION_TTL_MS).toBeLessThanOrEqual(15 * 60_000); // the runner's own ceiling
  });

  it("refuses a secret that is too short", () => {
    expect(() => signTenant({ ws: "a", userId: "b", projectId: "c" }, "short")).toThrow(/32 characters/);
  });

  it("turns any id into one the runner accepts", () => {
    expect(tenantId("rs_Ab-12")).toBe("rs_Ab-12");
    expect(tenantId("../../etc/passwd")).toBe("______etc_passwd");
    expect(tenantId("a b\\c:d")).toBe("a_b_c_d");
    expect(tenantId("")).toBe("none");
    expect(tenantId(null, "owner")).toBe("owner");
    expect(tenantId("x".repeat(100))).toHaveLength(64);
    for (const v of ["../x", "a/b", "C:\\x", "a\0b", " "]) expect(tenantId(v)).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
  });
});
