// Inbox: who an email may go to, the daily limit, what is recorded, and read marks. The mail sender is a stub; no network.
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let dir = "";
const T = Date.UTC(2026, 11, 1, 10, 0, 0);
const who = { name: "Asha Rao", email: "asha@gym.in", fromName: "Iron Gym" };
const lead = (over: Record<string, unknown> = {}) => ({ id: "ld1", name: "Ravi", email: "Ravi@Example.com", doNotContact: false, ...over });

async function load(leads: unknown[] = [lead()], suppression: unknown[] = []) {
  vi.resetModules();
  const crm = await import("@/lib/crm/store");
  const svc = await import("../service");
  const store = await import("../store");
  if (leads) expect(crm.writeCrm({ pipelines: [], lanes: [], leads, suppression }, 0, [], T).ok).toBe(true);
  return { svc, store };
}
type Mail = { to: string; subject: string; text: string; replyTo?: string; fromName?: string };
const okSend = () => vi.fn(async (_mail: Mail) => ({ ok: true as const, id: "m1" }));

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "inbox-"));
  process.env.CRM_STORE_PATH = path.join(dir, "crm.json");
  process.env.INBOX_STORE_PATH = path.join(dir, "inbox.json");
});
afterEach(() => {
  delete process.env.CRM_STORE_PATH;
  delete process.env.INBOX_STORE_PATH;
  rmSync(dir, { recursive: true, force: true });
});

describe("sending an email from the Inbox", () => {
  it("mails the address on the lead, with replies to the sender and the business as the sender name, and records it", async () => {
    const { svc } = await load();
    const send = okSend();
    const out = await svc.sendReply({ leadId: "ld1", subject: "Hello\nRavi", body: "  Thanks for signing up  " }, who, T, send);
    expect(out.ok).toBe(true);
    expect(send).toHaveBeenCalledWith({ to: "ravi@example.com", subject: "Hello Ravi", text: "Thanks for signing up", replyTo: "asha@gym.in", fromName: "Iron Gym" });
    const view = svc.inboxView();
    expect(view.messages).toHaveLength(1);
    expect(view.messages[0]).toMatchObject({ leadId: "ld1", to: "ravi@example.com", status: "sent", by: "Asha Rao" });
    expect(view.reads.ld1).toBe(T); // writing in a conversation reads it
  });

  it("never takes the recipient from the request", async () => {
    const { svc } = await load();
    const send = okSend();
    await svc.sendReply({ leadId: "ld1", to: "victim@evil.test", email: "victim@evil.test", subject: "x", body: "y" }, who, T, send);
    expect(send.mock.calls[0][0]).toMatchObject({ to: "ravi@example.com" });
  });

  it("refuses an unknown lead, a lead with no email, an opted-out lead and an opted-out address", async () => {
    const a = await load([lead({ id: "noemail", email: "" }), lead({ id: "dnc", doNotContact: true }), lead({ id: "supp", email: "stop@x.in" })], [{ channel: "email", value: "STOP@x.in" }]);
    const send = okSend();
    const code = async (id: string) => { const r = await a.svc.sendReply({ leadId: id, subject: "s", body: "b" }, who, T, send); return r.ok ? "ok" : r.code; };
    expect(await code("missing")).toBe("lead");
    expect(await code("noemail")).toBe("no_email");
    expect(await code("dnc")).toBe("do_not_contact");
    expect(await code("supp")).toBe("do_not_contact");
    expect(send).not.toHaveBeenCalled();
  });

  it("asks for a subject and a message, and refuses when the leads haven't reached the server", async () => {
    const { svc } = await load();
    const send = okSend();
    expect((await svc.sendReply({ leadId: "ld1", subject: "", body: "b" }, who, T, send))).toMatchObject({ ok: false, code: "subject" });
    expect((await svc.sendReply({ leadId: "ld1", subject: "s", body: "   " }, who, T, send))).toMatchObject({ ok: false, code: "body" });
    expect((await svc.sendReply({ subject: "s", body: "b" }, who, T, send))).toMatchObject({ ok: false, code: "lead" });
    rmSync(process.env.CRM_STORE_PATH!, { force: true }); // a workspace whose pipeline has never been saved to the server
    const none = await load(null as unknown as unknown[]);
    expect((await none.svc.sendReply({ leadId: "ld1", subject: "s", body: "b" }, who, T, send))).toMatchObject({ ok: false, status: 409, code: "no_leads" });
    expect(send).not.toHaveBeenCalled();
  });

  it("stops at the daily limit and starts again the next day", async () => {
    const { svc, store } = await load();
    const send = okSend();
    const db = store.load();
    db.sent = { day: "2026-12-01", n: svc.DAILY_LIMIT };
    store.save(db);
    expect(await svc.sendReply({ leadId: "ld1", subject: "s", body: "b" }, who, T, send)).toMatchObject({ ok: false, status: 429, code: "daily_limit" });
    expect((await svc.sendReply({ leadId: "ld1", subject: "s", body: "b" }, who, T + 86_400_000, send)).ok).toBe(true);
  });

  it("records a failed send, does not count it, and does not tell the reader anything internal", async () => {
    const { svc } = await load();
    const send = vi.fn(async () => ({ ok: false as const, error: "smtp auth failed for user x" }));
    const out = await svc.sendReply({ leadId: "ld1", subject: "s", body: "b" }, who, T, send);
    expect(out).toMatchObject({ ok: false, status: 502, code: "send_failed" });
    expect(JSON.stringify(out)).not.toContain("smtp auth");
    expect(svc.inboxView().messages[0]).toMatchObject({ status: "failed" });
    const notSet = await svc.sendReply({ leadId: "ld1", subject: "s", body: "b" }, who, T, vi.fn(async () => ({ ok: false as const, error: "Email is not configured." })));
    expect(notSet).toMatchObject({ ok: false, error: expect.stringContaining("isn't set up") });
  });

  it("clips a long subject and message", async () => {
    const { svc } = await load();
    const send = okSend();
    await svc.sendReply({ leadId: "ld1", subject: "s".repeat(500), body: "b".repeat(9000) }, who, T, send);
    const sent = send.mock.calls[0][0];
    expect(sent.subject).toHaveLength(svc.MAX_SUBJECT);
    expect(sent.text).toHaveLength(svc.MAX_BODY);
  });
});

describe("read marks", () => {
  it("keeps when a conversation was last read, and refuses an empty id", async () => {
    const { svc } = await load();
    expect(svc.markRead("ld1", T)).toEqual({ ok: true });
    expect(svc.inboxView().reads.ld1).toBe(T);
    expect(svc.markRead("ld1", T - 5000)).toEqual({ ok: true });
    expect(svc.inboxView().reads.ld1).toBe(T); // never goes backwards
    expect(svc.markRead("", T)).toMatchObject({ ok: false, code: "lead" });
  });
});
