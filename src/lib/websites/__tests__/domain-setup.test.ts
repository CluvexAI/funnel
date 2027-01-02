import { afterEach, describe, expect, it } from "vitest";
import { domainSetup, resetDomainSetupForTests } from "../domain-setup";

afterEach(resetDomainSetupForTests);
const missing = { resolve4: async () => { throw new Error("ENOTFOUND"); } };

describe("domain setup", () => {
  it("tells admins what is missing, and tells owners only whether it works", async () => {
    const admin = await domainSetup({ admin: true, nameservers: false, resolver: missing });
    expect(admin.targetResolves).toBe(false);
    expect(admin.problems[0]).toMatch(/doesn't exist in DNS/);
    const owner = await domainSetup({ admin: false, nameservers: false, resolver: missing });
    expect(owner).toMatchObject({ targetResolves: false, problems: [] });
  });

  it("is ready when the target name resolves", async () => {
    const out = await domainSetup({ admin: true, nameservers: true, resolver: { resolve4: async () => ["203.0.113.5"] } });
    expect(out.targetResolves).toBe(true);
    expect(out.problems.join(" ")).not.toMatch(/doesn't exist/);
  });
});
