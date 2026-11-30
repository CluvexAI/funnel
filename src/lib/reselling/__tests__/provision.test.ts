// Approving an application creates one passwordless trial login, emails the applicant, and is safe to repeat.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "prov-test-"));
process.env.AUTH_STORE_PATH = path.join(dir, "auth.json");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const sent: { to: string; subject: string; text: string }[] = [];
vi.mock("@/lib/auth/mail", () => ({
  emailConfigured: () => true,
  appBaseUrl: () => "https://cluvex.in",
  escapeHtml: (s: string) => s,
  sendAccountEmail: async (to: string, subject: string, _h: string, text: string) => { sent.push({ to, subject, text }); return true; },
}));
vi.mock("../../auth/mail", () => ({
  emailConfigured: () => true,
  appBaseUrl: () => "https://cluvex.in",
  escapeHtml: (s: string) => s,
  sendAccountEmail: async (to: string, subject: string, _h: string, text: string) => { sent.push({ to, subject, text }); return true; },
}));

import { createUser } from "@/lib/auth/service";
import { getAuthDb, mutateAuthDb } from "@/lib/auth/store";
import { provisionApprovedApplicant } from "../provision";

beforeEach(() => { mutateAuthDb((db) => { db.users = []; db.sessions = []; db.emailCodes = []; }); sent.length = 0; });

describe("approving an application", () => {
  it("creates a passwordless trial login and emails the sign-in link", async () => {
    const trialEndsAt = Date.now() + 15 * 86_400_000;
    const out = await provisionApprovedApplicant({ name: "Tanmoy", email: "TM9831@gmail.com" }, "rs_1", { trialEndsAt });
    expect(out).toEqual({ ok: true, created: true, emailed: true });
    const u = getAuthDb().users[0];
    expect(u).toMatchObject({ kind: "reseller", email: "tm9831@gmail.com", passwordHash: "", accountState: "trial", resellerId: "rs_1", inProgram: true, trialEndsAt });
    expect(sent[0].to).toBe("tm9831@gmail.com");
    expect(sent[0].text).toContain("https://cluvex.in/reseller/login");
  });

  it("approving twice makes one account and resends the email", async () => {
    await provisionApprovedApplicant({ name: "T", email: "a@example.com" }, "rs_1");
    const again = await provisionApprovedApplicant({ name: "T", email: "a@example.com" }, "rs_1");
    expect(again).toEqual({ ok: true, created: false, emailed: true });
    expect(getAuthDb().users).toHaveLength(1);
    expect(sent).toHaveLength(2);
  });

  it("joins an existing reseller account instead of duplicating it", async () => {
    await createUser({ kind: "reseller", email: "b@example.com", name: "B", resellerId: "rs_old" });
    const out = await provisionApprovedApplicant({ name: "B", email: "b@example.com" }, "rs_new");
    expect(out.ok && !out.created).toBe(true);
    expect(getAuthDb().users).toHaveLength(1);
    expect(getAuthDb().users[0].resellerId).toBe("rs_old");
  });

  it("never converts an admin or client email", async () => {
    await createUser({ kind: "admin", email: "admin@example.com", name: "A" });
    expect(await provisionApprovedApplicant({ name: "A", email: "admin@example.com" }, "rs_1")).toEqual({ ok: false, reason: "admin_email" });
    expect(sent).toHaveLength(0);
  });
});
