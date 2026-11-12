import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "notif-"));
process.env.NOTIFICATIONS_STORE_PATH = path.join(dir, "n.json");
const s = await import("../store");

beforeEach(() => writeFileSync(process.env.NOTIFICATIONS_STORE_PATH!, JSON.stringify({ version: 1, items: [] })));

describe("admin notifications", () => {
  it("needs a title and a message", () => {
    expect(s.sendNotification({ title: " ", body: "x" }, "a")).toMatchObject({ ok: false });
    expect(s.sendNotification({ title: "x", body: "" }, "a")).toMatchObject({ ok: false });
  });

  it("reaches everyone, or only the chosen resellers", () => {
    s.sendNotification({ title: "To all", body: "hi", audience: "all" }, "a", 1);
    s.sendNotification({ title: "Only rs-1", body: "hi", audience: ["rs-1"], level: "urgent" }, "a", 2);
    expect(s.listForReseller("rs-1").map((n) => n.title)).toEqual(["Only rs-1", "To all"]);
    expect(s.listForReseller("rs-2").map((n) => n.title)).toEqual(["To all"]);
    expect(s.sendNotification({ title: "x", body: "y", audience: [] }, "a")).toMatchObject({ ok: false });
  });

  it("keeps read state per reseller", () => {
    s.sendNotification({ title: "To all", body: "hi" }, "a", 1);
    const id = s.listForReseller("rs-1")[0].id;
    expect(s.unreadCount("rs-1")).toBe(1);
    expect(s.markRead("rs-1", [id])).toBe(1);
    expect(s.markRead("rs-1", "all")).toBe(0);
    expect(s.unreadCount("rs-1")).toBe(0);
    expect(s.unreadCount("rs-2")).toBe(1);
    expect(s.listSent()[0].readCount).toBe(1);
  });

  it("cannot mark a notification read that was not sent to the reseller", () => {
    s.sendNotification({ title: "Only rs-1", body: "hi", audience: ["rs-1"] }, "a");
    const id = s.listSent()[0].id;
    expect(s.markRead("rs-2", [id])).toBe(0);
  });

  it("accepts only in-app paths and https links", () => {
    expect(s.cleanLink("/reselling")).toBe("/reselling");
    expect(s.cleanLink("https://cluvex.in/x")).toBe("https://cluvex.in/x");
    for (const bad of ["javascript:alert(1)", "//evil.com", "http://x.com", "data:text/html,x"]) expect(s.cleanLink(bad), bad).toBe("");
  });

  it("deletes and caps the list", () => {
    for (let i = 0; i < s.MAX_ITEMS + 3; i++) s.sendNotification({ title: `t${i}`, body: "b" }, "a", i);
    expect(s.listSent()).toHaveLength(s.MAX_ITEMS);
    const id = s.listSent()[0].id;
    expect(s.removeNotification(id)).toBe(true);
    expect(s.removeNotification(id)).toBe(false);
  });
});
