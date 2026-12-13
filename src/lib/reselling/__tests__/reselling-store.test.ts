import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "reselling-server-test-"));
const file = path.join(dir, "reselling.json");
process.env.RESELLING_STORE_PATH = file;
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const store = await import("../store");

const db = (extra: object = {}) => ({ version: 1, clients: [], ledger: [], resellers: [{ id: "rs-root", sponsorId: null, code: "abc", name: "Main reseller" }], ...extra });

beforeEach(() => writeFileSync(file, JSON.stringify({ version: 1, rev: 0, doc: null })));

describe("revisions", () => {
  it("starts empty, saves the first database, and refuses a stale revision", () => {
    expect(store.readReselling()).toEqual({ rev: 0, doc: null });
    expect(store.writeReselling(JSON.stringify(db()), null)).toEqual({ ok: true, rev: 1 });
    expect(store.writeReselling(JSON.stringify(db({ monthlySalesGoal: 9 })), 1)).toEqual({ ok: true, rev: 2 });
    expect(store.writeReselling(JSON.stringify(db({ monthlySalesGoal: 1 })), 1)).toMatchObject({ ok: false, reason: "conflict", rev: 2 });
    expect(store.readReselling().doc).toMatchObject({ monthlySalesGoal: 9 });
  });

  it("rejects things that are not a Reselling database", () => {
    for (const bad of [null, 5, "not json", "[]", "{}", JSON.stringify({ version: 2, clients: [], ledger: [] }), JSON.stringify({ version: 1, clients: "x", ledger: [] }), JSON.stringify({ version: 1, clients: [], ledger: [], resellers: "x" })]) {
      expect(store.writeReselling(bad, 0), String(bad)).toMatchObject({ ok: false, reason: "invalid" });
    }
    expect(store.writeReselling("x".repeat(store.MAX_RESELLING_BYTES + 1), 0)).toMatchObject({ ok: false, reason: "invalid" });
    expect(store.readReselling().rev).toBe(0);
  });

  it("reads a database saved before revisions existed as revision 1, then moves on from it", () => {
    writeFileSync(file, JSON.stringify(db({ signupSlug: "old1" })));
    expect(store.readReselling()).toMatchObject({ rev: 1, doc: { signupSlug: "old1" } });
    expect(store.writeReselling(JSON.stringify(db({ signupSlug: "old1", monthlyTrialQuota: 5 })), 1)).toEqual({ ok: true, rev: 2 });
  });
});

describe("a reseller's view", () => {
  const tree = {
    version: 1,
    resellers: [
      { id: "root", sponsorId: null }, { id: "a", sponsorId: "root" }, { id: "b", sponsorId: "a" }, { id: "c", sponsorId: "root" },
    ],
    clients: [{ id: "k1", resellerId: "a" }, { id: "k2", resellerId: "b" }, { id: "k3", resellerId: "c" }],
    ledger: [
      { id: "s1", resellerId: "b", overrides: [{ resellerId: "a" }] },
      { id: "s2", resellerId: "c", overrides: [{ resellerId: "root" }] },
      { id: "s3", resellerId: "root", overrides: [] },
    ],
  };

  it("shows only themselves, their downline, those clients and the sales they appear in", () => {
    const a = store.networkOf(tree, "a") as { resellers: { id: string }[]; clients: { id: string }[]; ledger: { id: string }[] };
    expect(a.resellers.map((r) => r.id)).toEqual(["a", "b"]);
    expect(a.clients.map((c) => c.id)).toEqual(["k1", "k2"]);
    expect(a.ledger.map((l) => l.id)).toEqual(["s1"]);
    const c = store.networkOf(tree, "c") as { resellers: { id: string }[]; ledger: { id: string }[] };
    expect(c.resellers.map((r) => r.id)).toEqual(["c"]);
    expect(c.ledger.map((l) => l.id)).toEqual(["s2"]);
  });

  it("does not leak the rest, and survives a cycle or a missing reseller", () => {
    const b = store.networkOf(tree, "b") as { resellers: { id: string }[]; clients: unknown[] };
    expect(b.resellers.map((r) => r.id)).toEqual(["b"]);
    const cyc = { version: 1, resellers: [{ id: "x", sponsorId: "y" }, { id: "y", sponsorId: "x" }], clients: [], ledger: [] };
    expect((store.networkOf(cyc, "x") as { resellers: unknown[] }).resellers).toHaveLength(2);
    expect((store.networkOf({ version: 1 }, "zzz") as { resellers: unknown[] }).resellers).toEqual([]);
  });
});

describe("appointReseller (partner adding resellers)", () => {
  const NOW = Date.UTC(2026, 11, 6, 8, 0, 0);
  const seed = {
    version: 1,
    clients: [],
    ledger: [],
    resellers: [
      { id: "rs-root", sponsorId: null, code: "root", name: "Main reseller", status: "active", trialEndsAt: null, expiresAt: null, terms: { resellerKeep: null, sponsorOverrides: [0, 0] } },
      { id: "rs-tanu", sponsorId: null, code: "tanu", name: "Tanu Mondal", status: "trial", trialEndsAt: NOW + 86_400_000, expiresAt: null, terms: { resellerKeep: null, sponsorOverrides: [0, 0] } },
      { id: "rs-other", sponsorId: null, code: "other", name: "Other Partner", status: "active", trialEndsAt: null, expiresAt: null, terms: { resellerKeep: null, sponsorOverrides: [0, 0] } },
    ],
  };

  it("places a partner-appointed reseller under the partner on a 15-day trial and preserves other resellers", () => {
    store.writeReselling(JSON.stringify(seed), 0, NOW);
    const r = store.appointReseller({ name: "Sub Agent", contact: "sub@example.com" }, { kind: "reseller", resellerId: "rs-tanu" }, NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.reseller).toMatchObject({
      name: "Sub Agent",
      contact: "sub@example.com",
      sponsorId: "rs-tanu",
      status: "trial",
      trialEndsAt: NOW + 15 * 86_400_000,
    });
    const full = store.readReselling().doc as { resellers: { id: string; sponsorId: string | null }[] };
    expect(full.resellers).toHaveLength(4);
    expect(full.resellers.find((x) => x.id === "rs-other")).toBeTruthy();

    // Partner can also place a second reseller under their existing appointee
    const r2 = store.appointReseller({ name: "Level 2 Agent", sponsorId: String(r.reseller.id) }, { kind: "reseller", resellerId: "rs-tanu" }, NOW);
    expect(r2.ok && r2.reseller.sponsorId).toBe(r.reseller.id);
  });

  it("refuses appointing under another partner outside the partner's network or when suspended/expired", () => {
    store.writeReselling(JSON.stringify(seed), 0, NOW);
    const badSponsor = store.appointReseller({ name: "Steal", sponsorId: "rs-other" }, { kind: "reseller", resellerId: "rs-tanu" }, NOW);
    expect(badSponsor).toMatchObject({ ok: false, status: 403 });

    const lapsed = store.appointReseller({ name: "Late" }, { kind: "reseller", resellerId: "rs-tanu" }, NOW + 2 * 86_400_000);
    expect(lapsed).toMatchObject({ ok: false, status: 403 });
  });
});
