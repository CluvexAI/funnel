import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "support-"));
process.env.SUPPORT_STORE_PATH = path.join(dir, "support.json");
const store = await import("../store");

const tanu = { resellerId: "rs-1", name: "Tanu Mondal", email: "tanu@example.com" };
beforeEach(() => writeFileSync(process.env.SUPPORT_STORE_PATH!, JSON.stringify({ version: 1, threads: [] })));

describe("support chat", () => {
  it("creates the thread on the first message and counts it as unread for the team", () => {
    const r = store.postFromReseller(tanu, "  My ad won't publish  ", 1000);
    expect(r.ok && r.message.text).toBe("My ad won't publish");
    const t = store.getThread("rs-1")!;
    expect(t).toMatchObject({ status: "open", adminUnread: 1, resellerUnread: 0 });
    expect(t.messages).toHaveLength(1);
  });

  it("rejects empty messages and clips very long ones", () => {
    expect(store.postFromReseller(tanu, "   ", 1)).toMatchObject({ ok: false, code: "empty" });
    const r = store.postFromReseller(tanu, "x".repeat(5000), 2);
    expect(r.ok && r.message.text.length).toBe(store.MAX_TEXT);
  });

  it("lets the team reply, which clears their unread and marks the reseller's", () => {
    store.postFromReseller(tanu, "Help", 1);
    const r = store.postFromAdmin("rs-1", "Tech team", "On it", 2);
    expect(r.ok).toBe(true);
    expect(store.getThread("rs-1")).toMatchObject({ adminUnread: 0, resellerUnread: 1 });
    store.markRead("rs-1", "reseller");
    expect(store.getThread("rs-1")?.resellerUnread).toBe(0);
    expect(store.postFromAdmin("nobody", "Tech team", "hi", 3)).toMatchObject({ ok: false, code: "missing" });
  });

  it("reopens a resolved conversation when the reseller writes again", () => {
    store.postFromReseller(tanu, "Help", 1);
    expect(store.setStatus("rs-1", "resolved")).toBe(true);
    store.postFromReseller(tanu, "Still broken", 2);
    expect(store.getThread("rs-1")?.status).toBe("open");
  });

  it("keeps only the newest messages", () => {
    for (let i = 0; i < store.MAX_MESSAGES + 5; i++) store.postFromReseller(tanu, `m${i}`, i);
    const t = store.getThread("rs-1")!;
    expect(t.messages).toHaveLength(store.MAX_MESSAGES);
    expect(t.messages[t.messages.length - 1].text).toBe(`m${store.MAX_MESSAGES + 4}`);
  });

  it("lists waiting conversations first", () => {
    store.postFromReseller(tanu, "a", 1);
    store.postFromReseller({ resellerId: "rs-2", name: "Meera", email: "m@x.com" }, "b", 2);
    store.postFromAdmin("rs-2", "Team", "ok", 3);
    expect(store.listThreads().map((t) => t.resellerId)).toEqual(["rs-1", "rs-2"]);
    expect(store.unreadForAdmin()).toBe(1);
  });
});
