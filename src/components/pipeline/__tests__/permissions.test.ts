import { describe, expect, it } from "vitest";
import { ALL_PERMISSIONS, deniedReason, roleHas, roleOf } from "../permissions";
import type { AppUser, CrmDb } from "../types";

const full: AppUser["role"][] = ["owner", "admin"];

describe("CFG-14 permission matrix", () => {
  it("owner and admin hold every permission", () => {
    for (const role of full) {
      for (const p of ALL_PERMISSIONS) expect(roleHas(role, p), `${role} → ${p}`).toBe(true);
    }
  });

  it("manager configures, approves and grants consent but cannot publish or override", () => {
    expect(roleHas("manager", "agent.view")).toBe(true);
    expect(roleHas("manager", "agent.configure")).toBe(true);
    expect(roleHas("manager", "agent.approve")).toBe(true);
    expect(roleHas("manager", "consent.grant")).toBe(true);
    expect(roleHas("manager", "agent.publish")).toBe(false);
    expect(roleHas("manager", "agent.override_guardrail")).toBe(false);
  });

  it("rep and viewer are read-only", () => {
    for (const role of ["rep", "viewer"] as AppUser["role"][]) {
      expect(roleHas(role, "agent.view")).toBe(true);
      expect(roleHas(role, "agent.configure")).toBe(false);
      expect(roleHas(role, "agent.approve")).toBe(false);
      expect(roleHas(role, "consent.grant")).toBe(false);
      expect(roleHas(role, "agent.publish")).toBe(false);
      expect(roleHas(role, "agent.override_guardrail")).toBe(false);
    }
  });

  it("roleOf falls back to the least-privileged role", () => {
    const db = { users: [], currentUserId: "missing" } as unknown as CrmDb;
    expect(roleOf(db)).toBe("viewer");
  });

  it("deniedReason names the permission and the current role", () => {
    expect(deniedReason("agent.publish", "manager")).toContain("Publish & launch");
    expect(deniedReason("agent.publish", "manager")).toContain("manager");
  });
});
