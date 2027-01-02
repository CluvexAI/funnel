import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { balanceOf } from "@/lib/credits/store";
import { listForReseller } from "@/lib/notifications/store";
import { runInWorkspace } from "@/lib/workspace-context";
import { conversation, detail, replyByHand, takeOver } from "../people";
import { receiveSms } from "../replies";
import { carryOptOuts, launch, runWorkspace } from "../run";
import type { Sender } from "../send";
import { createReactivation, read } from "../store";
import { defaultDraft } from "../types";

const NOW = Date.UTC(2027, 0, 4, 10, 0);
let dir = "";
const W = "rs-b1";
const ENV = ["REACTIVATION_STORE_PATH_RS_B1", "CRM_STORE_PATH_RS_B1", "VOICE_KEYS_STORE_PATH_RS_B1", "OUTREACH_STORE_PATH_RS_B1", "TWILIO_ACTIVITY_PATH_RS_B1", "REACTIVATION_STORE_PATH_RS_H1", "CREDITS_STORE_PATH", "USAGE_STORE_PATH", "NOTIFICATIONS_STORE_PATH", "ADMIN_ACCESS_PATH", "AUTH_STORE_PATH"];
const put = (i: number, value: object) => writeFileSync(process.env[ENV[i]]!, JSON.stringify(value));
const ws = <T,>(fn: () => T): T => runInWorkspace(W, fn);
const sent: string[] = [];
const send: Sender = async (_i, job) => { sent.push(job.body); return { ok: true, id: `SM${sent.length}` }; };
const credits = (n: number) => put(6, { version: 1, balances: { [W]: n }, ledger: [], prices: {} });

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), "reactivation-billing-"));
  ENV.forEach((k, i) => { process.env[k] = path.join(dir, `${i}.json`); });
});
afterAll(() => { ENV.forEach((k) => delete process.env[k]); vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }); });

let id = "";
beforeEach(() => {
  sent.length = 0;
  put(0, { version: 1, items: [] });
  put(5, { version: 1, items: [] });
  put(1, { version: 1, rev: 1, updatedAt: 0, doc: { pipelines: [], lanes: [], leads: ["a", "b"].map((n) => ({ id: n, name: `Lead ${n}`, phone: n === "a" ? "+919830012345" : "+919830012346", email: "", doNotContact: false, tagIds: [], createdAt: 1, updatedAt: 1 })) } });
  put(2, { version: 1, keys: { twilio: { values: { accountSid: `AC${"0".repeat(32)}`, authToken: "t", phoneNumber: "+15550001111" }, savedAt: 1, lastTest: null } } });
  put(3, { version: 1, senders: [], suppressions: [] });
  put(4, { version: 1, items: [] });
  put(7, { version: 1, byWs: {} });
  put(8, { version: 1, items: [] });
  credits(10);
  const made = ws(() => createReactivation({ ...defaultDraft("UTC"), smsFrom: "+15550001111", goal: { ...defaultDraft("UTC").goal, kind: "interest" } }, NOW));
  id = made.ok ? made.item.id : "";
  const started = ws(() => launch(id, { senderName: "Acme", consent: true }, NOW));
  expect(started.ok ? "" : started.error).toBe("");
});
const pass = () => ws(() => runWorkspace(NOW, send));
const inbox = () => listForReseller(W).map((n) => n.title);

describe("credits and limits", () => {
  it("charges each message once, and nothing for a failed one", async () => {
    await ws(() => runWorkspace(NOW, async () => ({ ok: false, error: "busy", permanent: false })));
    expect(balanceOf(W)).toBe(10);
    await ws(() => runWorkspace(NOW + 16 * 60_000, send));
    expect(balanceOf(W)).toBe(10 - sent.length);
    expect(sent.length).toBeGreaterThan(0);
  });

  it("pauses with a clear reason when credits run out, and says so once", async () => {
    credits(0);
    await pass();
    await pass();
    expect(sent).toHaveLength(0);
    expect(ws(() => read().items[0])).toMatchObject({ status: "paused", pausedFor: expect.stringContaining("Not enough Build Credits") });
    expect(ws(() => read().enrollments.every((e) => e.attempts === 0))).toBe(true);
    expect(inbox()).toEqual([expect.stringContaining("is paused")]);
  });

  it("waits, still running, at the daily limit", async () => {
    put(7, { version: 1, byWs: { [W]: { days: { "2027-01-04": { reactivation: 100_000 } }, totals: {} } } });
    await pass();
    expect(sent).toHaveLength(0);
    expect(ws(() => read().items[0])).toMatchObject({ status: "running", waitingFor: expect.any(String) });
  });
});

describe("results and taking over", () => {
  it("shows totals and the conversation, and lets the owner answer", async () => {
    vi.stubEnv("REACTIVATION_SENDING", "1");
    await pass();
    ws(() => receiveSms("+919830012345", "Who is this?", "in1", NOW));
    const person = ws(() => detail(id))!.people.find((p) => p.name === "Lead a")!;
    expect(ws(() => detail(id))!.totals).toMatchObject({ people: 2, replied: 1 });
    expect(await ws(() => replyByHand(id, person.id, "It's Acme.", NOW, send))).toEqual({ ok: true });
    expect(ws(() => conversation(id, person.id))!.messages.map((m) => [m.ours, m.text.slice(0, 9)])).toEqual([[true, "Hi Lead, "], [false, "Who is th"], [true, "It's Acme"]]);
    expect(ws(() => read().enrollments.find((e) => e.id === person.id))).toMatchObject({ handover: "You took over." });
    vi.unstubAllEnvs();
  });

  it("will not message someone who said STOP, and finds nothing across workspaces", async () => {
    vi.stubEnv("REACTIVATION_SENDING", "1");
    await pass();
    const person = ws(() => detail(id))!.people.find((p) => p.name === "Lead a")!;
    ws(() => receiveSms("+919830012345", "STOP", "in2", NOW));
    expect(await ws(() => replyByHand(id, person.id, "Please stay", NOW, send))).toMatchObject({ ok: false, code: "opted_out" });
    expect(runInWorkspace("rs-h1", () => [detail(id), conversation(id, person.id), takeOver(id, person.id).ok])).toEqual([null, null, false]);
    vi.unstubAllEnvs();
  });

  it("keeps opt-outs when the leads move to a host, and stops the old run", () => {
    ws(() => receiveSms("+919830012345", "nothing yet", "in3", NOW));
    put(0, { version: 1, items: ws(() => read().items), suppressions: [{ channel: "sms", value: "+919830012345", reason: "x", at: 1 }] });
    expect(carryOptOuts(W, "rs-h1")).toBe(1);
    expect(runInWorkspace("rs-h1", () => read().suppressions)).toHaveLength(1);
    expect(ws(() => read().items[0].status)).toBe("paused");
  });
});
