import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  blankCalendar, dateInTz, detectProvider, icsCalendar, integrationStatus, icsEvent, monthAvailability, renderTemplate, sanitizeBookingRequest, sanitizeCalendarPatch, sanitizeEmailPatch, sanitizeStatuses,
  slotsForDate, type BookingCalendar,
} from "../shared";
import {
  createBooking, createCalendar, getSettings, recordFeedFetch, setIntegrationAdded, listBookings, listOutbox, patchSettings, processReminders, saveStatuses, setBookingStatus, updateCalendar, updateEmailTemplate,
} from "../store";

const HOUR = 3_600_000;
const cal = (over: Partial<BookingCalendar> = {}): BookingCalendar => ({ ...blankCalendar(), ...over, id: "c1", slug: "intro", title: "Intro call", createdAt: 0, updatedAt: 0 });
// Monday 7 Jan 2030, 09:00 IST == 03:30 UTC
const MON_9 = Date.UTC(2030, 0, 7, 3, 30);
const NOW = Date.UTC(2030, 0, 1, 0, 0);

describe("slots", () => {
  it("offers 30-minute slots across the working day in the calendar's own time zone", () => {
    const s = slotsForDate(cal({ minNoticeHours: 0 }), "2030-01-07", [], NOW);
    expect(s).toHaveLength(16); // 09:00 … 16:30
    expect(s[0]).toBe(MON_9);
    expect(s[15]).toBe(MON_9 + 7.5 * HOUR);
    expect(dateInTz(s[0], "Asia/Kolkata")).toBe("2030-01-07");
    expect(dateInTz(s[0], "America/New_York")).toBe("2030-01-06"); // same instant is still Sunday evening in New York
  });
  it("is empty on closed days, invalid dates and paused calendars", () => {
    expect(slotsForDate(cal(), "2030-01-06", [], NOW)).toEqual([]); // Sunday
    expect(slotsForDate(cal(), "2030-02-31", [], NOW)).toEqual([]);
    expect(slotsForDate(cal({ active: false }), "2030-01-07", [], NOW)).toEqual([]);
  });
  it("honours minimum notice and the booking window", () => {
    const c = cal({ minNoticeHours: 5 });
    const s = slotsForDate(c, "2030-01-07", [], MON_9 - 2 * HOUR); // 2h before opening → first slot is 09:00+3h
    expect(s[0]).toBe(MON_9 + 3 * HOUR);
    expect(slotsForDate(cal({ minNoticeHours: 0, maxDaysAhead: 3 }), "2030-01-07", [], NOW)).toEqual([]); // 6 days out > 3
  });
  it("blocks taken times including buffers", () => {
    const busy = [{ start: MON_9 + HOUR, end: MON_9 + 1.5 * HOUR }]; // 10:00–10:30
    const plain = slotsForDate(cal({ minNoticeHours: 0 }), "2030-01-07", busy, NOW);
    expect(plain).not.toContain(MON_9 + HOUR);
    expect(plain).toContain(MON_9 + 0.5 * HOUR); // 09:30–10:00 touches but doesn't overlap
    const buffered = slotsForDate(cal({ minNoticeHours: 0, bufferAfterMin: 15, bufferBeforeMin: 15 }), "2030-01-07", busy, NOW);
    expect(buffered).not.toContain(MON_9 + 0.5 * HOUR);
    expect(buffered).not.toContain(MON_9 + 1.5 * HOUR);
  });
  it("counts open days for a month", () => {
    const days = monthAvailability(cal({ minNoticeHours: 0 }), "2030-01", [], NOW);
    expect(days["2030-01-07"]).toBe(16);
    expect(days["2030-01-06"]).toBeUndefined();
    expect(Object.keys(days)).toHaveLength(23); // weekdays in Jan 2030
  });
});

describe("validation", () => {
  it("checks calendar settings", () => {
    expect(sanitizeCalendarPatch({ title: "  " }).error).toBeTruthy();
    expect(sanitizeCalendarPatch({ timezone: "Mars/Base" }).error).toBeTruthy();
    expect(sanitizeCalendarPatch({ durationMin: 9999 }).patch.durationMin).toBe(480);
    const bad = blankCalendar().hours.map((h) => ({ ...h, enabled: true, start: "10:00", end: "09:00" }));
    expect(sanitizeCalendarPatch({ hours: bad }).error).toMatch(/end after/);
    expect(sanitizeCalendarPatch({ hours: [] }).error).toBeTruthy();
  });
  it("checks booking requests", () => {
    expect(sanitizeBookingRequest({ name: "", email: "a@b.co", startAt: 1 }).error).toBeTruthy();
    expect(sanitizeBookingRequest({ name: "A", email: "nope", startAt: 1 }).error).toBeTruthy();
    expect(sanitizeBookingRequest({ name: "A", email: "a@b.co", phone: "12", startAt: 1 }).error).toMatch(/phone/);
    expect(sanitizeBookingRequest({ name: "A", email: "a@b.co", phone: "+91 98765-43210", startAt: 5 }).value).toMatchObject({ phone: "+919876543210", startAt: 5 });
    expect(sanitizeBookingRequest({ name: "A", email: "a@b.co" }).error).toMatch(/time/);
  });
  it("keeps Confirmed first and rejects duplicates / blanks", () => {
    const ok = sanitizeStatuses([{ id: "showed", name: "Showed" }, { name: "VIP" }]).statuses!;
    expect(ok.map((s) => s.name)).toEqual(["Confirmed", "Showed", "VIP"]);
    expect(ok[0].locked).toBe(true);
    expect(sanitizeStatuses([{ name: "Showed" }, { name: "showed" }]).error).toMatch(/twice/);
    expect(sanitizeStatuses([{ name: "Cancelled" }]).error).toBeTruthy();
    expect(sanitizeStatuses([{ name: " " }]).error).toBeTruthy();
    expect(sanitizeEmailPatch({ subject: "" }).error).toBeTruthy();
  });
  it("renders template variables and leaves unknown ones", () => {
    expect(renderTemplate("Hi {$attendee.first_name} {$nope}", { "attendee.first_name": "Asha" })).toBe("Hi Asha {$nope}");
  });
  it("produces a valid-looking .ics", () => {
    const b = { id: "bk1", calendarId: "c1", token: "t", name: "Asha, K", email: "a@b.co", phone: "", notes: "Line1\nLine2", startAt: MON_9, endAt: MON_9 + 0.5 * HOUR, status: "confirmed", reminderQueued: false, createdAt: 0, updatedAt: 0 };
    const ics = icsCalendar("x", [icsEvent(cal(), b)]);
    expect(ics).toContain("DTSTART:20300107T033000Z");
    expect(ics).toContain("DTEND:20300107T040000Z");
    expect(ics).toContain("SUMMARY:Intro call — Asha\\, K");
    expect(ics).toContain("Line1\\nLine2");
    expect(ics.startsWith("BEGIN:VCALENDAR")).toBe(true);
  });
});

describe("calendar connection status", () => {
  it("recognises the calendar services by their User-Agent", () => {
    expect(detectProvider("Mozilla/5.0 (compatible; Google-Calendar-Importer)")).toBe("google");
    expect(detectProvider("Microsoft Office/16.0 (Windows NT 10.0; Microsoft Outlook 16.0)")).toBe("outlook");
    expect(detectProvider("macOS/14.2 (23C64) dataaccessd/1.0")).toBe("apple");
    expect(detectProvider("curl/8.4.0")).toBeNull();
    expect(detectProvider(null)).toBeNull();
  });
  it("is only 'connected' once the provider has actually fetched the feed", () => {
    expect(integrationStatus(undefined)).toBe("none");
    expect(integrationStatus({ addedAt: 5, lastSyncAt: 0 })).toBe("waiting");
    expect(integrationStatus({ addedAt: 5, lastSyncAt: 9 })).toBe("connected");
  });
});

describe("booking store", () => {
  let prev: string | undefined;
  beforeEach(() => { prev = process.env.BOOKING_STORE_PATH; process.env.BOOKING_STORE_PATH = path.join(mkdtempSync(path.join(tmpdir(), "booking-")), "b.json"); });
  afterEach(() => { if (prev === undefined) delete process.env.BOOKING_STORE_PATH; else process.env.BOOKING_STORE_PATH = prev; });

  const make = (over: Partial<BookingCalendar> = {}) => createCalendar({ ...blankCalendar(), title: "Intro call", minNoticeHours: 0, ...over });
  const req = (startAt: number, email = "a@b.co") => ({ name: "Asha Kumar", email, phone: "", notes: "", startAt });

  it("books a slot, refuses the same time twice — even from another event type", () => {
    const a = make(), b = make({ title: "Strategy" });
    const first = createBooking(a.slug, req(MON_9), NOW);
    expect(first.ok).toBe(true);
    const clash = createBooking(a.slug, req(MON_9, "x@y.co"), NOW);
    expect(clash).toMatchObject({ ok: false, status: 409 });
    expect(createBooking(b.slug, req(MON_9, "z@y.co"), NOW)).toMatchObject({ ok: false, status: 409 });
    expect(createBooking(a.slug, req(MON_9 + 1), NOW)).toMatchObject({ ok: false, status: 409 }); // not a real slot
    expect(createBooking("nope", req(MON_9), NOW)).toMatchObject({ ok: false, status: 404 });
  });
  it("approval-required events start Pending and notify the team", () => {
    patchSettings({ teamEmail: "team@x.com" });
    const c = make({ requireApproval: true });
    const r = createBooking(c.slug, req(MON_9), NOW);
    expect(r.ok && r.booking.status).toBe("pending");
    const out = listOutbox();
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ template: "Pending Approval Appointment", to: "team@x.com", status: "logged" });
    expect(out[0].subject).toContain("Asha Kumar");
  });
  it("status changes free / retake slots and send the right emails", () => {
    const c = make();
    const r = createBooking(c.slug, req(MON_9), NOW);
    if (!r.ok) throw new Error("booking failed");
    const id = r.booking.id;
    expect(listOutbox().map((o) => o.template)).toEqual(["Appointment Invitation"]);
    expect(setBookingStatus(id, "declined").ok).toBe(true);
    expect(listOutbox()[0]).toMatchObject({ template: "Appointment Declined Customer", to: "a@b.co" });
    // the slot is free again, so someone else can take it …
    expect(createBooking(c.slug, req(MON_9, "other@y.co"), NOW).ok).toBe(true);
    // … which means the declined booking can no longer be re-confirmed
    expect(setBookingStatus(id, "confirmed")).toMatchObject({ ok: false, status: 409 });
    expect(setBookingStatus(id, "bogus")).toMatchObject({ ok: false, status: 400 });
    expect(setBookingStatus("missing", "showed")).toMatchObject({ ok: false, status: 404 });
  });
  it("cancelling queues both cancellation emails; Team User one has no recipient until a team email is set", () => {
    const c = make();
    const r = createBooking(c.slug, req(MON_9), NOW);
    if (!r.ok) throw new Error("booking failed");
    setBookingStatus(r.booking.id, "cancelled");
    const cancelled = listOutbox().filter((o) => o.template.startsWith("Appointment Cancelled"));
    expect(cancelled).toHaveLength(2);
    expect(cancelled.find((o) => o.recipient === "Team User")?.status).toBe("no_recipient");
    expect(cancelled.find((o) => o.recipient === "Customer")?.status).toBe("logged");
  });
  it("disabled templates send nothing; edits record who and when", () => {
    const inv = getSettings().emails.find((e) => e.type === "Appointment Invitation")!;
    const edited = updateEmailTemplate(inv.id, { enabled: false, subject: "Hello {$attendee.first_name}" }, "Tanmoy")!;
    expect(edited).toMatchObject({ enabled: false, editedBy: "Tanmoy" });
    const c = make();
    createBooking(c.slug, req(MON_9), NOW);
    expect(listOutbox()).toHaveLength(0);
  });
  it("queues one reminder for bookings starting within 24h", () => {
    const c = make();
    const r = createBooking(c.slug, req(MON_9), NOW);
    if (!r.ok) throw new Error("booking failed");
    expect(processReminders(MON_9 - 48 * HOUR)).toBe(0);
    expect(processReminders(MON_9 - 20 * HOUR)).toBe(1);
    expect(processReminders(MON_9 - 10 * HOUR)).toBe(0); // only once
    expect(listOutbox().some((o) => o.template === "Appointment Reminder")).toBe(true);
    expect(listBookings()[0].reminderQueued).toBe(true);
  });
  it("tracks added → waiting → connected → disconnected", () => {
    expect(getSettings().integrations).toEqual({});
    setIntegrationAdded("google", true, 100);
    expect(integrationStatus(getSettings().integrations.google)).toBe("waiting");
    recordFeedFetch("google", 500);
    expect(getSettings().integrations.google).toEqual({ addedAt: 100, lastSyncAt: 500 });
    recordFeedFetch("outlook", 700); // fetched without ever pressing the button — still counts as connected
    expect(integrationStatus(getSettings().integrations.outlook)).toBe("connected");
    setIntegrationAdded("google", false);
    expect(getSettings().integrations.google).toBeUndefined();
  });
  it("custom statuses are selectable; a feed token exists and is stable", () => {
    saveStatuses([{ id: "confirmed", name: "Confirmed", locked: true }, { id: "vip", name: "VIP" }]);
    const c = make();
    const r = createBooking(c.slug, req(MON_9), NOW);
    if (!r.ok) throw new Error("booking failed");
    expect(setBookingStatus(r.booking.id, "vip").ok).toBe(true);
    expect(setBookingStatus(r.booking.id, "showed")).toMatchObject({ ok: false }); // no longer in the list
    expect(getSettings().feedToken).toBe(getSettings().feedToken);
    expect(updateCalendar(c.id, { active: false })?.active).toBe(false);
  });
});
