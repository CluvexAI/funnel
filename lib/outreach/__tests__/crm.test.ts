// The CRM under Outreach: deals (with notes and activity), tasks, team, import and statistics. No network.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "outreach-crm-"));
process.env.OUTREACH_STORE_PATH = path.join(dir, "o.json");
process.env.OUTREACH_STORE_PATH_RS_1 = path.join(dir, "o1.json"); // every workspace a test uses needs its own temp file
process.env.OUTREACH_STORE_PATH_RS_2 = path.join(dir, "o2.json");

const X = await import("../extras");
const V = await import("../service");
const E = await import("../engine");
const { runInWorkspace } = await import("@/lib/workspace-context");

const NOW = Date.UTC(2026, 10, 18, 10, 0);
const cu = (r: unknown) => r as { ok: boolean; status?: number; error?: string; id?: string; deal?: import("../model").Deal; task?: import("../model").CrmTask; added?: number; duplicates?: number; rejected?: number; unmapped?: string[] };

describe("the team", () => {
  it("starts with the signed-in person, once, and keeps names unique", () => {
    runInWorkspace("rs_1", () => {
      X.seedOwner("Tanmoy Mondal", "t@x.test");
      X.seedOwner("Someone Else", "s@x.test"); // only seeds an empty team
      expect(V.snapshot().team).toMatchObject([{ name: "Tanmoy Mondal", email: "t@x.test", role: "owner" }]);
      expect(cu(X.saveMember({ name: "tanmoy mondal" })).status).toBe(409);
      expect(cu(X.saveMember({ name: "" })).status).toBe(400);
      const id = cu(X.saveMember({ name: "Asha Rao", email: "asha@x.test", role: "manager" })).id as string;
      expect(V.snapshot().team.find((t) => t.id === id)).toMatchObject({ role: "manager", email: "asha@x.test" });
      expect(cu(X.saveMember({ role: "bogus" }, id)).ok).toBe(true);
      expect(V.snapshot().team.find((t) => t.id === id)!.role).toBe("manager"); // an unknown role changes nothing
      expect(cu(X.saveMember({ name: "x" }, "ghost")).status).toBe(404);
    });
    runInWorkspace("rs_2", () => expect(V.snapshot().team).toEqual([])); // each workspace has its own team
  });
});

describe("deals", () => {
  it("keeps the fields of the deal screen, cleans them, and records the activity", () => {
    runInWorkspace("rs_1", () => {
      const owner = V.snapshot().team[0].id;
      const lst = cu(V.createList("Prospects")).id as string;
      const d = cu(X.saveDeal({ title: "  Acme retainer ", value: "₹ 50,000", stage: "meeting", tags: "priority, <b>big</b>, priority", responsibleId: owner, contactName: "Ann Lee", contactEmail: "ANN@acme.test", contactLinkedin: "linkedin.com/in/Ann-Lee/", listId: lst }, undefined, NOW)).deal!;
      expect(d).toMatchObject({ title: "Acme retainer", value: 50000, stage: "meeting", responsibleId: owner, contactName: "Ann Lee", contactEmail: "ann@acme.test", contactLinkedin: "https://www.linkedin.com/in/ann-lee", listId: lst, source: "manual" });
      expect(d.tags!.every((t) => !t.includes("<"))).toBe(true);
      expect(d.activity!.map((a) => a.kind)).toEqual(["created"]);
      // changing the stage is recorded; changing nothing else is not
      const moved = cu(X.saveDeal({ stage: "won" }, d.id, NOW + 1000)).deal!;
      expect(moved.activity!.map((a) => a.text)).toEqual(["Deal created.", "Moved from Meeting to Won."]);
      expect(cu(X.saveDeal({ value: 70000 }, d.id, NOW + 2000)).deal!.activity).toHaveLength(2);
      // unknown people, lists and stages are ignored; an empty name is refused
      expect(cu(X.saveDeal({ responsibleId: "ghost", listId: "ghost", stage: "bogus" }, d.id, NOW)).deal).toMatchObject({ responsibleId: undefined, listId: undefined, stage: "won" });
      expect(cu(X.saveDeal({ title: " " })).status).toBe(400);
      expect(cu(X.saveDeal({ title: "x" }, "ghost")).status).toBe(404);
    });
  });
  it("takes notes in the activity, and refuses an empty one", () => {
    runInWorkspace("rs_1", () => {
      const id = V.snapshot().deals[0].id;
      expect(cu(X.addDealNote(id, "  Called, wants a proposal.  ", NOW + 5000)).ok).toBe(true);
      expect(cu(X.addDealNote(id, "  ")).status).toBe(400);
      expect(cu(X.addDealNote("ghost", "x")).status).toBe(404);
      const a = V.snapshot().deals[0].activity!;
      expect(a[a.length - 1]).toMatchObject({ kind: "note", text: "Called, wants a proposal." });
    });
  });
  it("an automatic deal from a reply records where it came from", () => {
    const db = E.emptyDb();
    db.lists.push({ id: "l", name: "L", createdAt: 0 });
    db.prospects.push({ id: "p", listId: "l", firstName: "Ann", lastName: "Lee", email: "ann@co.test", emailStatus: "valid", emailNote: "", company: "Co", domain: "co.test", title: "", phone: "", linkedin: "https://www.linkedin.com/in/ann", icebreaker: "", tags: [], basis: "consent", source: "manual", addedAt: 0 });
    const c = { id: "c", name: "Spring push", status: "running" as const, listIds: ["l"], senderIds: [], steps: [{ id: "s1", type: "goal" as const, goal: "hot" as const }], rules: { skipStatuses: [], skipDuplicates: true, stopOnReply: true, stopOnCompanyReply: true, trackOpens: false, trackClicks: false, windowStart: 9, windowEnd: 17, weekdaysOnly: true, timezoneOffsetMin: 330, dailyLimit: 40, newPerDay: 25, missing: "skip" as const, startAt: 0, endAt: 0, autoDeal: true, linkedinDaily: {} }, createdAt: 0 };
    db.campaigns.push(c);
    E.enroll(db, c, 0);
    E.markEvent(db, db.enrollments[0].id, "reply", 5);
    expect(db.deals[0]).toMatchObject({ source: "auto", contactName: "Ann Lee", contactEmail: "ann@co.test", contactLinkedin: "https://www.linkedin.com/in/ann", listId: "l" });
    expect(db.deals[0].activity![0].text).toContain("Spring push");
  });
});

describe("tasks (schedule)", () => {
  it("schedules a task on a deal, marks it done, and writes both into the deal's activity", () => {
    runInWorkspace("rs_1", () => {
      const deal = V.snapshot().deals[0].id;
      const owner = V.snapshot().team[0].id;
      const t = cu(X.saveCrmTask({ title: "Call back", dealId: deal, dueAt: NOW + 86_400_000, responsibleId: owner }, undefined, NOW)).task!;
      expect(t).toMatchObject({ title: "Call back", dealId: deal, responsibleId: owner });
      expect(V.snapshot().crmTasks).toHaveLength(1);
      expect(cu(X.saveCrmTask({ done: true }, t.id, NOW + 1000)).task!.doneAt).toBe(NOW + 1000);
      expect(cu(X.saveCrmTask({ done: false }, t.id)).task!.doneAt).toBeUndefined();
      cu(X.saveCrmTask({ done: true }, t.id, NOW + 2000));
      const texts = V.snapshot().deals[0].activity!.map((a) => a.text);
      expect(texts).toContain("Scheduled task: Call back");
      expect(texts).toContain("Done: Call back");
      expect(cu(X.saveCrmTask({ dealId: V.snapshot().deals[0].id, title: "" })).status).toBe(400);
      expect(cu(X.saveCrmTask({ title: "Ghost deal", dealId: "ghost" }, undefined, NOW)).status).toBe(400); // an unknown deal is no deal
      expect(cu(X.saveCrmTask({ title: "No deal" }, undefined, NOW)).error).toMatch(/Create the deal first/);
      expect(cu(X.saveCrmTask({ title: "Made by", dealId: deal }, undefined, NOW, "Tanmoy Mondal")).task!.createdBy).toBe("Tanmoy Mondal");
      expect(cu(X.saveCrmTask({ dealId: V.snapshot().deals[0].id, title: "x" }, "ghost")).status).toBe(404);
    });
  });
  it("removing a person unassigns their deals and tasks instead of deleting them", () => {
    runInWorkspace("rs_1", () => {
      const asha = V.snapshot().team.find((t) => t.name === "Asha Rao")!.id;
      cu(X.saveDeal({ title: "Asha's deal", responsibleId: asha }, undefined, NOW));
      cu(X.saveCrmTask({ dealId: V.snapshot().deals[0].id, title: "Asha's task", responsibleId: asha }, undefined, NOW));
      expect(cu(X.deleteMember(asha)).ok).toBe(true);
      expect(V.snapshot().deals.find((d) => d.title === "Asha's deal")!.responsibleId).toBeUndefined();
      expect(V.snapshot().crmTasks.find((t) => t.title === "Asha's task")!.responsibleId).toBeUndefined();
      expect(cu(X.deleteMember(asha)).ok).toBe(false);
    });
  });
});

describe("import", () => {
  const csv = "Deal name,Value,Stage,Email,LinkedIn,Prospect name,Tags,Responsible,Notes,Color\nBeta contract,\"12,500\",Proposal,bob@beta.test,https://www.linkedin.com/in/bob,Bob Ray,\"a; b\",Tanmoy Mondal,\"Sent the quote\",red\nBeta contract,100,,bob@beta.test,,,,,,\n,5,,,,,,,,\nGamma,abc,Won,,,,,Nobody,,\n";
  it("creates deals with their stage, value, contact, tags and the matching team member, skipping duplicates and unnamed rows", () => {
    runInWorkspace("rs_1", () => {
      const r = cu(X.importDeals(csv, NOW));
      expect(r).toMatchObject({ ok: true, added: 2, duplicates: 1, rejected: 1, unmapped: ["Color"] });
      const beta = V.snapshot().deals.find((d) => d.title === "Beta contract")!;
      expect(beta).toMatchObject({ value: 12500, stage: "proposal", contactEmail: "bob@beta.test", contactName: "Bob Ray", source: "import", note: "Sent the quote", responsibleId: V.snapshot().team[0].id });
      expect(beta.tags).toEqual(["a", "b"]);
      const gamma = V.snapshot().deals.find((d) => d.title === "Gamma")!;
      expect(gamma).toMatchObject({ stage: "won", value: 0 });
      expect(gamma.responsibleId).toBeUndefined(); // "Nobody" is not on the team
      expect(cu(X.importDeals(csv, NOW)).added).toBe(0); // the same file twice adds nothing
    });
  });
  it("explains what is wrong with a file", () => {
    expect(cu(X.importDeals("")).status).toBe(400);
    expect(cu(X.importDeals("Value,Stage\n1,Won")).error).toMatch(/Deal name/);
    expect(cu(X.importDeals("Deal name")).status).toBe(400);
  });
});

describe("statistics", () => {
  it("counts deals and value by stage, win rate, average won, by person, by source and tasks", () => {
    const db = E.emptyDb();
    db.team.push({ id: "t1", name: "Tan", email: "", role: "owner", createdAt: 0 });
    const mk = (title: string, stage: import("../model").DealStage, value: number, over: Partial<import("../model").Deal> = {}) => db.deals.push({ id: title, title, prospectId: "", campaignId: "", stage, value, note: "", source: "manual", createdAt: NOW, updatedAt: NOW, ...over });
    mk("a", "new", 100, { responsibleId: "t1" }); mk("b", "meeting", 300); mk("c", "won", 1000, { responsibleId: "t1", source: "auto" }); mk("d", "won", 500, { responsibleId: "t1", source: "import" }); mk("e", "lost", 50);
    mk("old", "new", 1, { createdAt: NOW - 30 * 86_400_000 });
    db.crmTasks.push({ id: "k1", dealId: "a", title: "x", dueAt: NOW - 1000, note: "", createdAt: 0 }, { id: "k2", dealId: "a", title: "y", dueAt: NOW + 1000, note: "", createdAt: 0 }, { id: "k3", dealId: "a", title: "z", dueAt: NOW, doneAt: NOW - 1000, note: "", createdAt: 0 });
    const s = X.dealStats(db, NOW);
    expect(s).toMatchObject({ total: 6, open: { count: 3, value: 401 }, won: { count: 2, value: 1500 }, lost: { count: 1, value: 50 }, winRate: 67, averageWon: 750 });
    expect(s.byStage.find((x) => x.stage === "won")).toEqual({ stage: "won", count: 2, value: 1500 });
    expect(s.byPerson.find((p) => p.id === "t1")).toMatchObject({ open: 1, won: 2, wonValue: 1500 });
    expect(s.byPerson.find((p) => p.id === "")).toMatchObject({ name: "Unassigned", open: 2 });
    expect(s.bySource).toEqual({ manual: 4, auto: 1, import: 1 });
    expect(s.tasks).toEqual({ open: 2, overdue: 1, doneLast7Days: 1 });
    expect(s.createdByWeek).toHaveLength(8);
    expect(s.createdByWeek.reduce((n, w) => n + w.n, 0)).toBe(6); // the 30-day-old deal is still inside the eight weeks
  });
  it("says nothing about a win rate until something has closed", () => {
    expect(X.dealStats(E.emptyDb(), NOW)).toMatchObject({ total: 0, winRate: null, averageWon: 0, open: { count: 0, value: 0 } });
  });
});

describe("the task dialog's fields", () => {
  it("keeps the kind, the start and end, guests, location, a video link, availability and the description, and cleans them", () => {
    runInWorkspace("rs_1", () => {
      const deal = V.snapshot().deals[0].id;
      const owner = V.snapshot().team[0].id;
      const start = NOW + 3600_000;
      const t = cu(X.saveCrmTask({ title: "Demo with Ann", kind: "meeting", startAt: start, endAt: start + 1800_000, allDay: false, guests: "ann@x.test, <b>Bob</b>\n, ", description: "Agenda: pricing", location: "Pune office", videoUrl: "https://meet.example.com/abc", busy: true, responsibleId: owner, dealId: deal }, undefined, NOW)).task!;
      expect(t).toMatchObject({ kind: "meeting", dueAt: start, endAt: start + 1800_000, allDay: false, location: "Pune office", videoUrl: "https://meet.example.com/abc", busy: true, note: "Agenda: pricing", dealId: deal, responsibleId: owner });
      expect(t.guests!.every((g) => !g.includes("<"))).toBe(true);
      expect(t.guests).toHaveLength(2);
      expect(V.snapshot().deals.find((d) => d.id === deal)!.activity!.map((a) => a.text)).toContain("Scheduled meeting: Demo with Ann");
    });
  });
  it("defaults to a plain task, ignores an unknown kind, and refuses a name-less task by naming its kind", () => {
    runInWorkspace("rs_1", () => {
      expect(cu(X.saveCrmTask({ dealId: V.snapshot().deals[0].id, title: "Plain" }, undefined, NOW)).task!.kind).toBe("task");
      expect(cu(X.saveCrmTask({ dealId: V.snapshot().deals[0].id, title: "Odd", kind: "fax" }, undefined, NOW)).task!.kind).toBe("task");
      expect(cu(X.saveCrmTask({ dealId: V.snapshot().deals[0].id, title: " ", kind: "call" }, undefined, NOW)).error).toBe("Enter a name for the call.");
    });
  });
  it("won't end before it starts, and only keeps a web link as the video call", () => {
    runInWorkspace("rs_1", () => {
      expect(cu(X.saveCrmTask({ dealId: V.snapshot().deals[0].id, title: "Backwards", startAt: NOW, endAt: NOW - 1 }, undefined, NOW)).status).toBe(400);
      expect(cu(X.saveCrmTask({ dealId: V.snapshot().deals[0].id, title: "Bad link", videoUrl: "javascript:alert(1)" }, undefined, NOW)).task!.videoUrl).toBe("");
      expect(cu(X.saveCrmTask({ dealId: V.snapshot().deals[0].id, title: "Bad link 2", videoUrl: "not a url" }, undefined, NOW)).task!.videoUrl).toBe("");
      expect(cu(X.saveCrmTask({ dealId: V.snapshot().deals[0].id, title: "Open ended", startAt: NOW, endAt: null }, undefined, NOW)).task!.endAt).toBeUndefined();
    });
  });
  it("editing changes only what is sent and can clear the end", () => {
    runInWorkspace("rs_1", () => {
      const t = cu(X.saveCrmTask({ dealId: V.snapshot().deals[0].id, title: "Edit me", kind: "call", startAt: NOW, endAt: NOW + 600_000, location: "Phone", busy: true }, undefined, NOW)).task!;
      const e = cu(X.saveCrmTask({ dealId: V.snapshot().deals[0].id, title: "Edited" }, t.id, NOW)).task!;
      expect(e).toMatchObject({ title: "Edited", kind: "call", endAt: NOW + 600_000, location: "Phone", busy: true });
      expect(cu(X.saveCrmTask({ endAt: null, busy: false }, t.id, NOW)).task).toMatchObject({ busy: false });
      expect(cu(X.saveCrmTask({}, t.id)).task!.endAt).toBeUndefined();
    });
  });
});

describe("closing a deal: when, and why it was lost", () => {
  it("records the closing time and the loss reason, and clears them if the deal is reopened", () => {
    runInWorkspace("rs_1", () => {
      const d = cu(X.saveDeal({ title: "Closing test", stage: "meeting" }, undefined, NOW)).deal!;
      expect(d.closedAt).toBeUndefined();
      const lost = cu(X.saveDeal({ stage: "lost", lossReason: "Price too high" }, d.id, NOW + 1000)).deal!;
      expect(lost).toMatchObject({ stage: "lost", closedAt: NOW + 1000, lossReason: "Price too high" });
      expect(lost.activity!.map((a) => a.text)).toContain("Moved from Meeting to Lost (Price too high).");
      expect(cu(X.saveDeal({ lossReason: "Chose a competitor" }, d.id, NOW + 2000)).deal).toMatchObject({ closedAt: NOW + 1000, lossReason: "Chose a competitor" }); // editing the reason doesn't move the closing time
      const reopened = cu(X.saveDeal({ stage: "proposal" }, d.id, NOW + 3000)).deal!;
      expect(reopened.closedAt).toBeUndefined();
      expect(reopened.lossReason).toBeUndefined();
      const won = cu(X.saveDeal({ stage: "won", lossReason: "should be dropped" }, d.id, NOW + 4000)).deal!;
      expect(won).toMatchObject({ stage: "won", closedAt: NOW + 4000 });
      expect(won.lossReason).toBeUndefined(); // a reason only belongs to a lost deal
      expect(cu(X.saveDeal({ title: "Born won", stage: "won" }, undefined, NOW)).deal!.closedAt).toBe(NOW);
    });
  });
  it("imported won and lost deals get a closing time too", () => {
    runInWorkspace("rs_1", () => {
      expect(cu(X.importDeals("Deal name,Stage\nImported win,Won\nImported open,Meeting\n", NOW)).added).toBe(2);
      const all = V.snapshot().deals;
      expect(all.find((x) => x.title === "Imported win")!.closedAt).toBe(NOW);
      expect(all.find((x) => x.title === "Imported open")!.closedAt).toBeUndefined();
    });
  });
});

describe("statistics for a period", () => {
  const S = async () => await import("../crm-stats");
  const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime();
  const mk = (title: string, over: Partial<import("../model").Deal>): import("../model").Deal => ({ id: title, title, prospectId: "", campaignId: "", stage: "new", value: 0, note: "", source: "manual", createdAt: 0, updatedAt: 0, ...over });

  it("knows today, this week (Monday to Sunday), this month and custom days", async () => {
    const { periodRange } = await S();
    const wed = at(2026, 11, 18); // a Wednesday
    expect(periodRange("today", wed)).toEqual({ from: at(2026, 11, 18, 0), to: at(2026, 11, 19, 0) });
    expect(periodRange("week", wed)).toEqual({ from: at(2026, 11, 16, 0), to: at(2026, 11, 23, 0) });
    expect(periodRange("week", at(2026, 11, 22))).toEqual({ from: at(2026, 11, 16, 0), to: at(2026, 11, 23, 0) }); // Sunday belongs to the week that began on Monday
    expect(periodRange("month", wed)).toEqual({ from: at(2026, 11, 1, 0), to: at(2026, 12, 1, 0) });
    expect(periodRange("month", at(2026, 12, 31))).toEqual({ from: at(2026, 12, 1, 0), to: at(2027, 1, 1, 0) });
    expect(periodRange("custom", wed, { from: "2026-11-01", to: "2026-11-03" })).toEqual({ from: at(2026, 11, 1, 0), to: at(2026, 11, 4, 0) }); // the last day is included
    expect(periodRange("custom", wed, { from: "2026-11-05", to: "2026-11-02" })).toEqual({ from: at(2026, 11, 2, 0), to: at(2026, 11, 6, 0) }); // reversed dates are put right
    expect(periodRange("custom", wed, { from: "nonsense" })).toEqual({ from: at(2026, 11, 18, 0), to: at(2026, 11, 19, 0) });
  });
  it("counts deals created, won (with their value) and lost in the period, by the day they closed", async () => {
    const { periodRange, periodStats } = await S();
    const deals = [
      mk("new today", { createdAt: at(2026, 11, 18) }),
      mk("new yesterday", { createdAt: at(2026, 11, 17) }),
      mk("won today", { stage: "won", value: 1000, closedAt: at(2026, 11, 18, 9), responsibleId: "t1" }),
      mk("won today 2", { stage: "won", value: 500, closedAt: at(2026, 11, 18, 15), responsibleId: "t1" }),
      mk("won last month", { stage: "won", value: 9999, closedAt: at(2026, 10, 30) }),
      mk("lost today", { stage: "lost", closedAt: at(2026, 11, 18), lossReason: "Price too high" }),
      mk("lost today 2", { stage: "lost", closedAt: at(2026, 11, 18), lossReason: "Price too high" }),
      mk("lost today 3", { stage: "lost", closedAt: at(2026, 11, 18), lossReason: "No response" }),
      mk("lost no reason", { stage: "lost", closedAt: at(2026, 11, 18) }),
      mk("old win without a closing time", { stage: "won", value: 70, updatedAt: at(2026, 11, 18, 10) }), // falls back to the last update
    ];
    const t = periodStats(deals, periodRange("today", at(2026, 11, 18)));
    expect(t).toMatchObject({ created: 1, won: 3, wonValue: 1570, averageWon: 523, lost: 4, winRate: 43 });
    expect(t.lossReasons).toEqual([{ reason: "Price too high", count: 2 }, { reason: "No reason given", count: 1 }, { reason: "No response", count: 1 }]);
    expect(t.wonByPerson[0]).toEqual({ id: "t1", won: 2, value: 1500 });
    const month = periodStats(deals, periodRange("month", at(2026, 11, 18)));
    expect(month.created).toBe(2);
    expect(month.won).toBe(3); // the October win is outside November
  });
  it("is empty and says no win rate when nothing closed", async () => {
    const { periodRange, periodStats } = await S();
    expect(periodStats([], periodRange("today", NOW))).toEqual({ created: 0, won: 0, wonValue: 0, averageWon: 0, lost: 0, winRate: null, lossReasons: [], wonByPerson: [] });
  });
});
