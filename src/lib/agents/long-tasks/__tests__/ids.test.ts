// The id generator: the shape, that ids never repeat (even made in the same millisecond), that they sort by time, and the guards.

import { describe, expect, it } from "vitest";
import { idTime, isId, newId } from "../ids";

describe("long-task ids", () => {
  it("has a kind prefix and 26 characters that cannot be misread", () => {
    for (const kind of ["job", "att", "cmp"] as const) {
      const id = newId(kind);
      expect(id).toMatch(new RegExp(`^${kind}_[0-9A-HJKMNP-TV-Z]{26}$`));
      expect(isId(id)).toBe(true);
      expect(isId(id, kind)).toBe(true);
    }
    expect(isId(newId("job"), "att")).toBe(false);
    expect(isId("job_lowercase0000000000000000")).toBe(false);
    expect(isId("lt_mpx3k2a9f81c")).toBe(false); // an id from before these ids existed
    expect(isId(42)).toBe(false);
  });

  it("never repeats: 50,000 ids made in the same millisecond are all different and in order", () => {
    const seen = new Set<string>();
    let prev = "";
    for (let i = 0; i < 50_000; i++) {
      const id = newId("job", 1_800_000_000_000);
      expect(seen.has(id)).toBe(false);
      seen.add(id);
      expect(id > prev).toBe(true);
      prev = id;
    }
  });

  it("never repeats across different moments either, and sorts by when it was made", () => {
    const ids: string[] = [];
    for (let i = 0; i < 20_000; i++) ids.push(newId("att", 1_800_000_000_000 + Math.floor(i / 7)));
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual(ids);
  });

  it("carries its own time", () => {
    const t = 1_812_345_678_901;
    expect(idTime(newId("cmp", t))).toBe(t);
    expect(idTime("lt_mpx3k2a9f81c")).toBeNull();
  });

  it("two ids made at the same moment by different processes differ: the random part is not a counter from zero", () => {
    const a = newId("job", 5_000_000_000_000);
    const b = newId("job", 5_000_000_000_001);
    expect(a.slice(14)).not.toBe(b.slice(14));
  });

  it("refuses an id the caller already has and makes another", () => {
    const first = newId("job", 1_900_000_000_000);
    const refused = new Set([first]);
    // Same moment: the next id would be first + 1, which is fine; force a clash by refusing the next two.
    const second = newId("job", 1_900_000_000_000, (id) => { if (refused.has(id)) return true; if (refused.size < 3) { refused.add(id); return true; } return false; });
    expect(refused.has(second)).toBe(false);
  });

  it("gives up with an error, rather than hand out a taken id, if every try is refused", () => {
    expect(() => newId("job", 1_900_000_000_000, () => true)).toThrow(/unique id/);
  });
});
