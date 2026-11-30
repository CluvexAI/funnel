// Evergreen Webinars — client-safe shared types, themes and timeline helpers.
// No Node imports here: used by the editor, the public room and the API routes.

export interface ScriptedMessage {
  id: string;
  /** Seconds into the session at which the message appears. */
  atSec: number;
  name: string;
  text: string;
}

export interface TimedOffer {
  enabled: boolean;
  atSec: number;
  durationSec: number;
  headline: string;
  description: string;
  buttonLabel: string;
  buttonUrl: string;
}

export type ScheduleMode = "instant" | "fixed";

/**
 * The live broadcast clock (countdown mode). Set when the owner clicks Go live: everyone sees
 * the same moment of the video. `startAt` is the shared start; pausing freezes the clock.
 */
export interface Broadcast {
  /** Epoch ms the webinar starts (Go live + "Starts in" minutes). */
  startAt: number;
  /** Epoch ms the owner paused, or null while running. */
  pausedAt: number | null;
  /** Total ms spent paused since the start (excludes the current pause). */
  pausedMs: number;
}

export type BroadcastAction = "go_live" | "pause" | "resume" | "end";

export type ThemeId =
  | "midnight" | "aurora" | "ember" | "daylight" | "blush"
  | "meadow" | "notebook" | "ocean" | "graphite" | "lavender";

export interface Webinar {
  id: string;
  slug: string;
  title: string;
  youtubeUrl: string;
  presenterName: string;
  presenterTitle: string;
  theme: ThemeId;
  /**
   * "instant" (default): each visitor's session starts `startsInMin` minutes after they open the link.
   * "fixed": sessions start at the scheduled times below (same moment for everyone, in `scheduleTz`).
   */
  scheduleMode?: ScheduleMode;
  /** Fixed mode: daily start times, 24-hour "HH:MM" in `scheduleTz`. */
  scheduleTimes?: string[];
  /** Fixed mode: days the sessions run, 0 = Sunday … 6 = Saturday (empty/absent = every day). */
  scheduleDays?: number[];
  /** Fixed mode: IANA time zone the times are in, e.g. "Asia/Kolkata". */
  scheduleTz?: string;
  /** Countdown mode: minutes after "Go live" that the webinar starts, for everyone at once. */
  startsInMin: number;
  /** The shared live clock while the webinar is live/paused (countdown mode). */
  broadcast?: Broadcast;
  /** Video length in seconds — marks when a session ends. 0 = unknown. */
  videoLengthSec: number;
  baseViewers: number;
  requireRegistration: boolean;
  /** With registration on: also ask for a (required) phone number on the sign-up form. */
  collectPhone?: boolean;
  /** Minutes a visitor is blocked from re-watching after finishing. 0 = replay allowed. */
  rewatchBlockMin: number;
  scriptedChat: ScriptedMessage[];
  offer: TimedOffer;
  status: "draft" | "live";
  createdAt: number;
  updatedAt: number;
}

/** Public (visitor-safe) view of a webinar. */
export type PublicWebinar = Omit<Webinar, "createdAt" | "updatedAt">;

export interface Registration {
  id: string;
  webinarId: string;
  name: string;
  email: string;
  /** Phone number, when the webinar collects it. */
  phone?: string;
  /** The visitor session this registration came from — links it to join/complete events. */
  sessionId?: string;
  createdAt: number;
}

/** A registration plus how far the person got (for the Analytics attendee list). */
export interface Attendee extends Registration {
  joined: boolean;
  completed: boolean;
}

export type WebinarEventType = "view" | "register" | "join" | "complete" | "offer_view" | "offer_click" | "chat";

export interface WebinarEvent {
  id: string;
  webinarId: string;
  type: WebinarEventType;
  sessionId: string;
  name?: string;
  text?: string;
  at: number;
}

export interface WebinarStats {
  views: number;
  registrations: number;
  joins: number;
  completions: number;
  offerViews: number;
  offerClicks: number;
  chatMessages: number;
}

// ─── Themes ──────────────────────────────────────────────────────────────────

export interface WebinarTheme {
  id: ThemeId;
  name: string;
  mode: "Dark" | "Light";
  blurb: string;
  bg: string;
  panel: string;
  panel2: string;
  border: string;
  text: string;
  muted: string;
  accent: string;
  accentText: string;
  /** Soft background used in the theme thumbnail & offer card. */
  tint: string;
  gradient: string;
}

export const THEMES: WebinarTheme[] = [
  { id: "midnight", name: "Midnight", mode: "Dark", blurb: "Deep indigo, premium & focused", bg: "#0a0b1e", panel: "#10122b", panel2: "#161938", border: "rgba(120,130,255,.16)", text: "#f1f2ff", muted: "#8f94c4", accent: "#6366f1", accentText: "#fff", tint: "#1b1f4d", gradient: "linear-gradient(160deg,#0d1030,#080918)" },
  { id: "aurora", name: "Aurora", mode: "Dark", blurb: "Violet glow, dreamy & modern", bg: "#14061f", panel: "#1d0b2e", panel2: "#27103d", border: "rgba(200,120,255,.18)", text: "#fbf0ff", muted: "#b48ccf", accent: "#d946ef", accentText: "#fff", tint: "#3a1457", gradient: "linear-gradient(160deg,#2a0f40,#12051c)" },
  { id: "ember", name: "Ember", mode: "Dark", blurb: "Charcoal & amber, high-energy", bg: "#150d06", panel: "#201408", panel2: "#2b1a0a", border: "rgba(255,170,60,.18)", text: "#fff4e6", muted: "#c09a6b", accent: "#f59e0b", accentText: "#1a1000", tint: "#4a2a08", gradient: "linear-gradient(160deg,#2b1807,#120a04)" },
  { id: "daylight", name: "Daylight", mode: "Light", blurb: "Clean white & sky blue", bg: "#f4f8ff", panel: "#ffffff", panel2: "#eef4ff", border: "rgba(30,64,175,.12)", text: "#0f1c3d", muted: "#5b6b92", accent: "#2563eb", accentText: "#fff", tint: "#dbeafe", gradient: "linear-gradient(160deg,#ffffff,#e8f0ff)" },
  { id: "blush", name: "Blush", mode: "Light", blurb: "Warm cream, rose & gold", bg: "#fff6f3", panel: "#fffdfb", panel2: "#ffece8", border: "rgba(190,80,90,.16)", text: "#3b1f24", muted: "#9a6a70", accent: "#e11d48", accentText: "#fff", tint: "#fecdd3", gradient: "linear-gradient(160deg,#fffaf7,#ffe7e1)" },
  { id: "meadow", name: "Meadow", mode: "Light", blurb: "Soft light, fresh emerald", bg: "#f1fbf6", panel: "#ffffff", panel2: "#e4f8ee", border: "rgba(5,120,80,.15)", text: "#0c2e22", muted: "#4f7f6c", accent: "#10b981", accentText: "#022c1e", tint: "#bbf7d0", gradient: "linear-gradient(160deg,#ffffff,#dcf6e8)" },
  { id: "notebook", name: "Notebook", mode: "Light", blurb: "Cream grid paper, lime highlighter", bg: "#faf8ee", panel: "#fffef7", panel2: "#f3f0dc", border: "rgba(90,90,40,.2)", text: "#26260f", muted: "#76764a", accent: "#a3e635", accentText: "#1c2a00", tint: "#ecfccb", gradient: "linear-gradient(160deg,#fffef7,#f1eed6)" },
  { id: "ocean", name: "Ocean", mode: "Dark", blurb: "Deep teal, calm & trustworthy", bg: "#041820", panel: "#082530", panel2: "#0c3140", border: "rgba(80,200,220,.18)", text: "#e8fbff", muted: "#7fb4c2", accent: "#06b6d4", accentText: "#022029", tint: "#0b4455", gradient: "linear-gradient(160deg,#0a2e3b,#04141b)" },
  { id: "graphite", name: "Graphite", mode: "Dark", blurb: "Neutral charcoal, minimal", bg: "#0e0f11", panel: "#17181b", panel2: "#1f2124", border: "rgba(255,255,255,.1)", text: "#f4f4f5", muted: "#9a9ca3", accent: "#e4e4e7", accentText: "#111", tint: "#2a2c30", gradient: "linear-gradient(160deg,#1c1d20,#0b0b0d)" },
  { id: "lavender", name: "Lavender", mode: "Light", blurb: "Soft lilac, friendly & calm", bg: "#f7f3ff", panel: "#ffffff", panel2: "#efe8ff", border: "rgba(110,70,200,.14)", text: "#2a1b4d", muted: "#7b6aa6", accent: "#8b5cf6", accentText: "#fff", tint: "#ddd0ff", gradient: "linear-gradient(160deg,#ffffff,#ece4ff)" },
];

export function themeById(id: string | undefined): WebinarTheme {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}

// ─── Defaults & helpers ──────────────────────────────────────────────────────

export const REWATCH_PRESETS: { label: string; minutes: number }[] = [
  { label: "Off", minutes: 0 },
  { label: "30 min", minutes: 30 },
  { label: "1 hour", minutes: 60 },
  { label: "6 hours", minutes: 360 },
  { label: "24 hours", minutes: 1440 },
  { label: "3 days", minutes: 4320 },
  { label: "7 days", minutes: 10080 },
];

export function defaultOffer(): TimedOffer {
  return {
    enabled: false,
    atSec: 60,
    durationSec: 120,
    headline: "Special offer — today only",
    description: "Join now and get a bonus reserved for live attendees.",
    buttonLabel: "Claim offer",
    buttonUrl: "",
  };
}

export function randomSlug(): string {
  return `new-webinar-${Math.floor(10 + Math.random() * 90)}`;
}

export function slugify(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/** Extracts the 11-char video id from any standard YouTube URL. */
export function parseYouTubeId(url: string): string | null {
  const s = (url ?? "").trim();
  if (!s) return null;
  const m =
    s.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/|v\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/) ??
    (/^[A-Za-z0-9_-]{11}$/.test(s) ? [s, s] : null);
  return m ? m[1] : null;
}

/** "mm:ss" or "h:mm:ss" (or bare minutes) → seconds. Returns null when invalid. */
export function parseDuration(raw: string): number | null {
  const s = (raw ?? "").trim();
  if (!s) return null;
  if (/^\d+$/.test(s)) return Number(s) * 60; // bare number = minutes
  const parts = s.split(":");
  if (parts.length < 2 || parts.length > 3 || parts.some((p) => !/^\d+$/.test(p))) return null;
  const nums = parts.map(Number);
  if (nums.slice(1).some((n) => n > 59)) return null;
  return nums.reduce((acc, n) => acc * 60 + n, 0);
}

export function formatDuration(totalSec: number): string {
  const t = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  if (h >= 24) return `${Math.floor(h / 24)}d ${h % 24}h ${String(m).padStart(2, "0")}m`;
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
    : `${m}:${String(s).padStart(2, "0")}`;
}

export function formatCountdown(sec: number): string {
  const t = Math.max(0, Math.ceil(sec));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  if (h >= 24) return `${Math.floor(h / 24)}d ${h % 24}h ${String(m).padStart(2, "0")}m`;
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
    : `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

// ─── Live broadcast clock (countdown mode) ───────────────────────────────────

export function startBroadcast(startsInMin: number, now: number): Broadcast {
  return { startAt: now + Math.max(0, startsInMin) * 60_000, pausedAt: null, pausedMs: 0 };
}

/** Freeze the clock. No-op if already paused. */
export function pauseBroadcast(b: Broadcast, now: number): Broadcast {
  return b.pausedAt === null ? { ...b, pausedAt: now } : b;
}

/** Continue from where it froze. Pausing during the countdown pushes the start back by the pause. */
export function resumeBroadcast(b: Broadcast, now: number): Broadcast {
  if (b.pausedAt === null) return b;
  const held = Math.max(0, now - b.pausedAt);
  return b.pausedAt < b.startAt
    ? { startAt: b.startAt + held, pausedAt: null, pausedMs: b.pausedMs }
    : { startAt: b.startAt, pausedAt: null, pausedMs: b.pausedMs + held };
}

/** Seconds into the webinar at `now` (server-synced). Negative = still counting down. */
export function broadcastElapsed(b: Broadcast, now: number): number {
  return ((b.pausedAt ?? now) - b.startAt - b.pausedMs) / 1000;
}

// ─── Scheduling (fixed-time sessions) ────────────────────────────────────────

export const COMMON_TIMEZONES = [
  "Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Asia/Tokyo", "Australia/Sydney", "Europe/London", "Europe/Berlin",
  "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "UTC",
];
export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isValidTz(tz: unknown): tz is string {
  if (typeof tz !== "string" || tz.length === 0 || tz.length > 64) return false;
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; }
}

/** Wall-clock fields of an instant, as seen in `tz`. */
function zonedParts(epoch: number, tz: string): { y: number; m: number; d: number; hh: number; mm: number } {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }).formatToParts(new Date(epoch));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { y: get("year"), m: get("month"), d: get("day"), hh: get("hour") % 24, mm: get("minute") };
}

/** The instant at which the wall clock in `tz` reads y-m-d hh:mm (DST-safe). */
export function zonedTimeToEpoch(y: number, m: number, d: number, hh: number, mm: number, tz: string): number {
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const offsetAt = (t: number) => { const z = zonedParts(t, tz); return Date.UTC(z.y, z.m - 1, z.d, z.hh, z.mm) - t; };
  let t = guess - offsetAt(guess);
  t = guess - offsetAt(t); // second pass settles across a DST change
  return t;
}

/** Every session start in a window around `now` (yesterday … next 8 days), ascending. */
export function scheduledSlots(w: Pick<Webinar, "scheduleTimes" | "scheduleDays" | "scheduleTz">, now: number): number[] {
  const tz = isValidTz(w.scheduleTz) ? w.scheduleTz : "UTC";
  const times = (w.scheduleTimes ?? []).filter((t) => TIME_RE.test(t));
  if (times.length === 0) return [];
  const days = new Set((w.scheduleDays ?? []).length > 0 ? w.scheduleDays : [0, 1, 2, 3, 4, 5, 6]);
  const today = zonedParts(now, tz);
  const out: number[] = [];
  for (let off = -1; off <= 8; off++) {
    const civil = new Date(Date.UTC(today.y, today.m - 1, today.d + off));
    if (!days.has(civil.getUTCDay())) continue;
    for (const t of times) {
      const [hh, mm] = t.split(":").map(Number);
      out.push(zonedTimeToEpoch(civil.getUTCFullYear(), civil.getUTCMonth() + 1, civil.getUTCDate(), hh, mm, tz));
    }
  }
  return out.sort((a, b) => a - b);
}

/**
 * When a visitor arriving at `now` starts watching.
 *  • instant mode: `startsInMin` from now.
 *  • fixed mode: the session in progress (joined mid-way, so everyone sees the same moment) when
 *    the video length is known, else the next scheduled start.
 */
export function sessionStartAt(w: Webinar | PublicWebinar, now: number): number {
  if (w.scheduleMode === "fixed") {
    const slots = scheduledSlots(w, now);
    if (slots.length > 0) {
      const lenMs = w.videoLengthSec * 1000;
      const running = lenMs > 0 ? slots.find((s) => s <= now && now < s + lenMs) : undefined;
      if (running !== undefined) return running;
      const next = slots.find((s) => s > now);
      if (next !== undefined) return next;
    }
  }
  return now + w.startsInMin * 60_000;
}

export function formatSlot(epoch: number, tz?: string): string {
  const opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" };
  return new Intl.DateTimeFormat(undefined, isValidTz(tz) ? { ...opts, timeZone: tz } : opts).format(new Date(epoch));
}

export function formatBlock(min: number): string {
  if (min <= 0) return "now";
  if (min < 60) return `${Math.ceil(min)} min`;
  if (min < 1440) return `${Math.round((min / 60) * 10) / 10} hr`;
  return `${Math.round((min / 1440) * 10) / 10} days`;
}

/** Deterministic "live" viewer count: ramps up over the first minute, then jitters around the base. */
export function viewersAt(base: number, elapsedSec: number): number {
  const b = Math.max(0, Math.round(base));
  const ramp = Math.min(1, 0.55 + elapsedSec / 90);
  const jitter = Math.sin(elapsedSec / 7) * 0.05 + Math.sin(elapsedSec / 2.3) * 0.025;
  return Math.max(1, Math.round(b * ramp * (1 + jitter)) + 90);
}

/** A believable opening conversation so a new room never starts with an empty chat. */
export function starterChat(): ScriptedMessage[] {
  const lines: [number, string, string][] = [
    [10, "Priya", "Hi everyone! 👋 Joining from Mumbai"],
    [24, "Rahul", "Audio and video are crystal clear 👍"],
    [45, "Sneha", "So excited for this one!"],
    [80, "Amit", "Will the slides be shared later?"],
    [120, "Neha", "This is really helpful 🙌"],
    [170, "Karan", "Taking notes right now"],
  ];
  return lines.map(([atSec, name, text]) => ({ id: newId("msg"), atSec, name, text }));
}

export function visibleScripted(chat: ScriptedMessage[], elapsedSec: number): ScriptedMessage[] {
  return [...chat].filter((m) => m.atSec <= elapsedSec).sort((a, b) => a.atSec - b.atSec);
}

export function activeOffer(offer: TimedOffer, elapsedSec: number): TimedOffer | null {
  if (!offer.enabled) return null;
  const end = offer.durationSec > 0 ? offer.atSec + offer.durationSec : Infinity;
  return elapsedSec >= offer.atSec && elapsedSec < end ? offer : null;
}

export function emptyStats(): WebinarStats {
  return { views: 0, registrations: 0, joins: 0, completions: 0, offerViews: 0, offerClicks: 0, chatMessages: 0 };
}

export function newId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

/** Accepts "+91 98765-43210", "(022) 2345 6789" … → "+919876543210"-style digits, or null if it can't be a phone number. */
export function normalizePhone(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!/^[+(\d][\d\s\-().]*$/.test(trimmed)) return null;
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15) return null;
  return (trimmed.startsWith("+") ? "+" : "") + digits;
}

export function toPublic(w: Webinar): PublicWebinar {
  const { createdAt: _c, updatedAt: _u, ...rest } = w;
  void _c; void _u;
  return rest;
}

/** Validates & normalises an incoming (partial) webinar patch. Unknown keys are dropped. */
export function sanitizePatch(input: unknown): Partial<Webinar> {
  if (!input || typeof input !== "object") return {};
  const o = input as Record<string, unknown>;
  const out: Partial<Webinar> = {};
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : undefined);
  const num = (v: unknown, min: number, max: number) =>
    typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : undefined;

  const title = str(o.title, 120); if (title !== undefined) out.title = title;
  const yt = str(o.youtubeUrl, 300); if (yt !== undefined) out.youtubeUrl = yt;
  const pn = str(o.presenterName, 80); if (pn !== undefined) out.presenterName = pn;
  const pt = str(o.presenterTitle, 80); if (pt !== undefined) out.presenterTitle = pt;
  if (typeof o.slug === "string") { const s = slugify(o.slug); if (s) out.slug = s; }
  if (typeof o.theme === "string" && THEMES.some((t) => t.id === o.theme)) out.theme = o.theme as ThemeId;
  const sm = num(o.startsInMin, 0, 10080); if (sm !== undefined) out.startsInMin = sm;
  const vl = num(o.videoLengthSec, 0, 43200); if (vl !== undefined) out.videoLengthSec = vl;
  const bv = num(o.baseViewers, 0, 100000); if (bv !== undefined) out.baseViewers = bv;
  const rb = num(o.rewatchBlockMin, 0, 525600); if (rb !== undefined) out.rewatchBlockMin = rb;
  if (o.scheduleMode === "instant" || o.scheduleMode === "fixed") out.scheduleMode = o.scheduleMode;
  if (Array.isArray(o.scheduleTimes)) {
    out.scheduleTimes = [...new Set(o.scheduleTimes.filter((t): t is string => typeof t === "string" && TIME_RE.test(t)))].sort().slice(0, 12);
  }
  if (Array.isArray(o.scheduleDays)) {
    out.scheduleDays = [...new Set(o.scheduleDays.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
  }
  if (isValidTz(o.scheduleTz)) out.scheduleTz = o.scheduleTz;
  if (typeof o.requireRegistration === "boolean") out.requireRegistration = o.requireRegistration;
  if (typeof o.collectPhone === "boolean") out.collectPhone = o.collectPhone;
  if (o.status === "draft" || o.status === "live") out.status = o.status;

  if (Array.isArray(o.scriptedChat)) {
    out.scriptedChat = o.scriptedChat.slice(0, 300).flatMap((m): ScriptedMessage[] => {
      if (!m || typeof m !== "object") return [];
      const r = m as Record<string, unknown>;
      const text = str(r.text, 300)?.trim();
      if (!text) return [];
      return [{
        id: str(r.id, 40) || newId("msg"),
        atSec: num(r.atSec, 0, 43200) ?? 0,
        name: (str(r.name, 40) || "Guest").trim() || "Guest",
        text,
      }];
    });
  }
  if (o.offer && typeof o.offer === "object") {
    const r = o.offer as Record<string, unknown>;
    const d = defaultOffer();
    out.offer = {
      enabled: typeof r.enabled === "boolean" ? r.enabled : d.enabled,
      atSec: num(r.atSec, 0, 43200) ?? d.atSec,
      durationSec: num(r.durationSec, 0, 43200) ?? d.durationSec,
      headline: str(r.headline, 120) ?? d.headline,
      description: str(r.description, 300) ?? d.description,
      buttonLabel: str(r.buttonLabel, 40) ?? d.buttonLabel,
      buttonUrl: (() => { const u = str(r.buttonUrl, 500)?.trim() ?? ""; return u === "" || /^https?:\/\//i.test(u) ? u : ""; })(),
    };
  }
  return out;
}
