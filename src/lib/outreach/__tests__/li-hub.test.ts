// My network, Connection requests, the AI Employee's search count, and a goal given to the AI Employee. No network.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "outreach-hub-"));
process.env.OUTREACH_STORE_PATH = path.join(dir, "o.json");
process.env.OUTREACH_STORE_PATH_RS_1 = path.join(dir, "o1.json");
process.env.OUTREACH_STORE_PATH_RS_2 = path.join(dir, "o2.json");
process.env.OUTREACH_GOOGLE_SEARCHES_PER_DAY = "50";
process.env.OUTREACH_AI_SEARCHES_PER_DAY = "50";

const E = await import("../engine");
const H = await import("../li-hub");
const G = await import("../google-find");
const V = await import("../service");
const { mutate } = await import("../store");
const { runInWorkspace } = await import("@/lib/workspace-context");

const NOW = Date.UTC(2026, 10, 17, 10, 0);
const meter: Parameters<typeof G.googleFind>[3] = async (fn) => { try { return { ok: true, value: await fn() }; } catch (e) { return { ok: false, status: 502, error: e instanceof Error ? e.message : "x" }; } };

function seedAccounts() {
  mutate((db) => {
    Object.assign(db, E.emptyDb());
    db.liAccounts.push({ id: "a1", name: "Sam", url: "https://www.linkedin.com/in/sam", paused: false, createdAt: 0, connectedAt: 1 } as never, { id: "a2", name: "Alex", url: "https://www.linkedin.com/in/alex", paused: false, createdAt: 0, connectedAt: 1 } as never);
  });
}

describe("My network", () => {
  it("saves the connections the extension read, updates repeats instead of duplicating, and keeps each account's own", () => runInWorkspace("rs_1", () => {
    seedAccounts();
    const people = [{ name: "Asha Rao", headline: "Digital Marketer", url: "https://www.linkedin.com/in/asha", location: "Pune" }, { name: "Bob Ray", url: "linkedin.com/in/bob" }, { name: "", url: "https://www.linkedin.com/in/noname" }, { name: "Not LinkedIn", url: "https://example.com/in/x" }];
    expect(H.saveNetwork("a1", people, NOW)).toEqual({ ok: true, added: 2, updated: 0, total: 2 });
    expect(H.saveNetwork("a1", [{ name: "Asha R.", headline: "Head of Growth", url: "https://www.linkedin.com/in/asha" }], NOW + 1)).toEqual({ ok: true, added: 0, updated: 1, total: 2 });
    expect(H.saveNetwork("a2", [people[0]], NOW)).toMatchObject({ ok: true, added: 1, total: 1 });
    expect(H.saveNetwork("nope", people)).toMatchObject({ ok: false, status: 404 });
    expect(H.saveNetwork("a1", [])).toMatchObject({ ok: false, status: 400 });
    const all = H.networkView("", "", 0);
    expect(all).toMatchObject({ total: 3, accounts: [{ id: "a1", count: 2 }, { id: "a2", count: 1 }] });
    const mine = H.networkView("a1", "growth", 0);
    expect(mine.rows).toMatchObject([{ name: "Asha R.", headline: "Head of Growth", account: "Sam" }]);
  }));
});

describe("Connection requests", () => {
  it("lists every request the extension sent with what LinkedIn did, and counts them", () => runInWorkspace("rs_1", () => {
    seedAccounts();
    mutate((db) => {
      db.campaigns.push({ id: "c1", name: "Connect: founders", status: "running", listIds: [], senderIds: [], liAccountIds: ["a1"], steps: [], rules: {}, createdAt: 0 } as never);
      for (const [i, who] of ["Ann", "Bo", "Cy", "Di"].entries()) db.prospects.push({ id: `p${i}`, listId: "l", firstName: who, lastName: "X", email: "", emailStatus: "unknown", emailNote: "", company: "Acme", domain: "", title: "Founder", phone: "", linkedin: `https://www.linkedin.com/in/${who}`, icebreaker: "", tags: [], basis: "consent", source: "manual", addedAt: 0 } as never);
      const t = (id: string, p: string, o: Record<string, unknown>) => db.tasks.push({ id, enrollmentId: `e${p}`, campaignId: "c1", prospectId: p, action: "connect", note: "Hi", accountId: "a1", dueAt: NOW - 1000, ...o } as never);
      t("t1", "p0", { doneAt: NOW - 1000, outcome: "sent" });
      t("t2", "p1", { doneAt: NOW - 2 * 86_400_000, outcome: "pending" });
      t("t3", "p2", { skippedAt: NOW - 500 });
      t("t4", "p3", {});
      db.tasks.push({ id: "t5", enrollmentId: "ex", campaignId: "c1", prospectId: "p0", action: "view", note: "", accountId: "a1", dueAt: NOW, doneAt: NOW } as never);
    });
    const r = H.connectionRequests(NOW);
    expect(Object.fromEntries(r.rows.map((x) => [x.name, x.status]))).toEqual({ "Ann X": "sent", "Bo X": "pending", "Cy X": "skipped", "Di X": "waiting" });
    expect(r.rows[r.rows.length - 1].name).toBe("Bo X"); // newest first: the one from two days ago is last
    expect(r.rows.find((x) => x.name === "Ann X")).toMatchObject({ account: "Sam", campaign: "Connect: founders", title: "Founder", company: "Acme", note: "Hi", url: "https://www.linkedin.com/in/Ann" });
    expect(r.stats).toEqual({ today: 1, week: 2, total: 2, waiting: 1, accepted: 0 });
  }));
});

const items = (n: number, tag: string) => Array.from({ length: n }, (_, i) => ({ title: `${tag}${i} Person - Digital Marketer | LinkedIn`, snippet: `Mumbai, Maharashtra, India · ${tag}${i}@gmail.com`, url: `https://www.linkedin.com/in/${tag}${i}` }));
const ask = async (_s: string, _t: string, _m?: number, payload?: unknown) => ({ json: payload ? { results: [] } : { intitle: "digital-marketer", location: "India" }, engine: "lmstudio" as const, why: "" });

describe("what the AI Employee searched", () => {
  it("counts every Google search and sentence it made, with what each found", () => runInWorkspace("rs_2", async () => {
    mutate((db) => { Object.assign(db, E.emptyDb()); });
    const f = { ...(await import("../search")).emptyFilters(), jobTitles: ["Digital Marketer"] };
    await G.googleFind(f, 0, true, meter, { configured: () => true, fetchSerp: async () => ({ ok: true, provider: "brightdata", items: items(3, "a") }), ask: ask as never, now: NOW });
    await G.googleFind(f, 1, true, meter, { configured: () => true, fetchSerp: async () => ({ ok: true, provider: "brightdata", items: items(2, "b") }), ask: ask as never, now: NOW + 1000 });
    const s = H.searchStats(NOW + 2000);
    expect(s).toMatchObject({ today: 2, week: 2, total: 2, people: 5 });
    expect(s.history[0]).toMatchObject({ kind: "google", page: 1, found: 2, added: 2, q: expect.stringContaining("digital-marketer") });
    // a search that was skipped (Google not set up) is not counted
    await G.googleFind(f, 0, true, meter, { configured: () => false, browserOn: () => false, now: NOW });
    expect(H.searchStats(NOW).total).toBe(2);
    expect(H.searchStats(NOW + 3 * 86_400_000).today).toBe(0);
  }));
});

describe("a goal given to the AI Employee", () => {
  it("searches page after page, saves people to a list it makes, and stops at the number asked for", () => runInWorkspace("rs_2", async () => {
    mutate((db) => { Object.assign(db, E.emptyDb()); });
    let page = -1;
    const deps = { configured: () => true, ask: ask as never, now: NOW, fetchSerp: async (_q: string, p: number) => { page = p; return { ok: true as const, provider: "brightdata", items: items(10, `g${p}x`) }; } };
    const r = await G.runGoal({ goal: "Find 15 freelance digital marketers in India", target: 15, useAi: true }, meter, deps);
    expect(r).toMatchObject({ ok: true, stopped: "target", pages: 2, found: 20, added: 20, listName: expect.stringMatching(/^AI Employee: Find 15 freelance/) });
    expect(page).toBe(1);
    if (r.ok) {
      const list = V.snapshot().lists.find((l) => l.id === r.listId)!;
      expect(list.count).toBe(20);
      expect(r.q).toContain("digital-marketer");
    }
    const s = H.searchStats(NOW);
    expect(s).toMatchObject({ total: 2, goals: 1 });
    expect(s.history.every((h) => h.kind === "goal" && h.goal === "Find 15 freelance digital marketers in India")).toBe(true);
  }));

  it("stops when the results run out, when Google is not set up, and refuses an empty goal", () => runInWorkspace("rs_2", async () => {
    mutate((db) => { Object.assign(db, E.emptyDb()); db.lists.push({ id: "mine", name: "My list", createdAt: 0 }); });
    const some = { configured: () => true, ask: ask as never, now: NOW, fetchSerp: async (_q: string, p: number) => ({ ok: true as const, provider: "brightdata", items: p === 0 ? items(4, "z") : [] }) };
    const out = await G.runGoal({ goal: "Digital marketers in India", target: 50, listId: "mine" }, meter, some);
    expect(out).toMatchObject({ ok: true, stopped: "no-more", added: 4, listId: "mine", listName: "My list", pages: 2 });
    expect(await G.runGoal({ goal: "Plumbers", target: 10 }, meter, { configured: () => false, browserOn: () => false })).toMatchObject({ ok: true, stopped: "skipped", added: 0, why: expect.stringMatching(/isn't set up/) });
    expect(await G.runGoal({ goal: "  " }, meter)).toMatchObject({ ok: false, status: 400 });
  }));
});
