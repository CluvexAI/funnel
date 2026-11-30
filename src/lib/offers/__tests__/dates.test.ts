// Generating an offer's dates in Indian time: "4 days from today" is valid from 00:00 today and closes at midnight at the end of the 4th day.
import { describe, expect, it } from "vitest";
import { generateWindow, istDayStart, windowDays, windowProblem } from "../dates";
import { placeholderValues } from "../content";

const IST = 5.5 * 3_600_000, DAY = 86_400_000;
const at = (y: number, m: number, d: number, h = 0, min = 0) => Date.UTC(y, m - 1, d, h, min) - IST; // an Indian clock time
const pricing = { basePriceInr: 59000, gstPercent: 18, creditsGrant: 0, accessDays: 365 };

describe("generating the dates", () => {
  it("from today: valid from 00:00 today, closing at midnight at the end of the last day", () => {
    const now = at(2026, 11, 18, 15, 40);
    const w = generateWindow(4, "today", now);
    expect(w.startsAt).toBe(at(2026, 11, 18));
    expect(w.endsAt).toBe(at(2026, 11, 22)); // the end of 21 Nov
    const v = placeholderValues({ pricing, ...w });
    expect(v).toMatchObject({ startsOn: "18th Nov", endsOn: "21st Nov", days: "4", rangeShort: "18-21 NOV", dateRange: "18th, 19th, 20th & 21st November" });
  });
  it("from tomorrow and from right now", () => {
    const now = at(2026, 11, 18, 15, 40);
    expect(generateWindow(3, "tomorrow", now)).toEqual({ startsAt: at(2026, 11, 19), endsAt: at(2026, 11, 22) });
    const n = generateWindow(2, "now", now);
    expect(n.startsAt).toBe(now);
    expect(n.endsAt).toBe(at(2026, 11, 20)); // the end of the 2nd day counted from today
  });
  it("uses the Indian day, not the server's: 00:30 IST on the 19th is still the 18th in UTC", () => {
    const now = at(2026, 11, 19, 0, 30);
    expect(generateWindow(1, "today", now).startsAt).toBe(at(2026, 11, 19));
    expect(istDayStart(now)).toBe(at(2026, 11, 19));
  });
  it("keeps the number of days within 1 and 365, and reads a bad number as 1", () => {
    const now = at(2026, 1, 1);
    expect(generateWindow(0, "today", now).endsAt - now).toBe(DAY);
    expect(generateWindow(9999, "today", now).endsAt - now).toBe(365 * DAY);
    expect(generateWindow(Number.NaN, "today", now).endsAt - now).toBe(DAY);
  });
  it("counts the days of a window by Indian calendar days", () => {
    expect(windowDays(at(2026, 11, 18), at(2026, 11, 22))).toBe(4);
    expect(windowDays(at(2026, 11, 18, 12), at(2026, 11, 18, 18))).toBe(1);
    expect(windowDays(at(2026, 11, 18, 23, 0), at(2026, 11, 19, 1, 0))).toBe(2);
  });
});

describe("checking a window", () => {
  it("refuses an end before the start, equal dates, missing dates, and more than a year", () => {
    expect(windowProblem(at(2026, 11, 18), at(2026, 11, 22))).toBe("");
    expect(windowProblem(at(2026, 11, 18), at(2026, 11, 18))).toMatch(/after/);
    expect(windowProblem(at(2026, 11, 22), at(2026, 11, 18))).toMatch(/after/);
    expect(windowProblem(Number.NaN, 5)).toMatch(/both dates/);
    expect(windowProblem(0, 400 * DAY)).toMatch(/one year/);
  });
});

describe("the calendar", () => {
  it("lays out a month Monday first, six weeks, with the days of the month marked", async () => {
    const { monthGrid, ymdOf, startOfDay, endOfDay, pickDay, withStartTime, startTimeOf } = await import("../dates");
    const g = monthGrid(2026, 11); // 1 Nov 2026 is a Sunday
    expect(g).toHaveLength(6);
    expect(g[0][6].day).toEqual({ y: 2026, m: 11, d: 1 }); // Sunday is the last column
    expect(g[0][0].day).toEqual({ y: 2026, m: 10, d: 26 });
    expect(g[0][0].inMonth).toBe(false);
    expect(g.flat().filter((c) => c.inMonth)).toHaveLength(30);
    expect(startOfDay({ y: 2026, m: 11, d: 18 })).toBe(at(2026, 11, 18));
    expect(endOfDay({ y: 2026, m: 11, d: 21 })).toBe(at(2026, 11, 22));
    expect(ymdOf(at(2026, 11, 22) - 1)).toEqual({ y: 2026, m: 11, d: 21 });

    // two clicks make a range; the end is the end of that day; an earlier second click starts again
    let r = pickDay({ startsAt: at(2026, 11, 1), endsAt: at(2026, 11, 2), awaitEnd: false }, { y: 2026, m: 11, d: 18 });
    expect(r).toEqual({ startsAt: at(2026, 11, 18), endsAt: at(2026, 11, 19), awaitEnd: true });
    r = pickDay(r, { y: 2026, m: 11, d: 21 });
    expect(r).toEqual({ startsAt: at(2026, 11, 18), endsAt: at(2026, 11, 22), awaitEnd: false });
    r = pickDay({ ...r, awaitEnd: true }, { y: 2026, m: 11, d: 10 });
    expect(r).toEqual({ startsAt: at(2026, 11, 10), endsAt: at(2026, 11, 11), awaitEnd: true });
    // the opening time of day is kept when the start day changes
    const nine = pickDay({ startsAt: at(2026, 11, 1, 9, 30), endsAt: at(2026, 11, 5), awaitEnd: false }, { y: 2026, m: 11, d: 12 });
    expect(nine.startsAt).toBe(at(2026, 11, 12, 9, 30));
    expect(startTimeOf(nine.startsAt)).toBe("09:30");
    expect(withStartTime(at(2026, 11, 12), "18:05")).toBe(at(2026, 11, 12, 18, 5));
    expect(withStartTime(at(2026, 11, 12), "25:00")).toBe(at(2026, 11, 12)); // not a time: unchanged
  });
});
