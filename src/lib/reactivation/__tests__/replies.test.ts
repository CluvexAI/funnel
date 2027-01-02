import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { signRequest, validSignature } from "@/lib/twilio/signature";
import { runInWorkspace } from "@/lib/workspace-context";
import { connectReplies } from "../connect";
import { checkMailbox, imapHost, replyText, toEmail, type Fetcher, type RawMail } from "../imap";
import { readLinkToken, readWebhookToken, smsWebhookUrl, trackLinks, webhookToken } from "../links";
import { SCAN_MS, isOptOutText, receiveEmail, receiveSms, receiveTap } from "../replies";
import { runWorkspace } from "../run";
import type { Sender } from "../send";
import { read } from "../store";
import { defaultDraft, type Enrollment } from "../types";

vi.mock("next/server", async (original) => ({ ...(await original<object>()), connection: async () => undefined }));

const NOW = Date.UTC(2027, 0, 4, 10, 0);
const AUTH = "test-token";
let dir = "";
const ENV = ["REACTIVATION_STORE_PATH_RS_R", "OUTREACH_STORE_PATH_RS_R", "VOICE_KEYS_STORE_PATH_RS_R", "CRM_STORE_PATH_RS_R", "TWILIO_ACTIVITY_PATH_RS_R", "AUTH_STORE_PATH", "CREDITS_STORE_PATH", "USAGE_STORE_PATH", "NOTIFICATIONS_STORE_PATH", "ADMIN_ACCESS_PATH", "BOOKING_STORE_PATH_RS_R", "CRM_INBOX_PATH_RS_R"];
const put = (i: number, value: object) => writeFileSync(process.env[ENV[i]]!, JSON.stringify(value));
const ws = <T,>(fn: () => T): T => runInWorkspace("rs-r", fn);
const one = (patch: Partial<Enrollment> = {}): Enrollment => ({ id: "en1", reactivationId: "r1", leadId: "a", status: "active", step: 1, nextAt: NOW + 1000, createdAt: NOW, lastContactedAt: NOW, attempts: 0, sent: { sms: "+919830012345", email: "a@example.com" }, ...patch });
const item = { ...defaultDraft("UTC"), id: "r1", status: "running", createdAt: 0, updatedAt: 0, smsFrom: "+15550001111", emailSenderId: "m1", senderName: "Acme" };
const state = (enrollments: Enrollment[] = [one()], log: object[] = []) => put(0, { version: 1, items: [item], enrollments, log });
const status = () => ws(() => read().enrollments.map((e) => e.status));

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "reactivation-replies-"));
  ENV.forEach((k, i) => { process.env[k] = path.join(dir, `${i}.json`); });
  // Public routes look for their workspace among the resellers that have a login.
  const { createUser } = await import("@/lib/auth/service");
  await createUser({ kind: "reseller", email: "r@example.com", name: "R", resellerId: "rs-r", passwordless: true, accountState: "paid" });
});
afterAll(() => { ENV.forEach((k) => delete process.env[k]); rmSync(dir, { recursive: true, force: true }); });
beforeEach(() => {
  state();
  put(1, { version: 1, senders: [{ id: "m1", fromEmail: "hello@acme.example", host: "smtp.acme.example", user: "u", pass: "p" }], suppressions: [] });
  put(2, { version: 1, keys: { twilio: { values: { accountSid: `AC${"0".repeat(32)}`, authToken: AUTH, phoneNumber: "+15550001111" }, savedAt: 1, lastTest: null } } });
  put(3, { version: 1, rev: 1, doc: { pipelines: [], lanes: [], leads: [] }, updatedAt: 0 });
});

describe("text replies", () => {
  it("stops the follow-ups, and counts a repeated delivery once", () => {
    expect(ws(() => receiveSms("+91 98300 12345", "Yes please", "SM1", NOW))).toBe("replied");
    expect(ws(() => receiveSms("+919830012345", "Yes please", "SM1", NOW))).toBe("ignored");
    expect(status()).toEqual(["replied"]);
    expect(ws(() => read().enrollments[0].nextAt)).toBeNull();
    expect(ws(() => read().inbound)).toMatchObject([{ channel: "sms", text: "Yes please" }]);
  });

  it("treats STOP as an opt-out on both channels, but not a sentence containing it", () => {
    expect(isOptOutText("please stop by tomorrow")).toBe(false);
    expect(ws(() => receiveSms("+919830012345", " Stop. ", "SM2", NOW))).toBe("opted_out");
    expect(status()).toEqual(["opted_out"]);
    expect(ws(() => read().suppressions.map((s) => s.channel).sort())).toEqual(["email", "sms"]);
  });

  it("ignores numbers we never messaged", () => {
    expect(ws(() => receiveSms("+15551234567", "hi", "SM3", NOW))).toBe("ignored");
    expect(status()).toEqual(["active"]);
  });
});

describe("the Twilio webhook", () => {
  const call = async (signature: (url: string, params: Record<string, string>) => string, token = webhookToken("rs-r")) => {
    const { POST } = await import("@/app/api/webhooks/twilio/[token]/route");
    const params = { From: "+919830012345", Body: "hello", MessageSid: "SM9" };
    const request = new NextRequest(`http://internal/api/webhooks/twilio/${token}`, { method: "POST", body: new URLSearchParams(params).toString(), headers: { "x-twilio-signature": signature(smsWebhookUrl("rs-r"), params) } });
    return POST(request, { params: Promise.resolve({ token }) });
  };

  it("rejects a forged or altered signature and changes nothing", async () => {
    for (const bad of [() => "forged", (url: string, p: Record<string, string>) => signRequest("someone-elses-token", url, p), (url: string, p: Record<string, string>) => signRequest(AUTH, url, { ...p, Body: "other" })]) {
      expect((await call(bad)).status).toBe(403);
    }
    expect((await call((u, p) => signRequest(AUTH, u, p), "rs-r.nonsense")).status).toBe(403);
    expect(status()).toEqual(["active"]);
  });

  it("records a correctly signed reply", async () => {
    const res = await call((u, p) => signRequest(AUTH, u, p));
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("<Response/>");
    expect(status()).toEqual(["replied"]);
  });

  it("matches Twilio's signing rule, and its tokens cannot be edited", () => {
    const params = { b: "2", a: "1" };
    expect(validSignature("k", "https://x.example/h", params, signRequest("k", "https://x.example/h", { a: "1", b: "2" }))).toBe(true);
    expect(validSignature("k", "https://x.example/h", params, null)).toBe(false);
    expect(readWebhookToken(webhookToken(null))).toBeNull();
    expect(readWebhookToken(webhookToken("rs-r").replace("rs-r", "rs-x"))).toBeUndefined();
  });
});

const raw = (patch: Partial<RawMail> = {}): RawMail => ({ uid: 1, from: "a@example.com", subject: "Re: Checking in", messageId: "<in1@x>", headers: "", text: "Sounds good\n\nOn Mon, Acme wrote:\n> unsubscribe", ...patch });

describe("email replies", () => {
  it("keeps what they wrote, without the quoted message", () => {
    expect(replyText(raw().text)).toBe("Sounds good");
    expect(ws(() => receiveEmail(toEmail(raw()), NOW))).toBe("replied");
    expect(status()).toEqual(["replied"]);
  });

  it("matches the message they answered even from another address", () => {
    state([one()], [{ id: "l", enrollmentId: "en1", step: 0, channel: "email", ok: true, providerId: "<out1@acme>", detail: "", at: NOW }]);
    expect(ws(() => receiveEmail(toEmail(raw({ from: "work@other.example", headers: "In-Reply-To: <out1@acme>\r\n" })), NOW))).toBe("replied");
  });

  it("does not count out-of-office or bulk mail, and marks a bounce as failed", () => {
    for (const m of [raw({ headers: "Auto-Submitted: auto-replied\r\n" }), raw({ subject: "Out of office" }), raw({ headers: "Precedence: bulk\r\n" })]) {
      expect(ws(() => receiveEmail(toEmail(m), NOW))).toBe("ignored");
    }
    state([one()], [{ id: "l", enrollmentId: "en1", step: 0, channel: "email", ok: true, providerId: "<out1@acme>", detail: "", at: NOW }]);
    expect(ws(() => receiveEmail(toEmail(raw({ from: "mailer-daemon@mx.example", headers: "References: <out1@acme>\r\n" })), NOW))).toBe("bounced");
    expect(status()).toEqual(["failed"]);
  });

  it("reads the mailbox once past the last message, and holds sending when it cannot be read", async () => {
    const seen: (number | null)[] = [];
    const mail: Fetcher = async (_s, after) => { seen.push(after?.lastUid ?? null); return { uidValidity: "7", lastUid: 4, mails: [] }; };
    await ws(() => checkMailbox("m1", NOW, mail));
    await ws(() => checkMailbox("m1", NOW, mail));
    expect(seen).toEqual([null, 4]);

    state([one({ nextAt: NOW })]);
    const sent: string[] = [];
    const send: Sender = async () => { sent.push("x"); return { ok: true, id: "1" }; };
    await ws(() => runWorkspace(NOW, send, async () => { throw new Error("login failed"); }));
    expect(sent).toEqual([]);
    expect(ws(() => read().mailboxes.m1.error)).toContain("login failed");
  });

  it("finds the incoming server from the outgoing one", () => {
    expect([imapHost("smtp.gmail.com"), imapHost("smtp.office365.com"), imapHost("smtp.zoho.in")]).toEqual(["imap.gmail.com", "outlook.office365.com", "imap.zoho.in"]);
  });
});

describe("link taps", () => {
  const person = { method: "GET", userAgent: "Mozilla/5.0 (iPhone)", purpose: "" };

  it("tracks a link and stops the follow-ups when a person taps it", () => {
    const body = ws(() => trackLinks("en1", "Book at https://acme.example/book."));
    const token = /\/api\/rl\/(\S+?)\.$/.exec(body)![1];
    expect(readLinkToken(token)).toEqual({ enrollmentId: "en1", link: 0 });
    expect(readLinkToken(token.replace("en1.0", "en1.1"))).toBeNull();
    expect(ws(() => receiveTap("en1", 0, person, NOW))).toBe("https://acme.example/book");
    expect(status()).toEqual(["clicked"]);
  });

  it("lets scanners through without stopping anything", () => {
    state([one({ links: ["https://acme.example"] })]);
    for (const tap of [{ ...person, method: "HEAD" }, { ...person, userAgent: "SafeLinks scanner" }, { ...person, purpose: "prefetch" }]) {
      expect(ws(() => receiveTap("en1", 0, tap, NOW))).toBe("https://acme.example");
    }
    state([one({ links: ["https://acme.example"], sent: { email: "a@example.com" } })]);
    ws(() => receiveTap("en1", 0, person, NOW + SCAN_MS - 1)); // opened seconds after an email arrived
    expect(status()).toEqual(["active"]);
  });
});

describe("before a launch", () => {
  const readable: Fetcher = async () => ({ uidValidity: "1", lastUid: 0, mails: [] });

  it("refuses when the mailbox cannot be read or Twilio cannot reach this site", async () => {
    expect(await ws(() => connectReplies("r1", NOW, { mail: async () => { throw new Error("IMAP off"); } }))).toContain("IMAP off");
    expect(await ws(() => connectReplies("r1", NOW, { mail: readable }))).toContain("APP_ORIGIN");
  });

  it("points the number's incoming texts at this workspace", async () => {
    vi.stubEnv("APP_ORIGIN", "https://app.acme.example");
    const posted: string[] = [];
    const fake = (async (url: string, init: RequestInit) => {
      if (init.method === "POST") posted.push(String(init.body));
      return new Response(JSON.stringify({ incoming_phone_numbers: [{ sid: "PN1", phone_number: "+15550001111" }] }));
    }) as unknown as typeof fetch;
    expect(await ws(() => connectReplies("r1", NOW, { mail: readable, fetch: fake }))).toBe("");
    expect(new URLSearchParams(posted[0]).get("SmsUrl")).toBe(smsWebhookUrl("rs-r"));
    vi.unstubAllEnvs();
  });
});
