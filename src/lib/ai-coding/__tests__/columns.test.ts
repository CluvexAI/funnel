// The AI Coding Agent column widths: limits, room for the conversation, and what is read back from storage.
import { describe, expect, it } from "vitest";
import { CHAT_MIN, DEFAULT_COLUMNS, LIMITS, STEP, WIDE_ROW, fitColumns, parseColumns, resize } from "../columns";

describe("column widths", () => {
  it("only goes side by side when the three smallest columns and the two dividers fit", () => {
    expect(WIDE_ROW).toBeGreaterThanOrEqual(LIMITS.projects.min + CHAT_MIN + LIMITS.files.min + 2 * 16);
    const r = fitColumns(DEFAULT_COLUMNS, WIDE_ROW - 32); // the narrowest row that still shows three columns
    expect(r.projects + r.files + CHAT_MIN).toBeLessThanOrEqual(WIDE_ROW - 32);
  });
  it("starts from the defaults and a + or - button moves one step", () => {
    const wider = resize(DEFAULT_COLUMNS, "files", STEP, 2000);
    expect(wider.files).toBe(DEFAULT_COLUMNS.files + STEP);
    expect(resize(DEFAULT_COLUMNS, "projects", -STEP, 2000).projects).toBe(DEFAULT_COLUMNS.projects - STEP);
    expect(wider.projects).toBe(DEFAULT_COLUMNS.projects); // the other column is left alone when there is room
  });
  it("never goes past the smallest or the largest width", () => {
    expect(resize({ projects: LIMITS.projects.min, files: 500 }, "projects", -500, 3000).projects).toBe(LIMITS.projects.min);
    expect(resize({ projects: 200, files: LIMITS.files.max }, "files", 500, 5000).files).toBe(LIMITS.files.max);
  });
  it("keeps the conversation at least as wide as its minimum, and the other column gives way first", () => {
    const total = 1100;
    const r = resize({ projects: 300, files: 500 }, "files", 300, total);
    expect(r.projects + r.files + CHAT_MIN).toBeLessThanOrEqual(total);
    expect(r.projects).toBe(LIMITS.projects.min); // projects shrank before the column being widened was held back
    expect(r.files).toBeGreaterThan(500);
  });
  it("holds the column being changed back when the other one is already as small as it goes", () => {
    const r = fitColumns({ projects: LIMITS.projects.min, files: 900 }, 800, "files");
    expect(r.projects).toBe(LIMITS.projects.min);
    expect(r.projects + r.files + CHAT_MIN).toBeLessThanOrEqual(800);
    expect(r.files).toBeGreaterThanOrEqual(LIMITS.files.min);
  });
  it("only applies the limits, not the room check, when the row's width is not known yet", () => {
    expect(fitColumns({ projects: 9999, files: 1 }, 0)).toEqual({ projects: LIMITS.projects.max, files: LIMITS.files.min });
  });
  it("reads saved widths back, and ignores anything broken", () => {
    expect(parseColumns(JSON.stringify({ projects: 300, files: 640 }))).toEqual({ projects: 300, files: 640 });
    expect(parseColumns(JSON.stringify({ projects: 5, files: 99999 }))).toEqual({ projects: LIMITS.projects.min, files: LIMITS.files.max });
    for (const bad of [null, "", "nope", "{}", '{"projects":"a","files":2}', "[1,2]", "null"]) expect(parseColumns(bad), String(bad)).toEqual(DEFAULT_COLUMNS);
  });
});
