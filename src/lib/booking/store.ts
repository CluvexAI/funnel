// Calendar Booking — file-backed persistence (.data/booking-store.json, override with BOOKING_STORE_PATH).

import { emitAgentEvent } from "@/lib/agents/proactivity/events";
import { currentWorkspace } from "@/lib/workspace-context";
import { ambientDoc, collectElsewhere } from "@/lib/workspace-context";
import { emailConfigured, MAX_EMAIL_ATTEMPTS, sendEmail, type EmailSender } from "@/lib/mail/send";
import {
  CANCELLED, DEFAULT_EMAIL_TEMPLATES, OWNER_NAME, EVENT_TEMPLATES, FREEING, bookingVars, dateInTz, defaultSettings, newId, renderTemplate, slugify, slotsForDate,
  type Booking, type BookingCalendar, type BookingEvent, type CalendarProvider, type BookingRequest, type Busy, type CalendarSettings, type EmailTemplate, type EventStatus, type OutboxItem,
} from "./shared";

interface BookingDb { version: 1; calendars: BookingCalendar[]; bookings: Booking[]; settings: CalendarSettings; outbox: OutboxItem[] }

const io = ambientDoc("booking", "BOOKING_STORE_PATH", "booking-store.json");
const emptyDb = (): BookingDb => ({ version: 1, calendars: [], bookings: [], settings: defaultSettings(), outbox: [] });

function normalizeSettings(raw: Partial<CalendarSettings> | undefined): CalendarSettings {
  const d = defaultSettings();
  const s: CalendarSettings = {
    statuses: Array.isArray(raw?.statuses) && raw!.statuses.length ? raw!.statuses : d.statuses,
    teamEmail: raw?.teamEmail ?? "", businessName: raw?.businessName || d.businessName,
    feedToken: raw?.feedToken || d.feedToken,
    integrations: raw?.integrations && typeof raw.integrations === "object" ? raw.integrations : {},
    emails: (Array.isArray(raw?.emails) ? raw!.emails : d.emails).map((e) => (e.editedBy === "System" ? { ...e, editedBy: OWNER_NAME } : e)),
  };
  if (s.statuses[0]?.id !== "confirmed") s.statuses = [{ id: "confirmed", name: "Confirmed", locked: true }, ...s.statuses.filter((x) => x.id !== "confirmed")];
  // Make sure every built-in template exists (new ones added in later versions appear automatically).
  for (const t of DEFAULT_EMAIL_TEMPLATES) {
    if (!s.emails.some((e) => e.type === t.type)) s.emails.push({ ...t, id: newId("em"), enabled: true, editedBy: OWNER_NAME, editedAt: Date.now() });
  }
  return s;
}

function read(): BookingDb {
  try {
    const raw = io.read();
    if (raw == null) return emptyDb();
    const p = raw as Partial<BookingDb>;
    return {
      version: 1,
      calendars: Array.isArray(p.calendars) ? p.calendars : [],
      bookings: Array.isArray(p.bookings) ? p.bookings : [],
      settings: normalizeSettings(p.settings),
      outbox: Array.isArray(p.outbox) ? p.outbox : [],
    };
  } catch { return emptyDb(); }
}

function write(db: BookingDb): void {
  io.write(db);
}

/** A fresh install has no file yet: the generated feed token must be stable, so the first read persists it. */
function load(): BookingDb {
  const db = read();
  if (!(io.read() != null)) write(db);
  return db;
}

function mutate<T>(fn: (db: BookingDb) => T): T {
  const db = load();
  const before = JSON.stringify(db);
  const r = fn(db);
  if (JSON.stringify(db) !== before) write(db); // no-op writes would make dev recompile in a loop
  return r;
}

// ─── Settings ────────────────────────────────────────────────────────────────

export const getSettings = (): CalendarSettings => load().settings;

export function saveStatuses(statuses: EventStatus[]): CalendarSettings {
  return mutate((db) => { db.settings.statuses = statuses; return db.settings; });
}

export function patchSettings(patch: Partial<Pick<CalendarSettings, "teamEmail" | "businessName">>): CalendarSettings {
  return mutate((db) => { Object.assign(db.settings, patch); return db.settings; });
}

/** The owner pressed "Add to …" (or "Disconnect"). Disconnecting forgets the sync history too. */
export function setIntegrationAdded(p: CalendarProvider, added: boolean, now = Date.now()): CalendarSettings {
  return mutate((db) => {
    if (added) db.settings.integrations[p] = { addedAt: db.settings.integrations[p]?.addedAt || now, lastSyncAt: db.settings.integrations[p]?.lastSyncAt || 0 };
    else delete db.settings.integrations[p];
    return db.settings;
  });
}

/** The provider's servers just fetched the feed: that is the proof it is connected. */
export function recordFeedFetch(p: CalendarProvider, now = Date.now()): void {
  mutate((db) => { db.settings.integrations[p] = { addedAt: db.settings.integrations[p]?.addedAt || now, lastSyncAt: now }; });
}

export function updateEmailTemplate(id: string, patch: Partial<Pick<EmailTemplate, "subject" | "body" | "sendTo" | "enabled">>, editor: string): EmailTemplate | null {
  return mutate((db) => {
    const t = db.settings.emails.find((e) => e.id === id);
    if (!t) return null;
    Object.assign(t, patch, { editedBy: editor, editedAt: Date.now() });
    return { ...t };
  });
}

export function resetEmailTemplate(id: string, editor: string): EmailTemplate | null {
  return mutate((db) => {
    const t = db.settings.emails.find((e) => e.id === id);
    const d = DEFAULT_EMAIL_TEMPLATES.find((x) => x.type === t?.type);
    if (!t || !d) return null;
    Object.assign(t, { subject: d.subject, body: d.body, sendTo: d.sendTo, editedBy: editor, editedAt: Date.now() });
    return { ...t };
  });
}

// ─── Calendars (event types) ─────────────────────────────────────────────────

const uniqueSlug = (db: BookingDb, wanted: string, selfId?: string): string => {
  const taken = new Set([...db.calendars.filter((c) => c.id !== selfId).map((c) => c.slug), ...collectElsewhere(() => load().calendars.map((c) => c.slug))]);
  const base = slugify(wanted) || "book";
  if (!taken.has(base)) return base;
  let i = 2;
  while (taken.has(`${base}-${i}`)) i++;
  return `${base}-${i}`;
};

export const listCalendars = (): BookingCalendar[] => load().calendars.slice().sort((a, b) => b.createdAt - a.createdAt);
export const getCalendar = (id: string): BookingCalendar | null => load().calendars.find((c) => c.id === id) ?? null;
export const getCalendarBySlug = (slug: string): BookingCalendar | null => load().calendars.find((c) => c.slug === slug) ?? null;

export function createCalendar(input: Omit<BookingCalendar, "id" | "slug" | "createdAt" | "updatedAt"> & { slug?: string }): BookingCalendar {
  return mutate((db) => {
    const now = Date.now();
    const { slug, ...rest } = input;
    const c: BookingCalendar = { ...rest, id: newId("cal"), slug: uniqueSlug(db, slug || rest.title), createdAt: now, updatedAt: now };
    db.calendars.push(c);
    return { ...c };
  });
}

export function updateCalendar(id: string, patch: Partial<BookingCalendar>): BookingCalendar | null {
  return mutate((db) => {
    const c = db.calendars.find((x) => x.id === id);
    if (!c) return null;
    const { slug, ...rest } = patch;
    Object.assign(c, rest);
    if (slug) c.slug = uniqueSlug(db, slug, id);
    c.updatedAt = Date.now();
    return { ...c };
  });
}

export function deleteCalendar(id: string): boolean {
  return mutate((db) => {
    const n = db.calendars.length;
    db.calendars = db.calendars.filter((c) => c.id !== id);
    db.bookings = db.bookings.filter((b) => b.calendarId !== id);
    return db.calendars.length < n;
  });
}

// ─── Notifications (recorded in the outbox) ──────────────────────────────────

function queueEmails(db: BookingDb, event: BookingEvent, b: Booking): void {
  const cal = db.calendars.find((c) => c.id === b.calendarId);
  if (!cal) return;
  const vars = bookingVars(cal, b, db.settings);
  for (const type of EVENT_TEMPLATES[event]) {
    const t = db.settings.emails.find((e) => e.type === type);
    if (!t || !t.enabled) continue;
    const to = t.sendTo === "Team User" ? db.settings.teamEmail : b.email;
    db.outbox.push({ id: newId("out"), bookingId: b.id, template: t.type, to, recipient: t.sendTo, subject: renderTemplate(t.subject, vars), body: renderTemplate(t.body, vars), status: to ? (emailConfigured() ? "queued" : "logged") : "no_recipient", createdAt: Date.now() });
  }
  if (db.outbox.length > 500) db.outbox.splice(0, db.outbox.length - 500);
}

export const listOutbox = (limit = 100): OutboxItem[] => load().outbox.slice().sort((a, b) => b.createdAt - a.createdAt).slice(0, limit);

const sending = ((globalThis as { __bookingSending?: Set<string> }).__bookingSending ??= new Set<string>());

/**
 * Sends queued booking emails through InsForge. Each item is claimed in-process before the (slow) send so
 * overlapping runs never double-send; a failure leaves it queued for the next tick until MAX attempts.
 */
export async function flushBookingOutbox(send: EmailSender = sendEmail): Promise<{ sent: number; failed: number }> {
  const todo = load().outbox.filter((o) => o.status === "queued" && !sending.has(o.id)).map((o) => ({ id: o.id, to: o.to, subject: o.subject, body: o.body }));
  for (const t of todo) sending.add(t.id);
  const results: { id: string; ok: boolean; error?: string }[] = [];
  try {
    for (const t of todo) {
      const r = await send({ to: t.to, subject: t.subject, text: t.body });
      results.push({ id: t.id, ok: r.ok, error: r.ok ? undefined : r.error });
    }
  } finally {
    if (results.length) {
      mutate((db) => {
        for (const r of results) {
          const o = db.outbox.find((x) => x.id === r.id);
          if (!o) continue;
          o.attempts = (o.attempts ?? 0) + 1;
          if (r.ok) { o.status = "sent"; o.sentAt = Date.now(); delete o.error; }
          else { o.error = r.error; if (o.attempts >= MAX_EMAIL_ATTEMPTS) o.status = "failed"; }
        }
      });
    }
    for (const t of todo) sending.delete(t.id);
  }
  return { sent: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length };
}

/** Queues a reminder for confirmed bookings starting within `hours`. Called lazily (no background scheduler). */
export function processReminders(now = Date.now(), hours = 24): number {
  return mutate((db) => {
    let n = 0;
    for (const b of db.bookings) {
      if (b.reminderQueued || FREEING.has(b.status) || b.status === "pending" || b.status === "showed" || b.status === "no_show") continue;
      if (b.startAt > now && b.startAt - now <= hours * 3_600_000) { b.reminderQueued = true; queueEmails(db, "reminder", b); n++; }
    }
    return n;
  });
}

// ─── Bookings ────────────────────────────────────────────────────────────────

const busyOf = (db: BookingDb, ignoreId?: string): Busy[] => db.bookings.filter((b) => b.id !== ignoreId && !FREEING.has(b.status)).map((b) => ({ start: b.startAt, end: b.endAt }));

/** Everything already taken (any event type — you can't be in two places at once). */
export const busyTimes = (): Busy[] => busyOf(load());

export type CreateResult = { ok: true; booking: Booking; calendar: BookingCalendar } | { ok: false; error: string; status: number };

export function createBooking(slug: string, req: BookingRequest, now = Date.now()): CreateResult {
  const made = mutate((db): CreateResult => {
    const cal = db.calendars.find((c) => c.slug === slug);
    if (!cal || !cal.active) return { ok: false, error: "This booking page isn't available.", status: 404 };
    // The requested start must be one of the genuinely open slots — checked together with the write, so two people can't take the same time.
    const open = slotsForDate(cal, dateInTz(req.startAt, cal.timezone), busyOf(db), now);
    if (!open.includes(req.startAt)) return { ok: false, error: "Sorry, that time was just taken. Please pick another.", status: 409 };
    const pending = cal.requireApproval;
    const b: Booking = {
      id: newId("bk"), calendarId: cal.id, token: newId("t") + newId("k"), name: req.name, email: req.email, phone: req.phone, notes: req.notes,
      startAt: req.startAt, endAt: req.startAt + cal.durationMin * 60_000, status: pending ? "pending" : "confirmed", reminderQueued: false, createdAt: now, updatedAt: now,
    };
    db.bookings.push(b);
    queueEmails(db, pending ? "created_pending" : "created", b);
    return { ok: true, booking: { ...b }, calendar: { ...cal } };
  });
  if (made.ok) emitAgentEvent("booking.created", { calendar: made.calendar.title, startAt: made.booking.startAt, status: made.booking.status }, currentWorkspace(), now);
  return made;
}

export const getBooking = (id: string): Booking | null => load().bookings.find((b) => b.id === id) ?? null;
export const getBookingByToken = (token: string): Booking | null => (token ? load().bookings.find((b) => b.token === token) ?? null : null);

export function listBookings(): Booking[] { return load().bookings.slice().sort((a, b) => b.startAt - a.startAt); }

export type StatusResult = { ok: true; booking: Booking } | { ok: false; error: string; status: number };

export function setBookingStatus(id: string, status: string, now = Date.now()): StatusResult {
  return mutate((db): StatusResult => {
    const b = db.bookings.find((x) => x.id === id);
    if (!b) return { ok: false, error: "Booking not found.", status: 404 };
    if (status !== CANCELLED && !db.settings.statuses.some((s) => s.id === status)) return { ok: false, error: "Unknown status.", status: 400 };
    if (b.status === status) return { ok: true, booking: { ...b } };
    // Re-opening a declined / cancelled booking takes its slot back — make sure nobody else has it now.
    if (FREEING.has(b.status) && !FREEING.has(status) && busyOf(db, b.id).some((x) => x.start < b.endAt && x.end > b.startAt)) {
      return { ok: false, error: "That time has since been booked by someone else.", status: 409 };
    }
    b.status = status; b.updatedAt = now;
    const event: BookingEvent | null = status === CANCELLED ? "cancelled" : status === "declined" ? "declined" : status === "approved" ? "approved" : status === "showed" ? "showed" : null;
    if (event) queueEmails(db, event, b);
    return { ok: true, booking: { ...b } };
  });
}

export function deleteBooking(id: string): boolean {
  return mutate((db) => { const n = db.bookings.length; db.bookings = db.bookings.filter((b) => b.id !== id); return db.bookings.length < n; });
}

export function bookingStats(now = Date.now()): { upcoming: number; pending: number; total: number } {
  const bs = load().bookings;
  return { upcoming: bs.filter((b) => b.startAt > now && !FREEING.has(b.status) && b.status !== "pending").length, pending: bs.filter((b) => b.status === "pending").length, total: bs.length };
}
