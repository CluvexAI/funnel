// Campaign schedules: the weekly timetable with a real time zone, the rules that make it valid, and a campaign running only inside it. No network.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "outreach-sched-"));
process.env.OUTREACH_STORE_PATH = path.join(dir, "o.json");
process.env.OUTREACH_STORE_PATH_RS_1 = path.join(dir, "o1.json");

const S = await import("../schedule");
const E = await import("../engine");
const M = await import("../model");
const V = await import("../service");
const { mutate } = await import("../store");
const { runInWorkspace } = await import("@/lib/workspace-context");

const WEEKDAYS = { timezone: "Asia/Kolkata", days: S.defaultDays() }; // Mon to Fri, 9:00 AM to 6:00 PM
const utc = (y: number, mo: number, d: number, h: number, mi = 0) => Date.UTC(y, mo - 1, d, h, mi);

describe("what a valid schedule is", () => {
  const ok = { name: "New schedule", timezone: "Asia/Kolkata", days: S.defaultDays() };
  it("has a name, a real time zone, times on the half hour, and at least one day on", () => {
    expect(S.cleanSchedule(ok)).toMatchObject({ ok: true, name: "New schedule", timezone: "Asia/Kolkata" });
    expect(S.cleanSchedule({ ...ok, name: "  " })).toMatchObject({ ok: false, error: "Give the schedule a name." });
    expect(S.cleanSchedule({ ...ok, timezone: "Mars/Olympus" })).toMatchObject({ ok: false, error: expect.stringMatching(/time zone/) });
    expect(S.cleanSchedule({ ...ok, timezone: undefined })).toMatchObject({ ok: false });
    expect(S.cleanSchedule({ ...ok, days: ok.days.map((d) => ({ ...d, enabled: false })) })).toMatchObject({ ok: false, error: "Turn on at least one day." });
    const bad = ok.days.map((d, i) => (i === 2 ? { enabled: true, start: 600, end: 540 } : d));
    expect(S.cleanSchedule({ ...ok, days: bad })).toMatchObject({ ok: false, error: "Wednesday: the end time must be after the start time." });
    const rounded = S.cleanSchedule({ ...ok, days: ok.days.map((d) => ({ ...d, start: 547, end: 1080 })) });
    expect(rounded.ok && rounded.days[0]).toMatchObject({ start: 540, end: 1080 });
  });
  it("describes itself in words and has a label for every half hour", () => {
    expect(S.describeSchedule({ days: S.defaultDays() })).toBe("Mon-Fri 9:00 AM to 6:00 PM");
    const d = S.defaultDays(); d[2].start = 600; d[5].enabled = true;
    expect(S.describeSchedule({ days: d })).toBe("Mon, Tue, Thu, Fri, Sat 9:00 AM to 6:00 PM; Wed 10:00 AM to 6:00 PM");
    expect(S.timeLabel(0)).toBe("12:00 AM");
    expect(S.timeLabel(12 * 60 + 30)).toBe("12:30 PM");
    expect(S.timeLabel(1440)).toBe("12:00 AM (end of day)");
    expect(S.TIME_OPTIONS[0]).toBe(0);
    expect(S.TIME_OPTIONS.at(-1)).toBe(1440);
  });
});

describe("inside the schedule, in its own time zone", () => {
  it("opens and closes on the clock of the zone, and is closed on a day that is off", () => {
    expect(S.inSchedule(utc(2026, 11, 17, 4, 30), WEEKDAYS)).toBe(true); // Tuesday 10:00 in India
    expect(S.inSchedule(utc(2026, 11, 17, 2, 30), WEEKDAYS)).toBe(false); // 8:00
    expect(S.inSchedule(utc(2026, 11, 17, 3, 30), WEEKDAYS)).toBe(true); // 9:00 exactly
    expect(S.inSchedule(utc(2026, 11, 17, 12, 15), WEEKDAYS)).toBe(true); // 17:45
    expect(S.inSchedule(utc(2026, 11, 17, 12, 30), WEEKDAYS)).toBe(false); // 18:00: the end is not inside
    expect(S.inSchedule(utc(2026, 11, 21, 4, 30), WEEKDAYS)).toBe(false); // Saturday
  });
  it("follows daylight saving because the zone is a real one", () => {
    const ny = { timezone: "America/New_York", days: S.defaultDays() };
    expect(S.inSchedule(utc(2026, 11, 17, 14, 0), ny)).toBe(true); // winter: 9:00 is 14:00 UTC
    expect(S.inSchedule(utc(2026, 11, 17, 13, 45), ny)).toBe(false);
    expect(S.inSchedule(utc(2026, 7, 14, 13, 0), ny)).toBe(true); // summer: 9:00 is 13:00 UTC
    expect(S.inSchedule(utc(2026, 7, 14, 12, 45), ny)).toBe(false);
  });
  it("still honours the campaign's start and end dates", () => {
    expect(S.inSchedule(utc(2026, 11, 17, 4, 30), WEEKDAYS, { startAt: utc(2026, 11, 18, 0) })).toBe(false);
    expect(S.inSchedule(utc(2026, 11, 17, 4, 30), WEEKDAYS, { endAt: utc(2026, 11, 16, 0) })).toBe(false);
  });
  it("finds the next opening, even across a weekend, and the calendar day of the zone", () => {
    expect(S.nextInSchedule(utc(2026, 11, 20, 13, 0), WEEKDAYS)).toBe(utc(2026, 11, 23, 3, 30)); // Friday 18:30 -> Monday 9:00 in India
    expect(S.nextInSchedule(utc(2026, 11, 17, 2, 30), WEEKDAYS)).toBe(utc(2026, 11, 17, 3, 30));
    expect(S.dayKeyTz(utc(2026, 11, 17, 20, 0), "Asia/Kolkata")).toBe("2026-11-18"); // 1:30 the next morning there
    expect(S.dayKeyTz(utc(2026, 11, 17, 20, 0), "America/New_York")).toBe("2026-11-17");
  });
  it("lists the time zones with their offsets, west to east", () => {
    const list = S.timezoneList(utc(2026, 11, 17, 0));
    expect(list.find((z) => z.id === "Asia/Kolkata")).toMatchObject({ label: "(GMT+05:30) Asia/Kolkata", offset: 330 });
    expect(list.find((z) => z.id === "America/New_York")).toMatchObject({ label: "(GMT-05:00) America/New_York" });
    expect(list.map((z) => z.offset)).toEqual([...list.map((z) => z.offset)].sort((a, b) => a - b));
  });
});

describe("saving, using and deleting schedules", () => {
  it("keeps unique names, refuses a bad one, and deleting frees the campaigns that used it", () => runInWorkspace("rs_1", () => {
    mutate((db) => { Object.assign(db, E.emptyDb()); db.lists.push({ id: "l", name: "L", createdAt: 0 }); });
    const input = { name: "Office hours", timezone: "Asia/Kolkata", days: S.defaultDays() };
    const made = V.saveSchedule(input);
    expect(made).toMatchObject({ ok: true, schedule: { name: "Office hours", timezone: "Asia/Kolkata" } });
    if (!made.ok) return;
    expect(V.saveSchedule({ ...input, name: "office HOURS" })).toMatchObject({ ok: false, status: 409 });
    expect(V.saveSchedule({ ...input, timezone: "Nope/Nope" })).toMatchObject({ ok: false, status: 400 });
    expect(V.saveSchedule({ ...input, name: "Renamed" }, made.schedule.id)).toMatchObject({ ok: true, schedule: { id: made.schedule.id, name: "Renamed" } });
    expect(V.saveSchedule(input, "nope")).toMatchObject({ ok: false, status: 404 });
    expect(V.snapshot().schedules).toHaveLength(1);
    const camp = V.saveCampaign({ name: "Mail", listIds: ["l"], steps: [], scheduleId: made.schedule.id }) as { id: string };
    expect(V.snapshot().campaigns[0].scheduleId).toBe(made.schedule.id);
    expect(V.saveCampaign({ scheduleId: "nope" }, camp.id)).toMatchObject({ ok: true });
    expect(V.snapshot().campaigns[0].scheduleId).toBeUndefined(); // an unknown schedule is not kept
    V.saveCampaign({ scheduleId: made.schedule.id }, camp.id);
    expect(V.deleteSchedule(made.schedule.id)).toEqual({ ok: true, released: 1 });
    expect(V.snapshot().campaigns[0].scheduleId).toBeUndefined();
    expect(V.deleteSchedule("nope")).toMatchObject({ ok: false, status: 404 });
  }));
});

describe("a campaign runs only inside its schedule", () => {
  const TUE_10AM_IST = utc(2026, 11, 17, 4, 30);
  const seed = (sched: { timezone: string; days: ReturnType<typeof S.defaultDays> } | null) => {
    const db = E.emptyDb();
    db.lists.push({ id: "l", name: "L", createdAt: 0 });
    db.liAccounts.push({ id: "a1", name: "Sam", url: "https://www.linkedin.com/in/sam", paused: false, createdAt: 0, connectedAt: 1 } as never);
    db.prospects.push({ id: "p0", listId: "l", firstName: "Ann", lastName: "B", email: "", emailStatus: "unknown", emailNote: "", company: "C", domain: "c.test", title: "", phone: "", linkedin: "https://www.linkedin.com/in/ann", icebreaker: "", tags: [], basis: "consent", source: "manual", addedAt: 0 } as never);
    if (sched) db.schedules.push({ id: "sc", name: "S", ...sched, createdAt: 0, updatedAt: 0 });
    const c = { id: "c", name: "Connect", status: "running" as const, listIds: ["l"], senderIds: [], liAccountIds: ["a1"], scheduleId: sched ? "sc" : undefined, steps: [{ id: "s1", type: "linkedin" as const, action: "connect" as const, note: "Hi" }], rules: { ...M.DEFAULT_RULES, windowStart: 0, windowEnd: 24, weekdaysOnly: false }, createdAt: 0 };
    db.campaigns.push(c as never);
    E.enroll(db, c as never, 0);
    return { db, c };
  };
  const run = async (sched: Parameters<typeof seed>[0], now: number) => { const { db, c } = seed(sched); await E.runCampaign(db, c as never, { now, send: async () => ({ ok: true as const }), link: () => "" }); return db.tasks.length; };

  it("creates to-dos inside the schedule and waits outside it (the rules' own window is wide open here, so the schedule decides)", async () => {
    expect(await run(null, TUE_10AM_IST)).toBe(1);
    expect(await run(WEEKDAYS, TUE_10AM_IST)).toBe(1); // Tuesday 10:00 in India
    expect(await run(WEEKDAYS, utc(2026, 11, 17, 2, 30))).toBe(0); // 8:00: not open yet
    expect(await run(WEEKDAYS, utc(2026, 11, 21, 4, 30))).toBe(0); // Saturday
    const noTuesday = { timezone: "Asia/Kolkata", days: S.defaultDays().map((d, i) => (i === 1 ? { ...d, enabled: false } : d)) };
    expect(await run(noTuesday, TUE_10AM_IST)).toBe(0);
    expect(await run({ timezone: "America/New_York", days: S.defaultDays() }, TUE_10AM_IST)).toBe(0); // 23:30 the evening before, in New York: closed
  });
  it("defers the person to the schedule's next opening", async () => {
    const { db, c } = seed(WEEKDAYS);
    await E.runCampaign(db, c as never, { now: utc(2026, 11, 20, 13, 0), send: async () => ({ ok: true as const }), link: () => "" }); // Friday 18:30 in India
    expect(db.enrollments[0].nextRunAt).toBe(utc(2026, 11, 23, 3, 30)); // Monday 9:00
  });
  it("counts a day on the schedule's own calendar for the daily limits", () => {
    const { db, c } = seed(WEEKDAYS);
    expect(E.campaignDay(db, c as never, utc(2026, 11, 17, 20, 0))).toBe("2026-11-18");
    const plain = { ...c, scheduleId: undefined, rules: { ...c.rules, timezoneOffsetMin: 0 } };
    expect(E.campaignDay({ schedules: [] }, plain as never, utc(2026, 11, 17, 20, 0))).toBe("2026-11-17"); // without a schedule, the rules' own offset applies
    expect(E.campaignDay({ schedules: [] }, { ...plain, rules: { ...c.rules, timezoneOffsetMin: 330 } } as never, utc(2026, 11, 17, 20, 0))).toBe("2026-11-18");
  });
});
