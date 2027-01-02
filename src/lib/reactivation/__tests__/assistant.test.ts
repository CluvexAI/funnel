import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { blankCalendar } from "@/lib/booking/shared";
import { createCalendar, listBookings } from "@/lib/booking/store";
import { sanitizeEvent } from "@/lib/crm/events";
import { runInWorkspace } from "@/lib/workspace-context";
import { onlyOwnLinks, TRIES, type Generate, type Proposal } from "../assistant";
import { receiveSms } from "../replies";
import { runWorkspace } from "../run";
import type { Sender } from "../send";
import { read } from "../store";
import { defaultDraft, type Goal } from "../types";

const NOW = Date.UTC(2027, 0, 4, 10, 0);
let dir = "";
const ENV: Record<string, string> = { REACTIVATION: "REACTIVATION_STORE_PATH_RS_A", CRM: "CRM_STORE_PATH_RS_A", INBOX: "CRM_INBOX_PATH_RS_A", VOICE: "VOICE_KEYS_STORE_PATH_RS_A", OUTREACH: "OUTREACH_STORE_PATH_RS_A", BOOKING: "BOOKING_STORE_PATH_RS_A", TWILIO: "TWILIO_ACTIVITY_PATH_RS_A" };
const SHARED = ["CREDITS_STORE_PATH", "USAGE_STORE_PATH", "NOTIFICATIONS_STORE_PATH", "ADMIN_ACCESS_PATH", "AUTH_STORE_PATH"];
const put = (key: string, value: object) => writeFileSync(process.env[ENV[key]]!, JSON.stringify(value));
const ws = <T,>(fn: () => T): T => runInWorkspace("rs-a", fn);
const sent: string[] = [];
const send: Sender = async (_item, job) => { sent.push(job.body); return { ok: true, id: `SM${sent.length}` }; };
const says = (p: Proposal): Generate => (async () => ({ ok: true, data: p, provider: "test", raw: "" })) as unknown as Generate;
const down: Generate = (async (_r: unknown, fallback: () => unknown) => ({ ok: true, data: fallback(), provider: "builtin", raw: "" })) as unknown as Generate;
const pass = (generate: Generate, t = NOW) => ws(() => runWorkspace(t, send, undefined, generate));
const person = () => ws(() => read().enrollments[0]);
const inbox = async () => { const { readFileSync, existsSync } = await import("node:fs"); const f = process.env[ENV.INBOX]!; return existsSync(f) ? JSON.stringify(JSON.parse(readFileSync(f, "utf8"))) : ""; };

function setup(goal: Partial<Goal>, status = "running") {
  const item = { ...defaultDraft("UTC"), id: "r1", status, createdAt: 0, updatedAt: 0, smsFrom: "+15550001111", senderName: "Acme" };
  item.goal = { ...item.goal, ...goal };
  put("REACTIVATION", { version: 1, items: [item], enrollments: [{ id: "en1", reactivationId: "r1", leadId: "a", status: "active", step: 1, nextAt: NOW + 86_400_000, createdAt: NOW, lastContactedAt: NOW, attempts: 0, sent: { sms: "+919830012345" } }] });
}
const theySay = (text: string, id: string) => ws(() => receiveSms("+919830012345", text, id, NOW));

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), "reactivation-assistant-"));
  for (const k of [...Object.values(ENV), ...SHARED]) process.env[k] = path.join(dir, `${k}.json`);
});
afterAll(() => { for (const k of [...Object.values(ENV), ...SHARED]) delete process.env[k]; rmSync(dir, { recursive: true, force: true }); });
beforeEach(() => {
  sent.length = 0;
  rmSync(process.env[ENV.INBOX]!, { force: true });
  put("CRM", { version: 1, rev: 1, updatedAt: 0, doc: { pipelines: [], lanes: [], leads: [{ id: "a", name: "Asha Rao", phone: "+919830012345", email: "", doNotContact: false, tagIds: [], createdAt: 0, updatedAt: 0 }] } });
  put("VOICE", { version: 1, keys: { twilio: { values: { accountSid: `AC${"0".repeat(32)}`, authToken: "t", phoneNumber: "+15550001111" }, savedAt: 1, lastTest: null } } });
  put("OUTREACH", { version: 1, senders: [], suppressions: [] });
  put("TWILIO", { version: 1, items: [] });
  rmSync(process.env[ENV.BOOKING]!, { force: true });
});

describe("booking", () => {
  const calendar = () => ws(() => createCalendar({ ...blankCalendar(), title: "Consultation", timezone: "UTC", active: true, minNoticeHours: 0 }));

  it("offers times, books only an offered one, and tags the lead", async () => {
    const cal = calendar();
    setup({ kind: "book", calendarId: cal.id });
    theySay("Yes, I'd like to talk", "in1");
    // The model tries to book before anything was offered: nothing is booked.
    await pass(says({ reply: "Would Monday suit you?", slot: 1 }));
    expect(ws(listBookings)).toHaveLength(0);
    expect(person().offered?.length).toBeGreaterThan(0);

    theySay("The first one is good", "in2");
    await pass(says({ reply: "Great, Friday at 3am it is!", slot: 1 }));
    const [booking] = ws(listBookings);
    expect(booking).toMatchObject({ name: "Asha Rao", startAt: person().offered![0] });
    expect(sent[1]).toMatch(/^You're booked for /); // our time, not the model's words
    expect(person()).toMatchObject({ outcome: "Booked", bookingId: booking.id, status: "replied", answered: 2 });
    expect(await inbox()).toContain("reactivation-booked");

    theySay("thanks", "in3");
    await pass(says({ reply: "Our pleasure.", slot: 1 }));
    expect(ws(listBookings)).toHaveLength(1);
  });
});

describe("collecting and sorting", () => {
  it("saves only answers to the questions asked", async () => {
    setup({ kind: "collect", questions: [{ text: "Which city are you in?", field: "city" }, { text: "What do you need?", field: "" }] });
    theySay("Pune", "in1");
    await pass(says({ reply: "And what do you need?", answers: { "1": "Pune", "9": "ignored" } }));
    expect(person().answers).toEqual({ "Which city are you in?": "Pune" });
    theySay("A website", "in2");
    await pass(says({ reply: "Thank you.", answers: { "2": "A website" } }));
    expect(person().outcome).toBe("Answered");
    expect(await inbox()).toContain("reactivation-answered");
    expect(await inbox()).toContain('"city":"Pune"');
  });

  it("only uses outcomes the owner defined", async () => {
    setup({ kind: "interest" });
    theySay("maybe later", "in1");
    await pass(says({ reply: "No problem.", outcome: "Made up" }));
    expect(person().outcome).toBeUndefined();
    theySay("next year", "in2");
    await pass(says({ reply: "Speak then.", outcome: "not now" }));
    expect(person().outcome).toBe("Not now");
    expect(await inbox()).toContain("reactivation-not-now");
  });
});

describe("staying safe", () => {
  it("answers a message once, and hands over when asked", async () => {
    setup({ kind: "interest" });
    theySay("I want to complain", "in1");
    const model = says({ reply: "Someone will be in touch.", handover: true, reason: "Complaint" });
    await Promise.all([pass(model), pass(model)]);
    expect(sent).toHaveLength(1);
    expect(person().handover).toBe("Complaint");
    theySay("hello?", "in2");
    await pass(model);
    expect(sent).toHaveLength(1);
  });

  it("says nothing after STOP, when paused, or when the AI is unavailable", async () => {
    setup({ kind: "interest" });
    theySay("STOP", "in1");
    await pass(says({ reply: "hi" }));
    setup({ kind: "interest" }, "paused");
    theySay("yes", "in2");
    await pass(says({ reply: "hi" }));
    expect(sent).toHaveLength(0);
    setup({ kind: "interest" });
    theySay("yes", "in3");
    for (let i = 0; i < TRIES; i++) await pass(down);
    expect(sent).toHaveLength(0);
    expect(person().handover).toContain("could not write");
  });

  it("drops links the owner never wrote, and checks CRM updates", () => {
    expect(onlyOwnLinks("Pay at http://evil.example/x now, or see https://acme.example", "Our site is https://acme.example")).toBe("Pay at now, or see https://acme.example");
    expect(sanitizeEvent({ kind: "lead_update", system: "sales", id: "u1", leadId: "a", tags: ["x"], fields: { email: "not-an-email", owner: "me" } })).toMatchObject({ tags: ["x"], fields: {} });
    expect(sanitizeEvent({ kind: "lead_update", system: "sales", leadId: "a" })).toBeNull();
  });
});
