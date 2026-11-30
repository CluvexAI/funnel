// Evergreen Webinars — file-backed persistence (same approach as the Client Portals
// store: one read → mutate → write cycle per call, record shapes ready for a DB swap).

import { ambientDoc, collectElsewhere } from "@/lib/workspace-context";
import {
  defaultOffer,
  emptyStats,
  newId,
  pauseBroadcast,
  randomSlug,
  resumeBroadcast,
  startBroadcast,
  starterChat,
  type Attendee,
  type BroadcastAction,
  type Registration,
  type Webinar,
  type WebinarEvent,
  type WebinarStats,
} from "./shared";

interface WebinarsDb {
  version: 1;
  webinars: Webinar[];
  registrations: Registration[];
  events: WebinarEvent[];
}

// WEBINARS_STORE_PATH lets tests use a temp file — they must never write the real store.
const io = ambientDoc("webinars", "WEBINARS_STORE_PATH", "webinars-store.json");
const MAX_EVENTS = 20000;

function emptyDb(): WebinarsDb {
  return { version: 1, webinars: [], registrations: [], events: [] };
}

function read(): WebinarsDb {
  try {
    const raw = io.read();
    if (raw == null) return emptyDb();
    const parsed = raw as Partial<WebinarsDb>;
    return {
      version: 1,
      webinars: Array.isArray(parsed.webinars) ? parsed.webinars : [],
      registrations: Array.isArray(parsed.registrations) ? parsed.registrations : [],
      events: Array.isArray(parsed.events) ? parsed.events : [],
    };
  } catch {
    return emptyDb();
  }
}

function write(db: WebinarsDb): void {
  io.write(db);
}

function mutate<T>(fn: (db: WebinarsDb) => T): T {
  const db = read();
  const before = JSON.stringify(db);
  const result = fn(db);
  // Skip no-op writes (e.g. the 3-second public poll): in dev a rewrite makes Turbopack recompile and refresh the page.
  if (JSON.stringify(db) !== before) write(db);
  return result;
}

function uniqueSlug(db: WebinarsDb, wanted: string, selfId?: string): string {
  const taken = new Set([...db.webinars.filter((w) => w.id !== selfId).map((w) => w.slug), ...collectElsewhere(() => read().webinars.map((w) => w.slug))]);
  if (!taken.has(wanted)) return wanted;
  let i = 2;
  while (taken.has(`${wanted}-${i}`)) i++;
  return `${wanted}-${i}`;
}

export function listWebinars(): (Webinar & { stats: WebinarStats })[] {
  const db = read();
  return db.webinars
    .map((w) => ({ ...w, stats: statsFor(db, w.id) }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export function getWebinar(id: string): Webinar | null {
  return read().webinars.find((w) => w.id === id) ?? null;
}

export function getWebinarBySlug(slug: string): Webinar | null {
  return read().webinars.find((w) => w.slug === slug) ?? null;
}

export function createWebinar(): Webinar {
  return mutate((db) => {
    const now = Date.now();
    const w: Webinar = {
      id: newId("web"),
      slug: uniqueSlug(db, randomSlug()),
      title: "New webinar",
      youtubeUrl: "",
      presenterName: "",
      presenterTitle: "",
      theme: "midnight",
      scheduleMode: "instant",
      scheduleTimes: ["19:00"],
      scheduleDays: [0, 1, 2, 3, 4, 5, 6],
      scheduleTz: "Asia/Kolkata",
      startsInMin: 5,
      videoLengthSec: 0,
      baseViewers: 200,
      requireRegistration: false,
      collectPhone: false,
      rewatchBlockMin: 0,
      scriptedChat: starterChat(),
      offer: defaultOffer(),
      status: "draft",
      createdAt: now,
      updatedAt: now,
    };
    db.webinars.push(w);
    return w;
  });
}

export function updateWebinar(id: string, patch: Partial<Webinar>): Webinar | null {
  return mutate((db) => {
    const w = db.webinars.find((x) => x.id === id);
    if (!w) return null;
    const { slug, ...rest } = patch;
    Object.assign(w, rest);
    if (slug) w.slug = uniqueSlug(db, slug, id);
    w.updatedAt = Date.now();
    return { ...w };
  });
}

/**
 * Go live / Pause / Resume / End. Go live starts the shared clock (starts `startsInMin` minutes from now);
 * Pause freezes it for everyone; Resume continues; End takes the webinar offline.
 */
export function broadcastAction(id: string, action: BroadcastAction, now = Date.now()): Webinar | null {
  return mutate((db) => {
    const w = db.webinars.find((x) => x.id === id);
    if (!w) return null;
    if (action === "go_live") {
      w.status = "live";
      w.broadcast = startBroadcast(w.startsInMin, now);
    } else if (action === "pause") {
      if (w.status === "live" && w.broadcast) w.broadcast = pauseBroadcast(w.broadcast, now);
    } else if (action === "resume") {
      if (w.status === "live" && w.broadcast) w.broadcast = resumeBroadcast(w.broadcast, now);
    } else {
      w.status = "draft";
      delete w.broadcast;
    }
    w.updatedAt = now;
    return { ...w };
  });
}

/** A webinar that was already live before the broadcast clock existed gets one on first read. */
export function ensureBroadcast(slug: string): Webinar | null {
  return mutate((db) => {
    const w = db.webinars.find((x) => x.slug === slug);
    if (!w) return null;
    if (w.status === "live" && w.scheduleMode !== "fixed" && !w.broadcast) w.broadcast = startBroadcast(w.startsInMin, Date.now());
    return { ...w };
  });
}

export function deleteWebinar(id: string): boolean {
  return mutate((db) => {
    const before = db.webinars.length;
    db.webinars = db.webinars.filter((w) => w.id !== id);
    db.registrations = db.registrations.filter((r) => r.webinarId !== id);
    db.events = db.events.filter((e) => e.webinarId !== id);
    return db.webinars.length < before;
  });
}

export function listRegistrations(webinarId: string): Registration[] {
  return read().registrations.filter((r) => r.webinarId === webinarId).sort((a, b) => b.createdAt - a.createdAt);
}

export function addRegistration(webinarId: string, name: string, email: string, phone?: string, sessionId?: string): Registration {
  return mutate((db) => {
    const existing = db.registrations.find(
      (r) => r.webinarId === webinarId && r.email.toLowerCase() === email.toLowerCase(),
    );
    if (existing) {
      // Same person signing up again: keep the record, but remember the newest phone / session.
      if (phone) existing.phone = phone;
      if (sessionId) existing.sessionId = sessionId;
      return { ...existing };
    }
    const reg: Registration = { id: newId("reg"), webinarId, name, email, createdAt: Date.now(), ...(phone ? { phone } : {}), ...(sessionId ? { sessionId } : {}) };
    db.registrations.push(reg);
    return reg;
  });
}

/** Registrations with how far each person got (joined / completed), newest first. */
export function listAttendees(webinarId: string): Attendee[] {
  const db = read();
  const joined = new Set(db.events.filter((e) => e.webinarId === webinarId && e.type === "join").map((e) => e.sessionId));
  const completed = new Set(db.events.filter((e) => e.webinarId === webinarId && e.type === "complete").map((e) => e.sessionId));
  return db.registrations
    .filter((r) => r.webinarId === webinarId)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((r) => ({ ...r, joined: Boolean(r.sessionId && joined.has(r.sessionId)), completed: Boolean(r.sessionId && completed.has(r.sessionId)) }));
}

export function recordEvent(e: Omit<WebinarEvent, "id" | "at">): void {
  mutate((db) => {
    db.events.push({ ...e, id: newId("evt"), at: Date.now() });
    if (db.events.length > MAX_EVENTS) db.events = db.events.slice(-MAX_EVENTS);
  });
}

export function listChat(webinarId: string, limit = 100): WebinarEvent[] {
  return read()
    .events.filter((e) => e.webinarId === webinarId && e.type === "chat")
    .slice(-limit)
    .reverse();
}

/** Visitor chat sent after `sinceMs` by sessions other than `excludeSession` (oldest first). */
export function listChatSince(webinarId: string, sinceMs: number, excludeSession: string, limit = 50): WebinarEvent[] {
  return read()
    .events.filter((e) => e.webinarId === webinarId && e.type === "chat" && e.at > sinceMs && e.sessionId !== excludeSession)
    .slice(-limit);
}

function statsFor(db: WebinarsDb, webinarId: string): WebinarStats {
  const s = emptyStats();
  const sessions: Record<string, Set<string>> = { view: new Set(), join: new Set(), complete: new Set(), offer_view: new Set(), offer_click: new Set() };
  for (const e of db.events) {
    if (e.webinarId !== webinarId) continue;
    if (e.type === "chat") s.chatMessages++;
    else if (e.type in sessions) sessions[e.type].add(e.sessionId);
  }
  s.views = sessions.view.size;
  s.joins = sessions.join.size;
  s.completions = sessions.complete.size;
  s.offerViews = sessions.offer_view.size;
  s.offerClicks = sessions.offer_click.size;
  s.registrations = db.registrations.filter((r) => r.webinarId === webinarId).length;
  return s;
}

export function getStats(webinarId: string): WebinarStats {
  return statsFor(read(), webinarId);
}
