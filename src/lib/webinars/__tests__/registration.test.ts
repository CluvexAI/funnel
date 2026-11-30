import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { normalizePhone, sanitizePatch } from "../shared";
import { addRegistration, createWebinar, listAttendees, recordEvent } from "../store";

describe("normalizePhone", () => {
  it("accepts common formats and keeps a leading +", () => {
    expect(normalizePhone("+91 98765-43210")).toBe("+919876543210");
    expect(normalizePhone("(022) 2345 6789")).toBe("02223456789");
    expect(normalizePhone("  9876543210 ")).toBe("9876543210");
  });
  it("rejects junk, too short and too long", () => {
    expect(normalizePhone("")).toBeNull();
    expect(normalizePhone("12345")).toBeNull();
    expect(normalizePhone("1234567890123456")).toBeNull();
    expect(normalizePhone("call me maybe")).toBeNull();
    expect(normalizePhone("=1+1 1234567")).toBeNull();
    expect(normalizePhone(undefined)).toBeNull();
  });
});

describe("collectPhone", () => {
  it("is accepted by sanitizePatch only as a boolean", () => {
    expect(sanitizePatch({ collectPhone: true }).collectPhone).toBe(true);
    expect(sanitizePatch({ collectPhone: "yes" }).collectPhone).toBeUndefined();
  });
});

describe("registrations with phone (store)", () => {
  let prev: string | undefined;
  beforeEach(() => {
    prev = process.env.WEBINARS_STORE_PATH;
    process.env.WEBINARS_STORE_PATH = path.join(mkdtempSync(path.join(tmpdir(), "webinar-")), "w.json");
  });
  afterEach(() => {
    if (prev === undefined) delete process.env.WEBINARS_STORE_PATH;
    else process.env.WEBINARS_STORE_PATH = prev;
  });

  it("stores the phone and shows joined/completed status per attendee", () => {
    const w = createWebinar();
    expect(w.collectPhone).toBe(false);
    const r = addRegistration(w.id, "Asha", "asha@x.com", "+919876543210", "s1");
    expect(r.phone).toBe("+919876543210");
    addRegistration(w.id, "Ben", "ben@x.com", undefined, "s2");
    recordEvent({ webinarId: w.id, type: "join", sessionId: "s1" });
    recordEvent({ webinarId: w.id, type: "complete", sessionId: "s1" });
    const list = listAttendees(w.id);
    const asha = list.find((a) => a.email === "asha@x.com")!;
    const ben = list.find((a) => a.email === "ben@x.com")!;
    expect(asha).toMatchObject({ phone: "+919876543210", joined: true, completed: true });
    expect(ben).toMatchObject({ joined: false, completed: false });
    expect(ben.phone).toBeUndefined();
  });

  it("re-registering the same email keeps one record and updates the phone", () => {
    const w = createWebinar();
    addRegistration(w.id, "Asha", "asha@x.com");
    addRegistration(w.id, "Asha", "ASHA@x.com", "9876543210");
    const list = listAttendees(w.id);
    expect(list).toHaveLength(1);
    expect(list[0].phone).toBe("9876543210");
  });
});
