// Real-email delivery for booking and portal messages: claim, send, retry up to 3 times, then fail.
// Uses an injected sender, so no network is touched.

import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { blankCalendar } from "@/lib/booking/shared";
import { createBooking, createCalendar, flushBookingOutbox, listOutbox, patchSettings } from "@/lib/booking/store";
import type { EmailSender } from "../send";
import { textToHtml } from "../send";

const dir = mkdtempSync(path.join(tmpdir(), "mail-test-"));
const bookingFile = path.join(dir, "booking.json");
process.env.BOOKING_STORE_PATH = bookingFile;

const MON_9 = Date.UTC(2030, 0, 7, 3, 30);
const NOW = Date.UTC(2030, 0, 1, 0, 0);

/** Booking emails are only "queued" when a provider is configured; force that state for the test. */
function queueAll() {
  const db = JSON.parse(readFileSync(bookingFile, "utf8"));
  for (const o of db.outbox) if (o.status === "logged") o.status = "queued";
  writeFileSync(bookingFile, JSON.stringify(db));
}

beforeEach(() => {
  writeFileSync(bookingFile, JSON.stringify({ version: 1, calendars: [], bookings: [], outbox: [] }));
  patchSettings({ teamEmail: "team@x.com" });
  const c = createCalendar({ ...blankCalendar(), title: "Intro", minNoticeHours: 0 } as never);
  const slug = (c as { slug?: string }).slug ?? "intro";
  createBooking(slug, { name: "Asha Kumar", email: "asha@x.com", startAt: MON_9 } as never, NOW);
  queueAll();
});

describe("booking outbox delivery", () => {
  it("sends each queued email once and marks it sent", async () => {
    const seen: string[] = [];
    const send: EmailSender = async (m) => { seen.push(m.to); return { ok: true, id: "m1" }; };
    const first = await flushBookingOutbox(send);
    expect(first.sent).toBeGreaterThan(0);
    expect(first.failed).toBe(0);
    expect(listOutbox().every((o) => o.status === "sent" || o.status === "no_recipient")).toBe(true);
    const again = await flushBookingOutbox(send);
    expect(again).toEqual({ sent: 0, failed: 0 }); // nothing re-sent
  });

  it("retries a failing send and gives up after 3 attempts, keeping the error", async () => {
    const send: EmailSender = async () => ({ ok: false, error: "provider down" });
    await flushBookingOutbox(send);
    expect(listOutbox().some((o) => o.status === "queued" && o.attempts === 1)).toBe(true);
    await flushBookingOutbox(send);
    await flushBookingOutbox(send);
    const failed = listOutbox().filter((o) => o.status === "failed");
    expect(failed.length).toBeGreaterThan(0);
    expect(failed[0]).toMatchObject({ attempts: 3, error: "provider down" });
    expect(await flushBookingOutbox(send)).toEqual({ sent: 0, failed: 0 });
  });

  it("does not double-send when two runs overlap", async () => {
    let calls = 0;
    const slow: EmailSender = async () => { calls++; await new Promise((r) => setTimeout(r, 30)); return { ok: true, id: null }; };
    const [a, b] = await Promise.all([flushBookingOutbox(slow), flushBookingOutbox(slow)]);
    expect(a.sent + b.sent).toBe(calls);
    expect(listOutbox().filter((o) => o.status === "sent").length).toBe(calls);
  });
});

describe("email body", () => {
  it("escapes template text and keeps line breaks", () => {
    const html = textToHtml("Hi <b>Asha</b> & team\nSee you");
    expect(html).toContain("&lt;b&gt;Asha&lt;/b&gt; &amp; team");
    expect(html).toContain("white-space:pre-wrap");
    expect(html).not.toContain("<b>");
  });
});

describe("portal email delivery", async () => {
  const portalFile = path.join(dir, "portals.json");
  process.env.PORTALS_STORE_PATH = portalFile;
  const { flushEmailNotifications, pushNotification } = await import("@/lib/client-portals/notifications");
  const { getPortalsDb, mutatePortalsDb } = await import("@/lib/client-portals/store");

  const enqueue = (channel: "email" | "whatsapp", recipient: string) =>
    mutatePortalsDb((db) => { pushNotification(db, { portalId: null, agencyId: "a", channel, template: "t", recipient, subject: "S", body: "B" }); });

  it("delivers queued emails only, leaving other channels alone", async () => {
    enqueue("email", "owner@x.com");
    enqueue("whatsapp", "+911234567890");
    const out = await flushEmailNotifications(async () => ({ ok: true, id: "prov-1" }), 1000);
    expect(out.sent).toBe(1);
    const rows = getPortalsDb().notifications;
    expect(rows.find((n) => n.channel === "email")).toMatchObject({ status: "delivered", providerMessageId: "prov-1", deliveredAt: 1000 });
    expect(rows.find((n) => n.channel === "whatsapp")?.status).toBe("queued");
  });

  it("retries failures and marks failed after 3 attempts", async () => {
    enqueue("email", "bad@x.com");
    const fail: EmailSender = async () => ({ ok: false, error: "bounced" });
    for (let i = 0; i < 3; i++) await flushEmailNotifications(fail, 2000);
    expect(getPortalsDb().notifications.find((n) => n.recipient === "bad@x.com")).toMatchObject({ status: "failed", attempts: 3, error: "bounced" });
  });
});
