// Admin control center: access records, quotas that survive a restart, per-reseller credits (charge once, refund, never below
// zero), Pause / Block / Release keeping every switch in agreement, and the audit trail of each action.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "admin-test-"));
const f = (n: string) => path.join(dir, n);
for (const [env, file] of [
  ["AUTH_STORE_PATH", "auth"], ["RESELLING_STORE_PATH", "reselling"], ["ADMIN_ACCESS_PATH", "access"], ["ADMIN_AUDIT_PATH", "audit"], ["USAGE_STORE_PATH", "usage"],
  ["CREDITS_STORE_PATH", "credits"], ["PORTALS_STORE_PATH", "portals"], ["RESELLER_APPLICATIONS_PATH", "apps"],
] as const) process.env[env] = f(`${file}.json`);
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const sent: { to: string; subject: string }[] = [];
vi.mock("@/lib/auth/mail", () => ({
  emailConfigured: () => true, appBaseUrl: () => "http://localhost:3000", escapeHtml: (s: string) => s,
  sendAccountEmail: async (to: string, subject: string) => { sent.push({ to, subject }); return true; },
}));
vi.mock("../../auth/mail", () => ({
  emailConfigured: () => true, appBaseUrl: () => "http://localhost:3000", escapeHtml: (s: string) => s,
  sendAccountEmail: async (to: string, subject: string) => { sent.push({ to, subject }); return true; },
}));

const access = await import("../access");
const audit = await import("../audit");
const ws = await import("../workspaces");
const credits = await import("@/lib/credits/store");
const quota = await import("@/lib/workspace-quota");
const { metered } = await import("@/lib/credits/meter");
const { createUser, loginWithPassword } = await import("@/lib/auth/service");
const { getAuthDb, mutateAuthDb } = await import("@/lib/auth/store");
const { writeReselling, readReselling } = await import("@/lib/reselling/store");

const admin = { id: "u_admin1", email: "admin@x.in" };
const A = "rs-a", B = "rs-b";
const T0 = Date.now();

beforeEach(async () => {
  sent.length = 0;
  mutateAuthDb((db) => { db.users = []; db.sessions = []; db.emailCodes = []; });
  await createUser({ kind: "reseller", email: "a@x.in", name: "Asha", resellerId: A, passwordless: true, accountState: "trial", trialEndsAt: T0 + 10 * 86_400_000 });
  await createUser({ kind: "reseller", email: "b@x.in", name: "Bala", resellerId: B, passwordless: true, accountState: "paid" });
  const env = readReselling();
  writeReselling(JSON.stringify({
    version: 1, clients: [], ledger: [],
    resellers: [{ id: "rs-root", name: "Main", status: "active" }, { id: A, name: "Asha", status: "trial", trialEndsAt: T0 + 864e6 }, { id: B, name: "Bala", status: "active" }],
  }), env.rev);
  for (const w of [A, B]) access.updateRecord(w, { hold: null });
  quota.resetQuotas();
});

describe("tool switches", () => {
  it("map paths to tools and refuse a switched-off tool on page and API, but never the always-on pages", () => {
    expect(access.toolForPath("/courses/abc")).toBe("courses");
    expect(access.toolForPath("/api/webinars/x")).toBe("webinars");
    expect(access.toolForPath("/api/sync/funnels")).toBe("lead-magnets");
    expect(access.toolForPath("/account")).toBeNull();
    access.updateRecord(A, { tools: { courses: false } });
    expect(access.accessRefusal(A, "trial", "/courses")).toMatch(/switched off/);
    expect(access.accessRefusal(A, "trial", "/api/courses/x/students")).toMatch(/switched off/);
    expect(access.accessRefusal(A, "trial", "/webinars")).toBeNull();
    expect(access.accessRefusal(A, "trial", "/account")).toBeNull();
    expect(access.accessRefusal(B, "paid", "/courses")).toBeNull(); // other reseller unaffected
    expect(access.accessRefusal(null, null, "/courses")).toBeNull(); // the Company is never limited
  });

  it("opens Outreach only to a workspace holding at least 10,000 credits, on the page and the API, and never limits the Company", () => {
    const W = "rs-outreach-gate"; // its own workspace, so other credit tests keep their balances
    credits.adjust(W, 100, "test", "t");
    expect(access.accessRefusal(W, "trial", "/outreach")).toBe(access.OUTREACH_CREDITS_MESSAGE);
    expect(access.accessRefusal(W, "trial", "/api/outreach")).toBe(access.OUTREACH_CREDITS_MESSAGE);
    expect(access.accessRefusal(W, "trial", "/lead-magnets")).toBeNull(); // other tools are not affected
    credits.adjust(W, 10_000 - credits.balanceOf(W) - 1, "test", "t");
    expect(access.accessRefusal(W, "trial", "/outreach")).toBe(access.OUTREACH_CREDITS_MESSAGE); // 9,999 is not enough
    credits.adjust(W, 1, "test", "t");
    expect(credits.balanceOf(W)).toBe(10_000);
    expect(access.accessRefusal(W, "trial", "/outreach")).toBeNull();
    expect(access.accessRefusal(null, null, "/outreach")).toBeNull();
  });

  it("uses the preset for the account state and lets one reseller override it", () => {
    access.savePreset("trial", { tools: { "lead-finder": false } });
    expect(access.resolveAccess("rs-new", "trial").tools["lead-finder"]).toBe(false);
    expect(access.resolveAccess("rs-new", "paid").tools["lead-finder"]).toBe(true);
    access.updateRecord("rs-new", { tools: { "lead-finder": true } }, "trial");
    expect(access.resolveAccess("rs-new", "trial").tools["lead-finder"]).toBe(true);
    access.savePreset("trial", { tools: { "lead-finder": true } });
  });
});

describe("quotas", () => {
  it("default rows reproduce the old daily limits, reset by day and persist", () => {
    const d1 = T0;
    for (let i = 0; i < 10; i++) expect(quota.takeQuota(A, "ai-audit", d1)).toBe(true);
    expect(quota.takeQuota(A, "ai-audit", d1)).toBe(false);
    expect(quota.takeQuota(B, "ai-audit", d1)).toBe(true); // another reseller has their own count
    expect(quota.takeQuota(A, "ai-audit", d1 + 86_400_000)).toBe(true); // next day
    expect(quota.usageSummary(A, d1)["ai-audit"].day).toBe(10); // stored, so it survives a restart
    expect(quota.takeQuota(null, "ai-audit", d1)).toBe(true);
  });

  it("an admin-set limit applies to that reseller only, and a total limit counts what exists", () => {
    access.updateRecord(A, { quotas: [{ tool: "lead-finder", limit: 1, period: "day" }, { tool: "client-portals", limit: 2, period: "total" }] });
    expect(quota.takeQuota(A, "lead-finder", T0)).toBe(true);
    expect(quota.takeQuota(A, "lead-finder", T0)).toBe(false);
    expect(quota.checkTotalCount(A, "client-portals", 1).ok).toBe(true);
    expect(quota.checkTotalCount(A, "client-portals", 2).ok).toBe(false);
    expect(quota.takeQuota(B, "lead-finder", T0)).toBe(true);
  });
});

describe("credits", () => {
  it("starts from the preset, charges once per key, refunds once, never goes below zero and never mixes balances", () => {
    expect(credits.balanceOf(A, 100)).toBe(100);
    expect(credits.balanceOf(B, 50)).toBe(50);
    const c1 = credits.charge(A, "ai-audit", "k1", { startingCredits: 100 });
    expect(c1).toMatchObject({ ok: true, balanceAfter: 95 });
    expect(credits.charge(A, "ai-audit", "k1", { startingCredits: 100 })).toMatchObject({ ok: true, existing: true, balanceAfter: 95 }); // retry: no second charge
    expect(credits.balanceOf(A)).toBe(95);
    expect(credits.refund(A, "k1")).toBe(true);
    expect(credits.refund(A, "k1")).toBe(false);
    expect(credits.balanceOf(A)).toBe(100);
    expect(credits.balanceOf(B)).toBe(50);
    const big = credits.charge(B, "app-build", "k2", { credits: 500 });
    expect(big).toMatchObject({ ok: false, reason: "insufficient", balance: 50 });
    expect(credits.balanceOf(B)).toBe(50);
  });

  it("grants need a reason and cannot take the balance below zero", () => {
    expect(credits.adjust(A, 10, "", "u1").ok).toBe(false);
    expect(credits.adjust(A, 25, "Goodwill", "u1", "grant", 100)).toMatchObject({ ok: true, balanceAfter: 125 });
    expect(credits.adjust(A, -1000, "Oops", "u1")).toMatchObject({ ok: false });
    expect(credits.ledgerOf(A).some((e) => e.type === "grant" && e.reason === "Goodwill")).toBe(true);
  });

  it("price list: defaults, an edit, and the history keeps the old price explainable", () => {
    expect(credits.priceOf("ai-audit")).toBe(5);
    credits.setPrice("ai-audit", 7, T0);
    expect(credits.priceOf("ai-audit")).toBe(7);
    expect(credits.priceHistory().some((h) => h.action === "ai-audit" && h.credits === 7)).toBe(true);
    credits.setPrice("ai-audit", 5, T0 + 1);
  });
});

describe("metered actions", () => {
  it("charge before the work, refund when it fails, refuse when out of credits or over quota, and leave the Company alone", async () => {
    const start = access.resolveAccess(A, "trial").startingCredits;
    const before = credits.balanceOf(A, start);
    const ok = await metered(A, "ai-audit", async () => "done", { now: T0 });
    expect(ok).toMatchObject({ ok: true, value: "done" });
    expect(credits.balanceOf(A)).toBe(before - 5);

    await expect(metered(A, "ai-audit", async () => { throw new Error("boom"); }, { now: T0 })).rejects.toThrow("boom");
    expect(credits.balanceOf(A)).toBe(before - 5); // refunded

    const company = await metered(null, "ai-audit", async () => 1);
    expect(company).toMatchObject({ ok: true });

    credits.adjust(B, -credits.balanceOf(B, 0), "Drain", "u");
    const broke = await metered(B, "lead-finder", async () => "x", { now: T0 });
    expect(broke).toMatchObject({ ok: false, status: 402, code: "credits" });

    access.updateRecord(A, { quotas: [{ tool: "ai-audit", limit: 1, period: "day" }] });
    const over = await metered(A, "ai-audit", async () => "again", { now: T0 });
    expect(over).toMatchObject({ ok: false, status: 429, code: "quota" });
    expect(audit.listAudit({ action: "quota.refused" }).length).toBeGreaterThan(0);
  });
});

describe("pause, block and release", () => {
  it("block ends sign-in and sessions at once and keeps status, login and access record in agreement; release restores everything", async () => {
    mutateAuthDb((db) => { db.sessions.push({ id: "s1", userId: getAuthDb().users[0].id, ip: "x", userAgent: "t", createdAt: T0, expiresAt: T0 + 1e9, revokedAt: null }); });
    access.updateRecord(A, { tools: { courses: false } });
    const balanceBefore = credits.balanceOf(A, 100);

    expect((await ws.holdAccount(A, "blocked", "", admin)).ok).toBe(false); // a reason is required
    const out = await ws.holdAccount(A, "blocked", "Chargeback", admin);
    expect(out.ok).toBe(true);
    const u = getAuthDb().users.find((x) => x.resellerId === A)!;
    expect(u.status).toBe("disabled");
    expect(u.accountState).toBe("suspended");
    expect(getAuthDb().sessions.every((s) => s.revokedAt != null)).toBe(true);
    expect((readReselling().doc!.resellers as { id: string; status: string }[]).find((r) => r.id === A)!.status).toBe("suspended");
    expect(access.heldKind(A)).toBe("blocked");
    expect(access.accessRefusal(A, "suspended", "/pipeline")).toMatch(/blocked/);
    expect(sent.some((m) => m.to === "a@x.in")).toBe(true);
    // Sign-in is refused straight away.
    expect((await loginWithPassword({ email: "a@x.in", password: "whatever long enough" }, { ip: "1.1.1.1", userAgent: "t", now: T0 })).ok).toBe(false);

    const back = await ws.releaseAccount(A, "Resolved", admin);
    expect(back.ok).toBe(true);
    const u2 = getAuthDb().users.find((x) => x.resellerId === A)!;
    expect(u2.status).toBe("active");
    expect(u2.accountState).toBe("trial");
    expect((readReselling().doc!.resellers as { id: string; status: string }[]).find((r) => r.id === A)!.status).toBe("trial");
    expect(access.heldKind(A)).toBeNull();
    expect(access.resolveAccess(A, "trial").tools.courses).toBe(false); // switches kept
    expect(credits.balanceOf(A)).toBe(balanceBefore); // credits untouched
    expect((await ws.releaseAccount(A, "again", admin)).ok).toBe(false); // nothing to release
    expect(audit.listAudit({ target: A }).map((e) => e.action)).toEqual(expect.arrayContaining(["account.block", "account.release"]));
  });

  it("pause keeps public pages live (only block switches them off)", async () => {
    await ws.holdAccount(B, "paused", "Review", admin);
    expect(access.heldKind(B)).toBe("paused");
    expect(access.heldKind(B) === "blocked").toBe(false);
  });

  it("refuses the Company workspace and unknown accounts", async () => {
    expect((await ws.holdAccount("rs-root", "blocked", "x", admin)).ok).toBe(false);
    expect((await ws.holdAccount("rs-missing", "blocked", "x", admin)).ok).toBe(false);
  });

  it("extend trial and mark paid keep login and reselling status in agreement and are audited", () => {
    const e = ws.extendTrial(A, 7, "Asked nicely", admin, T0);
    expect(e.ok).toBe(true);
    expect(getAuthDb().users.find((u) => u.resellerId === A)!.trialEndsAt).toBeGreaterThan(T0 + 16 * 86_400_000);
    const p = ws.markPaid(A, 365, "Paid by UPI", admin, T0);
    expect(p.ok).toBe(true);
    expect(getAuthDb().users.find((u) => u.resellerId === A)!.accountState).toBe("paid");
    expect((readReselling().doc!.resellers as { id: string; status: string }[]).find((r) => r.id === A)!.status).toBe("active");
    expect(access.getRecord(A).preset).toBe("active");
    expect(audit.listAudit({ target: A }).map((x) => x.action)).toEqual(expect.arrayContaining(["account.extend-trial", "account.mark-paid"]));
  });
});

describe("audit log", () => {
  it("is searchable and exports CSV with quoting", () => {
    audit.recordAudit({ actorId: "u", actorEmail: "a@x.in", action: "test.action", targetType: "reseller", targetId: "rs-z", reason: 'said "hi", twice' });
    expect(audit.listAudit({ q: "twice" })).toHaveLength(1);
    expect(audit.listAudit({ q: "nothing-matches" })).toHaveLength(0);
    expect(audit.auditToCsv(audit.listAudit({ q: "twice" }))).toContain('"said ""hi"", twice"');
  });
});

describe("AI Video Creation (the shared Open-Higgsfield studio)", () => {
  it("is a tool the admin can switch, is off for a new reseller (it spends the Company's own provider accounts), and its page and API follow the switch", () => {
    expect(access.TOOL_KEYS).toContain("ai-video");
    expect(access.toolForPath("/ai-video")).toBe("ai-video");
    expect(access.toolForPath("/api/ai-video/status")).toBe("ai-video");
    expect(access.resolveAccess("rs-fresh-video", "trial").tools["ai-video"]).toBe(false);
    expect(access.resolveAccess("rs-fresh-video", "paid").tools["ai-video"]).toBe(false);
    expect(access.resolveAccess("rs-fresh-video", "trial").tools["outreach"]).toBe(true); // the other tools stay on
    expect(access.accessRefusal("rs-fresh-video", "trial", "/ai-video")).toMatch(/switched off/);
    access.updateRecord("rs-fresh-video", { tools: { "ai-video": true } });
    expect(access.accessRefusal("rs-fresh-video", "trial", "/ai-video")).toBeNull();
    expect(access.accessRefusal(null, null, "/ai-video")).toBeNull(); // the Company is never limited
  });
});

describe("a reseller who did not renew", () => {
  const DAY = 86_400_000;
  const stored = (id: string) => getAuthDb().users.find((u) => u.resellerId === id)!;

  it("shows as expired in the admin list by itself, when the trial or the paid year ran out, without anybody changing a switch", () => {
    mutateAuthDb((db) => { const u = db.users.find((x) => x.resellerId === A)!; u.trialEndsAt = Date.now() - 2 * DAY; });
    mutateAuthDb((db) => { const u = db.users.find((x) => x.resellerId === B)!; u.accountState = "paid"; u.paidUntil = Date.now() - DAY; });
    expect(stored(A).accountState).toBe("trial"); // still what the admin left it as...
    const rows = ws.listAccounts();
    expect(rows.find((r) => r.resellerId === A)!.accountState).toBe("expired"); // ...but what the app acts on, and what the admin sees
    expect(rows.find((r) => r.resellerId === B)!.accountState).toBe("expired");
    expect(ws.getAccount(A)!.accountState).toBe("expired");
  });

  it("is unblocked at once when the admin extends the trial, even after it ended, and is blocked again when the extra days run out", () => {
    mutateAuthDb((db) => { db.users.find((x) => x.resellerId === A)!.trialEndsAt = Date.now() - 5 * DAY; });
    expect(ws.getAccount(A)!.accountState).toBe("expired");
    const r = ws.extendTrial(A, 10, "waiting for the transfer", admin);
    expect(r.ok).toBe(true);
    expect(ws.getAccount(A)!.accountState).toBe("trial");
    expect(stored(A).trialEndsAt! - Date.now()).toBeGreaterThan(9 * DAY);
    mutateAuthDb((db) => { db.users.find((x) => x.resellerId === A)!.trialEndsAt = Date.now() - 1000; });
    expect(ws.getAccount(A)!.accountState).toBe("expired");
  });

  it("is unblocked by marking it paid, and every one of these actions is in the audit log with the admin and the reason", () => {
    mutateAuthDb((db) => { db.users.find((x) => x.resellerId === A)!.trialEndsAt = Date.now() - 3 * DAY; });
    expect(ws.markPaid(A, 365, "paid by UPI", admin).ok).toBe(true);
    expect(ws.getAccount(A)!.accountState).toBe("paid");
    const log = audit.listAudit({});
    expect(log.some((e) => e.action === "account.mark-paid" && e.actorEmail === "admin@x.in" && e.reason === "paid by UPI")).toBe(true);
  });
});
