// Calendar Booking — client-safe types, availability / slot maths, e-mail templates, .ics helpers.
// No Node imports: used by the owner screens, the public booking page and the API routes.

import { COMMON_TIMEZONES, TIME_RE, WEEKDAYS, isValidTz, newId, normalizePhone, slugify, zonedTimeToEpoch } from "../webinars/shared";
export { COMMON_TIMEZONES, WEEKDAYS, isValidTz, newId, slugify };

const MIN = 60_000;
const DAY = 86_400_000;

// ─── Types ───────────────────────────────────────────────────────────────────

export type LocationKind = "video" | "phone" | "in_person" | "custom";
export const LOCATIONS: { id: LocationKind; label: string; placeholder: string }[] = [
  { id: "video", label: "Video call", placeholder: "Meeting link (Google Meet, Zoom…)" },
  { id: "phone", label: "Phone call", placeholder: "Phone number you'll call from" },
  { id: "in_person", label: "In person", placeholder: "Address" },
  { id: "custom", label: "Other", placeholder: "Details" },
];

export interface DayHours { enabled: boolean; start: string; end: string }

/** One bookable "event type" (e.g. "30-min intro call"). */
export interface BookingCalendar {
  id: string;
  slug: string;
  title: string;
  description: string;
  durationMin: number;
  location: LocationKind;
  locationDetail: string;
  timezone: string;
  /** Index = weekday, 0 = Sunday. */
  hours: DayHours[];
  bufferBeforeMin: number;
  bufferAfterMin: number;
  /** Earliest bookable time from now. */
  minNoticeHours: number;
  maxDaysAhead: number;
  /** Gap between offered start times. */
  slotIntervalMin: number;
  /** New bookings start as "Pending Approval" until you approve them. */
  requireApproval: boolean;
  active: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface Booking {
  id: string;
  calendarId: string;
  /** Capability token for the attendee's own links (.ics download). */
  token: string;
  name: string;
  email: string;
  phone: string;
  notes: string;
  startAt: number;
  endAt: number;
  /** A status id from CalendarSettings.statuses, or "cancelled". */
  status: string;
  reminderQueued: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface EventStatus { id: string; name: string; locked?: boolean }
export const CANCELLED = "cancelled";
export const DEFAULT_STATUSES: EventStatus[] = [
  { id: "confirmed", name: "Confirmed", locked: true },
  { id: "showed", name: "Showed" },
  { id: "no_show", name: "No-Show" },
  { id: "pending", name: "Pending Approval" },
  { id: "declined", name: "Declined" },
  { id: "approved", name: "Approved" },
];
/** Statuses that free the time slot again. */
export const FREEING = new Set([CANCELLED, "declined"]);

export type SendTo = "Attendee" | "Customer" | "Team User";
export const SEND_TO: SendTo[] = ["Attendee", "Customer", "Team User"];

export interface EmailTemplate {
  id: string;
  type: string;
  subject: string;
  body: string;
  sendTo: SendTo;
  enabled: boolean;
  editedBy: string;
  editedAt: number;
}

/** Calendars that can subscribe to the .ics feed. */
export type CalendarProvider = "google" | "outlook" | "apple";
export const PROVIDERS: CalendarProvider[] = ["google", "outlook", "apple"];

export interface IntegrationState {
  /** The owner pressed "Add to …" (we can't see inside Google / Outlook, so this is only a hint). */
  addedAt: number;
  /** The provider's own servers last fetched the feed — the real proof the calendar is connected. 0 = never. */
  lastSyncAt: number;
}

/** Which calendar service is fetching the feed, from its User-Agent. null = something else (a browser, curl …). */
export function detectProvider(userAgent: string | null | undefined): CalendarProvider | null {
  const ua = userAgent ?? "";
  if (/google/i.test(ua)) return "google";
  if (/microsoft|outlook|office|exchange|msft/i.test(ua)) return "outlook";
  if (/calendaragent|dataaccessd|accountsd|apple|darwin|macos|ios/i.test(ua)) return "apple";
  return null;
}

export type IntegrationStatus = "connected" | "waiting" | "none";
export const integrationStatus = (s: IntegrationState | undefined): IntegrationStatus => (s?.lastSyncAt ? "connected" : s?.addedAt ? "waiting" : "none");

export interface CalendarSettings {
  statuses: EventStatus[];
  /** Where "Team User" notifications go. Empty = they're recorded but have no recipient. */
  teamEmail: string;
  businessName: string;
  /** Secret that protects the .ics feed URL. */
  feedToken: string;
  integrations: Partial<Record<CalendarProvider, IntegrationState>>;
  emails: EmailTemplate[];
}

export interface OutboxItem {
  id: string;
  bookingId: string;
  template: string;
  to: string;
  recipient: SendTo;
  subject: string;
  body: string;
  /**
   * logged        rendered and recorded only (email provider not configured, e.g. local dev)
   * queued        waiting to be sent (retried by the cron tick, up to 3 attempts)
   * sent / failed delivery outcome
   * no_recipient  the template had nobody to send to
   */
  status: "logged" | "queued" | "sent" | "failed" | "no_recipient";
  createdAt: number;
  attempts?: number;
  error?: string;
  sentAt?: number;
}

// ─── Defaults ────────────────────────────────────────────────────────────────

const FOOT = "\n\n— {$business.name}";
const T = (type: string, sendTo: SendTo, subject: string, body: string): Omit<EmailTemplate, "id" | "editedBy" | "editedAt" | "enabled"> => ({ type, sendTo, subject, body: body + FOOT });

export const DEFAULT_EMAIL_TEMPLATES = [
  T("Appointment Updated", "Attendee", "{$meeting.title} has been updated", "Hi {$attendee.first_name},\n\nYour appointment has been updated.\n\nWhen: {$meeting.start_time}\nWhere: {$meeting.location}"),
  T("Appointment Reminder", "Attendee", "{$attendee.first_name}, see you soon — {$meeting.title}", "Hi {$attendee.first_name},\n\nA reminder that your appointment is coming up.\n\nWhen: {$meeting.start_time}\nWhere: {$meeting.location}"),
  T("Pending Approval Appointment", "Team User", "Approval Required for event with {$attendee.name}", "{$attendee.name} ({$attendee.email}) requested {$meeting.title} on {$meeting.start_time}.\n\nOpen Calendar Booking to approve or decline it."),
  T("Appointment Invitation", "Attendee", "Invitation: {$meeting.title} @ {$meeting.start_time}", "Hi {$attendee.first_name},\n\nYour appointment is booked.\n\nWhat: {$meeting.title}\nWhen: {$meeting.start_time}\nWhere: {$meeting.location}"),
  T("Appointment Follow Up", "Customer", "{$contact.first_name}, thank you for meeting with us", "Hi {$contact.first_name},\n\nThank you for taking the time to meet. Reply to this email if you have any questions."),
  T("Appointment Declined Customer", "Customer", "{$contact.first_name}, your meeting request was declined", "Hi {$contact.first_name},\n\nUnfortunately we can't make {$meeting.title} on {$meeting.start_time}. Please pick another time."),
  T("Appointment Cancelled Attendee", "Team User", "{$meeting.title} has been cancelled", "{$attendee.name} ({$attendee.email}) cancelled {$meeting.title} planned for {$meeting.start_time}."),
  T("Appointment Cancelled Customer", "Customer", "{$meeting.title} has been cancelled", "Hi {$contact.first_name},\n\nYour appointment on {$meeting.start_time} has been cancelled."),
] as const;

export const TEMPLATE_VARIABLES = ["{$meeting.title}", "{$meeting.start_time}", "{$meeting.end_time}", "{$meeting.location}", "{$meeting.status}", "{$attendee.name}", "{$attendee.first_name}", "{$attendee.email}", "{$contact.first_name}", "{$business.name}"];

/** The account owner — shown as "Edited By" until someone else edits an email. */
export const OWNER_NAME = "Tanmoy";

export const defaultSettings = (now = Date.now()): CalendarSettings => ({
  statuses: DEFAULT_STATUSES.map((s) => ({ ...s })),
  teamEmail: "",
  businessName: "Cluvex Digital Solutions",
  feedToken: newId("feed") + newId("k"),
  integrations: {},
  emails: DEFAULT_EMAIL_TEMPLATES.map((t) => ({ ...t, id: newId("em"), enabled: true, editedBy: OWNER_NAME, editedAt: now })),
});

export function defaultHours(): DayHours[] {
  return WEEKDAYS.map((_, i) => ({ enabled: i >= 1 && i <= 5, start: "09:00", end: "17:00" }));
}

// ─── Time helpers ────────────────────────────────────────────────────────────

/** "YYYY-MM-DD" of an instant as seen in a time zone. */
export function dateInTz(epoch: number, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(epoch));
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
export function parseDate(s: string): { y: number; m: number; d: number } | null {
  const m = DATE_RE.exec(s);
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d ? { y, m: mo, d } : null;
}

export function formatWhen(epoch: number, tz: string): string {
  return new Intl.DateTimeFormat("en-IN", { timeZone: tz, weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(epoch));
}

export function formatTime(epoch: number, tz: string): string {
  return new Intl.DateTimeFormat("en-IN", { timeZone: tz, hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(epoch));
}

// ─── Availability / slots ────────────────────────────────────────────────────

export interface Busy { start: number; end: number }

/** Start times (epoch ms) that can be booked on `dateStr` (a calendar date in the calendar's own time zone). */
export function slotsForDate(cal: BookingCalendar, dateStr: string, busy: Busy[], now: number): number[] {
  const p = parseDate(dateStr);
  if (!p || !cal.active) return [];
  const day = cal.hours[new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay()];
  if (!day?.enabled || !TIME_RE.test(day.start) || !TIME_RE.test(day.end)) return [];
  const at = (hhmm: string) => zonedTimeToEpoch(p.y, p.m, p.d, Number(hhmm.slice(0, 2)), Number(hhmm.slice(3)), cal.timezone);
  const open = at(day.start), close = at(day.end);
  const dur = cal.durationMin * MIN;
  const earliest = now + cal.minNoticeHours * 60 * MIN;
  const latest = now + cal.maxDaysAhead * DAY;
  const out: number[] = [];
  for (let s = open; s + dur <= close; s += cal.slotIntervalMin * MIN) {
    if (s < earliest || s > latest) continue;
    const from = s - cal.bufferBeforeMin * MIN, to = s + dur + cal.bufferAfterMin * MIN;
    if (busy.some((b) => b.start < to && b.end > from)) continue;
    out.push(s);
  }
  return out;
}

/** For a month ("YYYY-MM"): date → number of open slots. Days with none are omitted. */
export function monthAvailability(cal: BookingCalendar, month: string, busy: Busy[], now: number): Record<string, number> {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) return {};
  const y = Number(m[1]), mo = Number(m[2]);
  const days = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const out: Record<string, number> = {};
  for (let d = 1; d <= days; d++) {
    const ds = `${m[1]}-${m[2]}-${String(d).padStart(2, "0")}`;
    const n = slotsForDate(cal, ds, busy, now).length;
    if (n) out[ds] = n;
  }
  return out;
}

// ─── Templates ───────────────────────────────────────────────────────────────

export function renderTemplate(text: string, vars: Record<string, string>): string {
  return text.replace(/\{\$([a-z_.]+)\}/gi, (whole, key: string) => (key in vars ? vars[key] : whole));
}

export function locationText(cal: Pick<BookingCalendar, "location" | "locationDetail">): string {
  const kind = LOCATIONS.find((l) => l.id === cal.location)?.label ?? "";
  return cal.locationDetail ? `${kind}: ${cal.locationDetail}` : kind;
}

export function bookingVars(cal: BookingCalendar, b: Booking, s: CalendarSettings): Record<string, string> {
  const first = (b.name.trim().split(/\s+/)[0] || "there");
  const status = b.status === CANCELLED ? "Cancelled" : s.statuses.find((x) => x.id === b.status)?.name ?? b.status;
  return {
    "meeting.title": cal.title, "meeting.start_time": formatWhen(b.startAt, cal.timezone), "meeting.end_time": formatWhen(b.endAt, cal.timezone),
    "meeting.location": locationText(cal), "meeting.status": status,
    "attendee.name": b.name, "attendee.first_name": first, "attendee.email": b.email,
    "contact.first_name": first, "business.name": s.businessName,
  };
}

/** Which template types fire for which event. */
export type BookingEvent = "created" | "created_pending" | "approved" | "declined" | "cancelled" | "showed" | "updated" | "reminder";
export const EVENT_TEMPLATES: Record<BookingEvent, string[]> = {
  created: ["Appointment Invitation"],
  created_pending: ["Pending Approval Appointment"],
  approved: ["Appointment Invitation"],
  declined: ["Appointment Declined Customer"],
  cancelled: ["Appointment Cancelled Attendee", "Appointment Cancelled Customer"],
  showed: ["Appointment Follow Up"],
  updated: ["Appointment Updated"],
  reminder: ["Appointment Reminder"],
};

// ─── .ics ────────────────────────────────────────────────────────────────────

const icsDate = (t: number) => new Date(t).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const icsText = (s: string) => s.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/[,;]/g, (c) => `\\${c}`);

export function icsEvent(cal: BookingCalendar, b: Booking, status = "CONFIRMED"): string {
  return [
    "BEGIN:VEVENT", `UID:${b.id}@cluvex`, `DTSTAMP:${icsDate(Date.now())}`, `DTSTART:${icsDate(b.startAt)}`, `DTEND:${icsDate(b.endAt)}`,
    `SUMMARY:${icsText(`${cal.title} — ${b.name}`)}`, `LOCATION:${icsText(locationText(cal))}`,
    `DESCRIPTION:${icsText([b.notes, b.email, b.phone].filter(Boolean).join("\n"))}`, `STATUS:${status}`, "END:VEVENT",
  ].join("\r\n");
}

export function icsCalendar(name: string, events: string[]): string {
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Cluvex//Calendar Booking//EN", "CALSCALE:GREGORIAN", `X-WR-CALNAME:${icsText(name)}`, ...events, "END:VCALENDAR"].join("\r\n");
}

export function googleCalendarUrl(cal: BookingCalendar, b: Booking): string {
  const q = new URLSearchParams({ action: "TEMPLATE", text: cal.title, dates: `${icsDate(b.startAt)}/${icsDate(b.endAt)}`, details: cal.description, location: locationText(cal) });
  return `https://calendar.google.com/calendar/render?${q}`;
}

// ─── Sanitisers ──────────────────────────────────────────────────────────────

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : undefined);
const int = (v: unknown, min: number, max: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : undefined);
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function sanitizeCalendarPatch(input: unknown): { patch: Partial<BookingCalendar>; error?: string } {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const p: Partial<BookingCalendar> = {};
  const title = str(o.title, 120);
  if (title !== undefined) { if (!title) return { patch: p, error: "Give the event a title." }; p.title = title; }
  const desc = str(o.description, 1000); if (desc !== undefined) p.description = desc;
  const dur = int(o.durationMin, 5, 480); if (dur !== undefined) p.durationMin = dur;
  if (LOCATIONS.some((l) => l.id === o.location)) p.location = o.location as LocationKind;
  const det = str(o.locationDetail, 300); if (det !== undefined) p.locationDetail = det;
  if (o.timezone !== undefined) { if (!isValidTz(o.timezone)) return { patch: p, error: "Unknown time zone." }; p.timezone = o.timezone; }
  if (Array.isArray(o.hours)) {
    if (o.hours.length !== 7) return { patch: p, error: "Set hours for all 7 days." };
    const hours: DayHours[] = [];
    for (const h of o.hours as Record<string, unknown>[]) {
      const enabled = h?.enabled === true;
      const start = typeof h?.start === "string" ? h.start : "09:00", end = typeof h?.end === "string" ? h.end : "17:00";
      if (!TIME_RE.test(start) || !TIME_RE.test(end)) return { patch: p, error: "Times must look like 09:00." };
      if (enabled && end <= start) return { patch: p, error: "Each open day must end after it starts." };
      hours.push({ enabled, start, end });
    }
    p.hours = hours;
  }
  const bb = int(o.bufferBeforeMin, 0, 240); if (bb !== undefined) p.bufferBeforeMin = bb;
  const ba = int(o.bufferAfterMin, 0, 240); if (ba !== undefined) p.bufferAfterMin = ba;
  const mn = int(o.minNoticeHours, 0, 24 * 60); if (mn !== undefined) p.minNoticeHours = mn;
  const md = int(o.maxDaysAhead, 1, 365); if (md !== undefined) p.maxDaysAhead = md;
  const si = int(o.slotIntervalMin, 5, 240); if (si !== undefined) p.slotIntervalMin = si;
  if (typeof o.requireApproval === "boolean") p.requireApproval = o.requireApproval;
  if (typeof o.active === "boolean") p.active = o.active;
  if (typeof o.slug === "string") { const s = slugify(o.slug); if (s) p.slug = s; }
  return { patch: p };
}

export function blankCalendar(): Omit<BookingCalendar, "id" | "slug" | "createdAt" | "updatedAt"> {
  return { title: "", description: "", durationMin: 30, location: "video", locationDetail: "", timezone: "Asia/Kolkata", hours: defaultHours(), bufferBeforeMin: 0, bufferAfterMin: 0, minNoticeHours: 4, maxDaysAhead: 60, slotIntervalMin: 30, requireApproval: false, active: true };
}

/** Event-status list from Settings → Global Settings. "Confirmed" is always first and locked. */
export function sanitizeStatuses(input: unknown): { statuses?: EventStatus[]; error?: string } {
  if (!Array.isArray(input)) return { error: "Send a list of statuses." };
  const out: EventStatus[] = [{ ...DEFAULT_STATUSES[0] }];
  const names = new Set(["confirmed", "cancelled"]);
  for (const raw of input.slice(0, 30)) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    if (r.id === "confirmed") continue;
    const name = str(r.name, 40);
    if (!name) return { error: "Status names can't be empty." };
    if (names.has(name.toLowerCase())) return { error: `“${name}” is used twice (Confirmed and Cancelled are built in).` };
    names.add(name.toLowerCase());
    const id = typeof r.id === "string" && /^[a-z0-9_]{1,40}$/.test(r.id) ? r.id : newId("st");
    out.push({ id, name });
  }
  return { statuses: out };
}

export function sanitizeEmailPatch(input: unknown): { patch: Partial<Pick<EmailTemplate, "subject" | "body" | "sendTo" | "enabled">>; error?: string } {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const p: Partial<Pick<EmailTemplate, "subject" | "body" | "sendTo" | "enabled">> = {};
  const subject = str(o.subject, 200);
  if (subject !== undefined) { if (!subject) return { patch: p, error: "The subject can't be empty." }; p.subject = subject; }
  const body = typeof o.body === "string" ? o.body.slice(0, 5000) : undefined;
  if (body !== undefined) { if (!body.trim()) return { patch: p, error: "The message can't be empty." }; p.body = body; }
  if (SEND_TO.includes(o.sendTo as SendTo)) p.sendTo = o.sendTo as SendTo;
  if (typeof o.enabled === "boolean") p.enabled = o.enabled;
  return { patch: p };
}

export function sanitizeSettingsPatch(input: unknown): { patch: Partial<Pick<CalendarSettings, "teamEmail" | "businessName">>; error?: string } {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const p: Partial<Pick<CalendarSettings, "teamEmail" | "businessName">> = {};
  const te = str(o.teamEmail, 200);
  if (te !== undefined) { if (te && !EMAIL_RE.test(te)) return { patch: p, error: "Enter a valid team email address." }; p.teamEmail = te; }
  const bn = str(o.businessName, 80); if (bn) p.businessName = bn;
  return { patch: p };
}

export interface BookingRequest { name: string; email: string; phone: string; notes: string; startAt: number }
export function sanitizeBookingRequest(input: unknown): { value?: BookingRequest; error?: string } {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const name = str(o.name, 80) ?? "", email = str(o.email, 200) ?? "";
  if (!name) return { error: "Please enter your name." };
  if (!EMAIL_RE.test(email)) return { error: "Please enter a valid email." };
  const rawPhone = str(o.phone, 40) ?? "";
  const phone = rawPhone ? normalizePhone(rawPhone) : "";
  if (rawPhone && !phone) return { error: "Please enter a valid phone number." };
  const startAt = typeof o.startAt === "number" && Number.isFinite(o.startAt) ? Math.round(o.startAt) : NaN;
  if (!Number.isFinite(startAt)) return { error: "Pick a time first." };
  return { value: { name, email, phone: phone ?? "", notes: str(o.notes, 1000) ?? "", startAt } };
}

export type PublicCalendar = Pick<BookingCalendar, "slug" | "title" | "description" | "durationMin" | "location" | "locationDetail" | "timezone" | "requireApproval" | "maxDaysAhead">;
export const toPublicCalendar = (c: BookingCalendar): PublicCalendar => ({ slug: c.slug, title: c.title, description: c.description, durationMin: c.durationMin, location: c.location, locationDetail: c.locationDetail, timezone: c.timezone, requireApproval: c.requireApproval, maxDaysAhead: c.maxDaysAhead });
