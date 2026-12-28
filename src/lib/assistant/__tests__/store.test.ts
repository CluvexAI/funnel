// Saved chats: per workspace and per person, capped, kept for 90 days, and an action moves only one way.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "assistant-"));
process.env.ASSISTANT_STORE_PATH = path.join(dir, "a.json");
for (const ws of ["RS_A", "RS_B"]) process.env[`ASSISTANT_STORE_PATH_${ws}`] = path.join(dir, `a-${ws}.json`);

import { runInWorkspace } from "@/lib/workspace-context";
import { ACTION_ID, ACTION_TTL_MS, addAction, addMessage, bumpUsed, clearUser, cleanCards, createThread, deleteThread, getAction, getThread, listThreads, MAX_MESSAGES_PER_THREAD, MAX_THREADS_PER_USER, moveAction, recentTurns, renameThread, RETENTION_DAYS, THREAD_ID, usedToday } from "../store";
import { T0 } from "./fakes";

describe("chats", () => {
  it("creates a chat titled by the first message and lists it with its message count", () => {
    const t = createThread("u1", "hinglish", "  Pune me dentist\n\nfind karo  ", T0);
    expect(t.id).toMatch(THREAD_ID);
    expect(t.title).toBe("Pune me dentist find karo");
    addMessage(t.id, "user", "hello", [], T0 + 1);
    addMessage(t.id, "assistant", "hi", [], T0 + 2);
    expect(listThreads("u1")[0]).toMatchObject({ id: t.id, title: "Pune me dentist find karo", language: "hinglish", messages: 2 });
    expect(recentTurns(t.id)).toEqual([{ role: "user", content: "hello" }, { role: "assistant", content: "hi" }]);
    expect(deleteThread(t.id, "u1")).toBe(true);
    expect(listThreads("u1")).toEqual([]);
  });

  it("keeps one person's chats from a colleague in the same workspace", () => {
    const t = createThread("alice", "en", "private", T0);
    addMessage(t.id, "user", "secret plan", [], T0);
    expect(listThreads("bob")).toEqual([]);
    expect(getThread(t.id, "bob")).toBeNull();
    expect(renameThread(t.id, "bob", "mine now")).toBe(false);
    expect(deleteThread(t.id, "bob")).toBe(false);
    expect(getThread(t.id, "alice")?.messages).toHaveLength(1);
    clearUser("alice");
  });

  it("keeps each workspace apart", () => {
    let id = "";
    runInWorkspace("RS_A", () => { id = createThread("u1", "en", "from A", T0).id; });
    runInWorkspace("RS_B", () => { expect(listThreads("u1")).toEqual([]); expect(getThread(id, "u1")).toBeNull(); });
    runInWorkspace("RS_A", () => { expect(getThread(id, "u1")?.thread.title).toBe("from A"); });
  });

  it("opens only well-formed ids and renames", () => {
    for (const bad of ["../x", "th_zz", "", "th_0123456789ab"]) expect(getThread(bad, "u1"), bad).toBeNull();
    const t = createThread("u2", "en", "old", T0);
    expect(renameThread(t.id, "u2", "  New name ")).toBe(true);
    expect(renameThread(t.id, "u2", "   ")).toBe(false);
    expect(getThread(t.id, "u2")?.thread.title).toBe("New name");
    clearUser("u2");
  });

  it("keeps only each person's newest chats and a limited number of messages", () => {
    for (let i = 0; i < MAX_THREADS_PER_USER + 3; i++) createThread("u3", "en", `chat ${i}`, T0 + i);
    const titles = listThreads("u3").map((x) => x.title);
    expect(titles).toHaveLength(MAX_THREADS_PER_USER);
    expect(titles[0]).toBe(`chat ${MAX_THREADS_PER_USER + 2}`);
    expect(titles).not.toContain("chat 0");
    clearUser("u3");
    const t = createThread("u4", "en", "long", T0);
    for (let i = 0; i < MAX_MESSAGES_PER_THREAD + 5; i++) addMessage(t.id, "user", `m${i}`, [], T0 + i);
    const turns = recentTurns(t.id, 500);
    expect(turns).toHaveLength(MAX_MESSAGES_PER_THREAD);
    expect(turns[0].content).toBe("m5");
    clearUser("u4");
  });

  it("removes chats older than the retention period when anything is saved", () => {
    const old = createThread("u5", "en", "ancient", T0 - (RETENTION_DAYS + 1) * 86_400_000);
    createThread("u5", "en", "fresh", T0);
    expect(listThreads("u5").map((x) => x.title)).toEqual(["fresh"]);
    expect(getThread(old.id, "u5")).toBeNull();
    clearUser("u5");
  });

  it("clears every chat of one person on request, and their pending actions, and nobody else's", () => {
    const mine = createThread("u6", "en", "mine", T0);
    const theirs = createThread("u7", "en", "theirs", T0);
    const a = addAction({ threadId: mine.id, user: "u6", tool: "find_leads", args: {}, summary: "s", credits: 1 }, T0)!;
    expect(clearUser("u6")).toBe(1);
    expect(getAction(a.id, "u6")).toBeNull();
    expect(listThreads("u7")).toHaveLength(1);
    clearUser("u7");
    expect(theirs.id).toBeTruthy();
  });

  it("stores only known card types, as plain data of a sensible size", () => {
    expect(cleanCards([{ type: "link", label: "x", href: "/a" }, { type: "script", x: 1 }, null, "str", { type: "leads", big: "x".repeat(30_000) }])).toEqual([{ type: "link", label: "x", href: "/a" }]);
    expect(cleanCards("nope")).toEqual([]);
    expect(cleanCards(Array.from({ length: 20 }, () => ({ type: "link" })))).toHaveLength(6);
  });

  it("shows a confirm card's current status when the chat is opened again", () => {
    const real = Date.now(); // getThread judges expiry by the real clock
    const t = createThread("u8", "en", "x", real);
    const a = addAction({ threadId: t.id, user: "u8", tool: "find_leads", args: {}, summary: "Find", credits: 1 }, real)!;
    addMessage(t.id, "assistant", "Confirm?", [{ type: "confirm", actionId: a.id, summary: "Find" }], T0);
    expect(getThread(t.id, "u8")!.messages[0].cards[0]).toMatchObject({ status: "pending" });
    moveAction(a.id, "pending", "running");
    moveAction(a.id, "running", "done", { result: "Found 5", ranAt: real });
    expect(getThread(t.id, "u8")!.messages[0].cards[0]).toMatchObject({ status: "done", result: "Found 5" });
    clearUser("u8");
  });
});

describe("actions waiting for a tap", () => {
  it("is created pending with a 10 minute life, for the owner of the chat only", () => {
    const t = createThread("u9", "en", "x", T0);
    expect(addAction({ threadId: t.id, user: "intruder", tool: "find_leads", args: {}, summary: "s", credits: 1 }, T0)).toBeNull();
    const a = addAction({ threadId: t.id, user: "u9", tool: "find_leads", args: { query: "q" }, summary: "Find q", credits: 1 }, T0)!;
    expect(a.id).toMatch(ACTION_ID);
    expect(a).toMatchObject({ status: "pending", expiresAt: T0 + ACTION_TTL_MS, args: { query: "q" } });
    expect(getAction(a.id, "intruder")).toBeNull();
    expect(getAction("../x", "u9")).toBeNull();
    clearUser("u9");
  });

  it("changes status only from the expected one, so two taps cannot both win", () => {
    const t = createThread("u10", "en", "x", T0);
    const a = addAction({ threadId: t.id, user: "u10", tool: "run_audit", args: {}, summary: "s", credits: 5 }, T0)!;
    expect(moveAction(a.id, "pending", "running")).not.toBeNull();
    expect(moveAction(a.id, "pending", "running")).toBeNull();
    expect(moveAction(a.id, "pending", "cancelled")).toBeNull();
    expect(moveAction(a.id, "running", "done", { result: "ok", ranAt: T0 })?.status).toBe("done");
    expect(moveAction(a.id, "running", "failed")).toBeNull();
    clearUser("u10");
  });
});

describe("the daily count", () => {
  it("counts per person per India day", () => {
    const night = Date.UTC(2026, 11, 28, 18, 20); // 23:50 India
    const after = Date.UTC(2026, 11, 28, 18, 40); // 00:10 India, next day
    expect(usedToday("c1", night)).toBe(0);
    bumpUsed("c1", night); bumpUsed("c1", night);
    expect(usedToday("c1", night)).toBe(2);
    expect(usedToday("c1", after)).toBe(0);
    expect(usedToday("c2", night)).toBe(0);
  });
});
