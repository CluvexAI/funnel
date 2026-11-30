import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "recent-test-"));
process.env.RECENT_SIGNUPS_PATH = path.join(dir, "recent.json");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const recent = await import("../recent");

describe("masking", () => {
  it("shows first name and last initial only", () => {
    expect(recent.maskName("asha kumar")).toBe("Asha K.");
    expect(recent.maskName("  RAHUL   gupta sharma ")).toBe("Rahul G.");
    expect(recent.maskName("Priya")).toBe("Priya");
  });
  it("never shows an email, a phone number or an empty name", () => {
    for (const raw of ["asha@example.com", "9876543210", "Asha 9876543210", "", "   "]) expect(recent.maskName(raw), raw).toBe("Someone");
  });
});

describe("page keys", () => {
  it("maps a source page or URL to the landing page slug", () => {
    expect(recent.pageKeyFor("f/free-guide", undefined)).toBe("free-guide");
    expect(recent.pageKeyFor("/f/free-guide", undefined)).toBe("free-guide");
    expect(recent.pageKeyFor(undefined, "https://cluvex.in/f/free-guide?utm=x")).toBe("free-guide");
    expect(recent.pageKeyFor(undefined, "not a url")).toBe("");
    expect(recent.pageKeyFor("", "")).toBe("");
  });
});

describe("recent signups", () => {
  it("records real signups, masked, newest first, capped, and expires old ones", () => {
    const now = Date.UTC(2030, 0, 15);
    recent.recordRecent("guide", "Asha Kumar", now - 3000);
    recent.recordRecent("guide", "bad@example.com", now - 2000);
    recent.recordRecent("guide", "Rahul Gupta", now - 1000);
    recent.recordRecent("other", "Someone Else", now);
    expect(recent.listRecent("guide", now).map((s) => s.name)).toEqual(["Rahul G.", "Someone", "Asha K."]);
    for (let i = 0; i < 40; i++) recent.recordRecent("busy", `Person${i} X`, now);
    expect(recent.listRecent("busy", now).length).toBe(10);
    recent.recordRecent("stale", "Old Timer", now - 30 * 86_400_000);
    expect(recent.listRecent("stale", now)).toEqual([]);
  });

  it("ignores prototype keys and unknown pages", () => {
    for (const key of ["__proto__", "constructor", "nope"]) expect(recent.listRecent(key)).toEqual([]);
  });
});
