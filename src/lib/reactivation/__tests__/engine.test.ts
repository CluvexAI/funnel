import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { CrmLead } from "@/components/pipeline/types";
import { runInWorkspace } from "@/lib/workspace-context";
import { MAX_ATTEMPTS, RETRY_MS, STALE_CLAIM_MS, claimNext, closeStaleClaims, enrol, optOut, release, settle, type Leads } from "../engine";
import { launch, pause, runReactivationTick, runWorkspace, unsubscribe } from "../run";
import { readUnsubToken, unsubToken, type Sender } from "../send";
import { createReactivation, read, type Db } from "../store";
import { testSend } from "../test-send";
import { defaultDraft, type Reactivation } from "../types";

const DAY = 86_400_000;
const MON_10 = Date.UTC(2027, 0, 4, 10, 0); // a Monday, 10:00 UTC
const lead = (id: string, patch: Partial<CrmLead> = {}): CrmLead =>
  ({ id, name: "Asha Rao", phone: "+919830012345", email: `${id}@example.com`, createdAt: MON_10 - 200 * DAY, updatedAt: MON_10 - 200 * DAY, doNotContact: false, ...patch }) as CrmLead;

function setup(patch: Partial<Reactivation> = {}, people = [lead("a")]) {
  const item: Reactivation = { ...defaultDraft("UTC"), smsFrom: "+15550001111", emailSenderId: "m1", senderName: "Acme", id: "r1", status: "running", createdAt: 0, updatedAt: 0, ...patch };
  const db: Db = { version: 1, items: [item], enrollments: [], suppressions: [], log: [], inbound: [], mailboxes: {} };
  const leads: Leads = { byId: new Map(people.map((l) => [l.id, l])), consentRecords: [], suppression: [] };
  let n = 0;
  enrol(db, item, people.map((l) => l.id), MON_10, () => `en${++n}`);
  const both = { sms: true, email: true };
  const next = (t: number, ready = both) => { release(db, item, t); return claimNext(db, item, leads, t, ready); };
  return { db, item, leads, next };
}
const ok = { ok: true as const, id: "x" };

describe("engine", () => {
  it("sends each message at its time, then finishes", () => {
    const { db, item, next } = setup();
    const first = next(MON_10)!;
    expect(first).toMatchObject({ step: 0, channel: "sms", to: "+919830012345" });
    expect(first.body).toContain("Hi Asha, this is Acme.");
    settle(db, item, first, ok, MON_10, "l1");
    expect(next(MON_10 + DAY)).toBeNull();
    const second = next(MON_10 + 2 * DAY)!;
    expect(second.step).toBe(1);
    settle(db, item, second, ok, MON_10 + 2 * DAY, "l2");
    const third = next(MON_10 + 2 * DAY + 4 * DAY + DAY)!; // the fourth day later is a Sunday, so it waits for Monday
    expect(third).toMatchObject({ step: 2, channel: "email", subject: "Checking in from Acme" });
    settle(db, item, third, ok, MON_10 + 7 * DAY, "l3");
    expect(db.enrollments[0].status).toBe("done");
  });

  it("never hands out a message twice, and does not repeat an interrupted one", () => {
    const { db, next } = setup();
    expect(next(MON_10)).not.toBeNull();
    expect(next(MON_10)).toBeNull();
    closeStaleClaims(db, MON_10 + STALE_CLAIM_MS);
    expect(db.enrollments[0].status).toBe("failed");
    expect(next(MON_10 + STALE_CLAIM_MS)).toBeNull();
  });

  it("sends only inside the window", () => {
    const { next } = setup();
    expect(next(Date.UTC(2027, 0, 4, 8, 59))).toBeNull();
    expect(next(Date.UTC(2027, 0, 4, 18, 0))).toBeNull();
    expect(next(Date.UTC(2027, 0, 3, 10, 0))).toBeNull(); // Sunday
    expect(next(Date.UTC(2027, 0, 4, 9, 0))).not.toBeNull();
  });

  it("starts no more people than the hourly rate", () => {
    const { db, item } = setup({ perHour: 3 }, ["a", "b", "c", "d", "e"].map((id) => lead(id)));
    const started = () => db.enrollments.filter((e) => e.startedAt).length;
    for (let m = 0; m < 59; m++) {
      release(db, item, MON_10 + m * 60_000);
      for (const e of db.enrollments) if (e.status === "active") e.step = 1; // sent
    }
    expect(started()).toBe(3);
    release(db, item, MON_10 + 61 * 60_000);
    expect(started()).toBe(4);
  });

  it("retries a temporary failure and gives up after three", () => {
    const { db, item, next } = setup();
    let t = MON_10;
    for (let i = 0; i < MAX_ATTEMPTS; i++, t += RETRY_MS) settle(db, item, next(t)!, { ok: false, error: "busy", permanent: false }, t, `l${i}`);
    expect(db.enrollments[0]).toMatchObject({ status: "failed", note: "busy" });
  });

  it("checks opt-outs again just before sending", () => {
    for (const change of [
      (s: ReturnType<typeof setup>) => { s.leads.byId.set("a", lead("a", { doNotContact: true })); },
      (s: ReturnType<typeof setup>) => { s.db.suppressions.push({ channel: "sms", value: "+919830012345", reason: "x", at: 0 }); },
      (s: ReturnType<typeof setup>) => { s.leads.consentRecords.push({ id: "c", leadId: "a", channel: "sms", status: "withdrawn", source: "manual", at: 1, actor: "lead" }); },
    ]) {
      const s = setup();
      change(s);
      expect(s.next(MON_10)).toBeNull();
      expect(s.db.enrollments[0].status).toBe("opted_out");
    }
  });

  it("remembers an opt-out the SMS provider reports", () => {
    const { db, item, next } = setup();
    settle(db, item, next(MON_10)!, { ok: false, error: "unsubscribed recipient", permanent: true, optedOut: true }, MON_10, "l");
    expect(db.suppressions).toMatchObject([{ channel: "sms", value: "+919830012345" }]);
    expect(db.enrollments[0].status).toBe("opted_out");
  });

  it("keeps an unsubscribe that arrives while a message is on its way", () => {
    const { db, item, next } = setup();
    const job = next(MON_10)!;
    optOut(db, "a", [{ channel: "email", value: "a@example.com" }], "Unsubscribed", MON_10);
    settle(db, item, job, ok, MON_10, "l");
    expect(db.enrollments[0]).toMatchObject({ status: "opted_out", nextAt: null });
  });

  it("passes over a step it has no way to send, and waits while a limit is reached", () => {
    const { db, next } = setup({ smsFrom: "" });
    expect(next(MON_10)).toBeNull();
    expect(db.enrollments[0]).toMatchObject({ status: "active", step: 2 });
    const held = setup();
    expect(held.next(MON_10, { sms: false, email: true })).toBeNull();
    expect(held.db.enrollments[0]).toMatchObject({ status: "active", step: 0, attempts: 0 });
  });
});

describe("launching and sending", () => {
  let dir = "";
  const KEYS = ["REACTIVATION", "CRM", "OUTREACH", "VOICE_KEYS", "TWILIO_ACTIVITY"];
  const envOf = (k: string) => (k === "TWILIO_ACTIVITY" ? "TWILIO_ACTIVITY_PATH_RS_S" : `${k}_STORE_PATH_RS_S`);
  const put = (key: string, value: object) => writeFileSync(process.env[envOf(key)]!, JSON.stringify(value));
  const ws = <T,>(fn: () => T): T => runInWorkspace("rs-s", fn);
  const sent: string[] = [];
  const send: Sender = async (_item, job) => { sent.push(`${job.step}:${job.to}`); return ok; };

  const SHARED = ["CREDITS_STORE_PATH", "USAGE_STORE_PATH", "NOTIFICATIONS_STORE_PATH", "ADMIN_ACCESS_PATH", "AUTH_STORE_PATH"];
  beforeAll(() => { dir = mkdtempSync(path.join(tmpdir(), "reactivation-run-")); KEYS.forEach((k) => { process.env[envOf(k)] = path.join(dir, `${k}.json`); }); SHARED.forEach((k) => { process.env[k] = path.join(dir, `${k}.json`); }); process.env.BOOKING_STORE_PATH_RS_S = path.join(dir, "booking.json"); });
  afterAll(() => { KEYS.forEach((k) => delete process.env[envOf(k)]); SHARED.forEach((k) => delete process.env[k]); delete process.env.BOOKING_STORE_PATH_RS_S; rmSync(dir, { recursive: true, force: true }); });

  let id = "";
  beforeEach(() => {
    sent.length = 0;
    put("REACTIVATION", { version: 1, items: [] });
    put("CRM", { version: 1, rev: 1, updatedAt: 0, doc: { pipelines: [], lanes: [], leads: [lead("a")] } });
    put("OUTREACH", { version: 1, senders: [], suppressions: [] });
    put("VOICE_KEYS", { version: 1, keys: { twilio: { values: { accountSid: `AC${"0".repeat(32)}`, authToken: "test-token", phoneNumber: "+15550001111" }, savedAt: 1, lastTest: null } } });
    put("TWILIO_ACTIVITY", { version: 1, items: [] });
    const made = ws(() => createReactivation({ ...defaultDraft("UTC"), smsFrom: "+15550001111", goal: { ...defaultDraft("UTC").goal, kind: "interest" } }, MON_10));
    id = made.ok ? made.item.id : "";
  });

  it("will not launch a booking goal with no calendar", () => {
    const booking = ws(() => createReactivation({ ...defaultDraft("UTC"), smsFrom: "+15550001111" }, MON_10));
    expect(ws(() => launch(booking.ok ? booking.item.id : "", { senderName: "Acme", consent: true }, MON_10))).toMatchObject({ ok: false, code: "not_ready" });
  });

  it("needs a business name, consent and a working sender", () => {
    ws(() => {
      expect(launch(id, { consent: true }, MON_10)).toMatchObject({ ok: false, code: "sender_name" });
      expect(launch(id, { senderName: "Acme" }, MON_10)).toMatchObject({ ok: false, code: "consent" });
    });
    put("VOICE_KEYS", { version: 1, keys: {} });
    expect(ws(() => launch(id, { senderName: "Acme", consent: true }, MON_10))).toMatchObject({ ok: false, code: "not_ready" });
  });

  it("sends once however often it runs, and stops when paused", async () => {
    expect(ws(() => launch(id, { senderName: "Acme", consent: true }, MON_10))).toMatchObject({ ok: true, item: { status: "running" } });
    await ws(() => Promise.all([runWorkspace(MON_10, send), runWorkspace(MON_10, send)]));
    await ws(() => runWorkspace(MON_10 + 60_000, send));
    expect(sent).toEqual(["0:+919830012345"]);
    ws(() => pause(id, MON_10));
    await ws(() => runWorkspace(MON_10 + 2 * DAY, send));
    expect(sent).toHaveLength(1);
  });

  it("unsubscribing stops the follow-ups for good", async () => {
    ws(() => launch(id, { senderName: "Acme", consent: true }, MON_10));
    await ws(() => runWorkspace(MON_10, send));
    const enrollment = ws(() => read().enrollments[0].id);
    expect(ws(() => unsubscribe(enrollment, MON_10))).toBe(true);
    await ws(() => runWorkspace(MON_10 + 2 * DAY, send));
    expect(sent).toHaveLength(1);
    expect(ws(() => read().suppressions.map((s) => s.channel).sort())).toEqual(["email", "sms"]);
    expect(ws(() => read().items[0].status)).toBe("finished");
  });

  it("does nothing on a server that is not set to send", async () => {
    vi.stubEnv("REACTIVATION_SENDING", "");
    expect(await runReactivationTick(MON_10)).toMatchObject({ sent: 0, skipped: "Sending is off on this server." });
    expect(await ws(() => testSend(id, 0, "+919830012345", "Acme", MON_10, send))).toMatchObject({ ok: false, code: "off" });
    vi.unstubAllEnvs();
    expect(sent).toHaveLength(0);
  });

  it("sends a test to the typed address with sample values", async () => {
    vi.stubEnv("REACTIVATION_SENDING", "1");
    expect(await ws(() => testSend(id, 0, "12345", "Acme", MON_10, send))).toMatchObject({ ok: false, code: "to" });
    expect(await ws(() => testSend(id, 0, "+919800000000", "Acme", MON_10, send))).toEqual({ ok: true });
    expect(sent).toEqual(["0:+919800000000"]);
    expect(ws(() => read().enrollments)).toEqual([]);
    vi.unstubAllEnvs();
  });

  it("accepts only its own unsubscribe links", () => {
    expect(readUnsubToken(unsubToken("en_1"))).toBe("en_1");
    expect(readUnsubToken("en_1.forged")).toBeNull();
  });
});
