// The InsForge tables backend (support_threads / support_messages), run against an in-memory stand-in for the SDK (no network).

import { beforeEach, describe, expect, it, vi } from "vitest";
import { FAKE } from "./fake-insforge";

vi.mock("@insforge/sdk", () => import("./fake-insforge"));

const { dbBackend, importThreads, tablesReady } = await import("../store-db");
const { MAX_MESSAGES, MAX_TEXT } = await import("../common");

const tanu = { resellerId: "rs-1", name: "Tanu", email: "t@x.com" };
beforeEach(() => {
  FAKE.tables.clear();
  FAKE.missing.clear();
});

describe("readiness", () => {
  it("tells whether the migration has been run", async () => {
    FAKE.missing.add("support_threads");
    expect(await tablesReady()).toBe(false);
    FAKE.missing.clear();
    expect(await tablesReady()).toBe(true);
  });
});

describe("conversations in the tables", () => {
  it("stores a message as its own row and counts it as unread for the team", async () => {
    const r = await dbBackend.postFromReseller(tanu, "  My ad won't publish  ", 1000);
    expect(r.ok && r.message.text).toBe("My ad won't publish");
    expect(FAKE.tables.get("support_messages")).toHaveLength(1);
    const t = (await dbBackend.getThread("rs-1"))!;
    expect(t).toMatchObject({ status: "open", adminUnread: 1, resellerUnread: 0 });
    expect(t.messages).toHaveLength(1);
  });

  it("rejects empty messages and clips very long ones", async () => {
    expect(await dbBackend.postFromReseller(tanu, "   ", 1)).toMatchObject({ ok: false, code: "empty" });
    const r = await dbBackend.postFromReseller(tanu, "x".repeat(5000), 2);
    expect(r.ok && r.message.text.length).toBe(MAX_TEXT);
  });

  it("lets the team reply: clears their unread, marks the reseller's, and refuses unknown conversations", async () => {
    await dbBackend.postFromReseller(tanu, "Help", 1);
    expect((await dbBackend.postFromAdmin("rs-1", "Tech team", "On it", 2)).ok).toBe(true);
    expect(await dbBackend.getThread("rs-1")).toMatchObject({ adminUnread: 0, resellerUnread: 1 });
    await dbBackend.markRead("rs-1", "reseller");
    expect((await dbBackend.getThread("rs-1"))?.resellerUnread).toBe(0);
    expect(await dbBackend.postFromAdmin("nobody", "Tech team", "hi", 3)).toMatchObject({ ok: false, code: "missing" });
  });

  it("keeps messages in order, one row each, so nothing overwrites anything", async () => {
    await dbBackend.postFromReseller(tanu, "one", 1);
    await dbBackend.postFromAdmin("rs-1", "Team", "two", 2);
    await dbBackend.postFromReseller(tanu, "three", 3);
    const t = (await dbBackend.getThread("rs-1"))!;
    expect(t.messages.map((m) => m.text)).toEqual(["one", "two", "three"]);
    expect(new Set(FAKE.tables.get("support_messages")!.map((m) => m.id)).size).toBe(3);
  });

  it("reopens a resolved conversation when the reseller writes again", async () => {
    await dbBackend.postFromReseller(tanu, "Help", 1);
    expect(await dbBackend.setStatus("rs-1", "resolved")).toBe(true);
    expect(await dbBackend.setStatus("nobody", "resolved")).toBe(false);
    await dbBackend.postFromReseller(tanu, "Still broken", 2);
    expect((await dbBackend.getThread("rs-1"))?.status).toBe("open");
  });

  it("lists waiting conversations first, with a preview of the last message", async () => {
    await dbBackend.postFromReseller(tanu, "a", 1);
    await dbBackend.postFromReseller({ resellerId: "rs-2", name: "Meera", email: "m@x.com" }, "b", 2);
    await dbBackend.postFromAdmin("rs-2", "Team", "ok", 3);
    const list = await dbBackend.listThreads();
    expect(list.map((t) => t.resellerId)).toEqual(["rs-1", "rs-2"]);
    expect(list[0]).toMatchObject({ adminUnread: 1, count: 1, last: { from: "reseller", text: "a" } });
    expect(await dbBackend.unreadForAdmin()).toBe(1);
  });

  it("returns only the newest messages of a long conversation, oldest first", async () => {
    for (let i = 0; i < MAX_MESSAGES + 5; i++) await dbBackend.postFromReseller(tanu, `m${i}`, 10_000 + i);
    const t = (await dbBackend.getThread("rs-1"))!;
    expect(t.messages).toHaveLength(MAX_MESSAGES);
    expect(t.messages[0].text).toBe("m5");
    expect(t.messages[t.messages.length - 1].text).toBe(`m${MAX_MESSAGES + 4}`);
  });
});

describe("moving the fallback document into the tables", () => {
  const legacy = [{
    resellerId: "rs-9", name: "Old", email: "o@x.com", status: "open" as const, adminUnread: 0, resellerUnread: 1, createdAt: 100, updatedAt: 200,
    messages: [{ id: "m_a", from: "reseller" as const, author: "Old", text: "hi", at: 100 }, { id: "m_b", from: "admin" as const, author: "Team", text: "hello", at: 200 }],
  }];

  it("imports once and never duplicates, however often it runs", async () => {
    await importThreads(legacy);
    await importThreads(legacy);
    const t = (await dbBackend.getThread("rs-9"))!;
    expect(t.messages).toHaveLength(2);
    expect(t).toMatchObject({ name: "Old", resellerUnread: 1 });
  });

  it("merges into a conversation the tables already have", async () => {
    await dbBackend.postFromReseller(tanu, "In the tables", 1000);
    await importThreads([{ ...legacy[0], resellerId: "rs-1", messages: [{ id: "m_z", from: "reseller", author: "Tanu", text: "From the document", at: 9000 }] }]);
    const t = (await dbBackend.getThread("rs-1"))!;
    expect(t.messages.map((m) => m.text)).toEqual(["In the tables", "From the document"]);
    expect(t.adminUnread).toBe(2);
    expect((await dbBackend.listThreads())[0].last?.text).toBe("From the document");
  });
});
