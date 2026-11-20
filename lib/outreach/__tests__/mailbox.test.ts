// A mailbox must be configured and connected before a campaign can send from it: the settings are saved safely, a login check decides, and only a
// connected mailbox sends, on the campaign's schedule. No network.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "outreach-mb-"));
process.env.OUTREACH_STORE_PATH = path.join(dir, "o.json");
process.env.OUTREACH_STORE_PATH_RS_1 = path.join(dir, "o1.json");

const E = await import("../engine");
const M = await import("../model");
const V = await import("../service");
const { mutate } = await import("../store");
const { runInWorkspace } = await import("@/lib/workspace-context");

const box = { fromEmail: "me@acme.test", fromName: "Sam", host: "smtp.gmail.com", port: 465, user: "me@acme.test", pass: "app password here", security: "ssl" };
const saved = (r: unknown) => r as { ok: boolean; error?: string; sender: { id: string; connected: boolean; secure: boolean; port: number; verifiedAt?: number; tags?: string[]; lastError: string } };

describe("saving the settings", () => {
  it("keeps SSL on 465 and TLS (STARTTLS) on 587, and refuses to send a password with no encryption", () => runInWorkspace("rs_1", () => {
    mutate((db) => { Object.assign(db, E.emptyDb()); });
    const ssl = saved(V.saveSender(box));
    expect(ssl).toMatchObject({ ok: true, sender: { secure: true, port: 465, connected: false } });
    const tls = saved(V.saveSender({ ...box, fromEmail: "b@acme.test", port: 587, security: "tls" }));
    expect(tls.sender).toMatchObject({ secure: false, port: 587 });
    expect(V.saveSender({ ...box, fromEmail: "c@acme.test", security: "none" })).toMatchObject({ ok: false, error: expect.stringMatching(/in the clear/) });
    expect(V.saveSender({ ...box, fromEmail: "d@acme.test", host: "localhost" })).toMatchObject({ ok: false });
    expect(JSON.stringify(V.snapshot())).not.toContain("app password here");
  }));

  it("keeps tags, and a login that changed has to be checked again", async () => {
    await runInWorkspace("rs_1", async () => {
      mutate((db) => { Object.assign(db, E.emptyDb()); });
      const a = saved(V.saveSender({ ...box, tags: [" cold ", "cold", "", "x".repeat(50)] }));
      expect(a.sender.tags).toEqual(["cold", "x".repeat(30)]);
      const id = a.sender.id;
      expect(await V.checkSender(id, async () => ({ ok: true as const }), 1000)).toEqual({ ok: true });
      expect(V.snapshot().senders[0]).toMatchObject({ connected: true, verifiedAt: 1000, lastError: "" });
      // Changing only the name, limit or pause keeps it connected.
      expect(saved(V.saveSender({ fromName: "Sam S", dailyLimit: 40 }, id)).sender.connected).toBe(true);
      expect(saved(V.saveSender({ paused: true }, id)).sender.connected).toBe(true);
      // A new password, host, port or address means it must be checked again.
      expect(saved(V.saveSender({ pass: "a new app password" }, id)).sender).toMatchObject({ connected: false, verifiedAt: 0 });
      await V.checkSender(id, async () => ({ ok: true as const }), 2000);
      expect(saved(V.saveSender({ port: 587, security: "tls" }, id)).sender.connected).toBe(false);
    });
  });

  it("a failed check records why and takes the mailbox out of use until it passes", async () => {
    await runInWorkspace("rs_1", async () => {
      mutate((db) => { Object.assign(db, E.emptyDb()); });
      const id = saved(V.saveSender(box)).sender.id;
      await V.checkSender(id, async () => ({ ok: true as const }), 1000);
      expect(await V.checkSender(id, async () => ({ ok: false as const, error: "535 Authentication failed" }))).toMatchObject({ ok: false, status: 400, error: "535 Authentication failed" });
      expect(V.snapshot().senders[0]).toMatchObject({ connected: false, lastError: "535 Authentication failed", verifiedAt: 0 });
      expect(await V.checkSender("nope", async () => ({ ok: true as const }))).toMatchObject({ ok: false, status: 404 });
    });
  });
});

describe("only a connected mailbox sends", () => {
  const steps = [{ id: "s1", type: "email", subject: "Hi", body: "Hello {{unsubscribe}}" }];
  it("a campaign cannot start with a mailbox that is not connected, and can once it is", async () => {
    await runInWorkspace("rs_1", async () => {
      mutate((db) => { Object.assign(db, E.emptyDb()); db.lists.push({ id: "l", name: "L", createdAt: 0 }); });
      const id = saved(V.saveSender(box)).sender.id;
      const camp = V.saveCampaign({ name: "Mail", listIds: ["l"], senderIds: [id], steps }) as { id: string; problems: string[] };
      expect(camp.problems.join(" ")).toMatch(/connected and not paused/);
      expect(V.launchCampaign(camp.id)).toMatchObject({ ok: false, status: 422, error: expect.stringMatching(/Check connection/) });
      await V.checkSender(id, async () => ({ ok: true as const }));
      expect(V.snapshot().campaigns[0].problems).toEqual([]);
      expect(V.launchCampaign(camp.id)).toMatchObject({ ok: true });
    });
  });

  it("the engine skips a mailbox that is not connected, and uses it once it is, within the campaign's schedule", async () => {
    const TUE_10AM_IST = Date.UTC(2026, 10, 17, 4, 30);
    const make = (verifiedAt: number | undefined) => {
      const db = E.emptyDb();
      db.lists.push({ id: "l", name: "L", createdAt: 0 });
      db.senders.push({ id: "s1", label: "M", host: "h", port: 465, secure: true, user: "u", pass: "p", fromEmail: "me@acme.test", fromName: "Sam", dailyLimit: 10, sentToday: { day: "", n: 0 }, paused: false, lastError: "", verifiedAt, createdAt: 0 } as never);
      db.prospects.push({ id: "p0", listId: "l", firstName: "Ann", lastName: "B", email: "ann@x.test", emailStatus: "valid", emailNote: "", company: "C", domain: "x.test", title: "", phone: "", linkedin: "", icebreaker: "", tags: [], basis: "consent", source: "manual", addedAt: 0 } as never);
      db.schedules.push({ id: "sc", name: "S", timezone: "Asia/Kolkata", days: Array.from({ length: 7 }, (_, i) => ({ enabled: i < 5, start: 540, end: 1080 })), createdAt: 0, updatedAt: 0 });
      const c = { id: "c", name: "Mail", status: "running" as const, listIds: ["l"], senderIds: ["s1"], scheduleId: "sc", steps, rules: { ...M.DEFAULT_RULES }, createdAt: 0 };
      db.campaigns.push(c as never);
      E.enroll(db, c as never, 0);
      return { db, c };
    };
    const sentWith = async (verifiedAt: number | undefined, now: number) => { const { db, c } = make(verifiedAt); const sent: string[] = []; await E.runCampaign(db, c as never, { now, send: async (m) => { sent.push(m.to); return { ok: true as const }; }, link: () => "" }); return sent.length; };
    expect(await sentWith(1000, TUE_10AM_IST)).toBe(1); // connected, inside the schedule
    expect(await sentWith(0, TUE_10AM_IST)).toBe(0); // login not checked or failed
    expect(await sentWith(undefined, TUE_10AM_IST)).toBe(1); // saved before checks existed: still works
    expect(await sentWith(1000, Date.UTC(2026, 10, 21, 4, 30))).toBe(0); // connected, but Saturday is off in the schedule
    expect(await sentWith(1000, Date.UTC(2026, 10, 17, 2, 30))).toBe(0); // 8:00 in India: before the schedule opens
  });
});
