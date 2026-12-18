// Content Studio — persistence. File-backed today (`.data/content-studio-store.json`),
// with the exact record shape of migrations/006_content_studio.sql so it can be swapped
// for a DB repository without touching the routes. Same mutation-gateway style as
// lib/client-portals/store.ts: one read → mutate → write cycle per call.

import { docIO } from "@/lib/insforge/doc-store";
import type { FlyerProject, SavedOffer } from "./flyer/types";
import type {
  BrandProfile,
  CalendarItem,
  ContentIdea,
  CsAlert,
  CsAuditEntry,
  CsDb,
  CsSettings,
  MediaAsset,
  Platform,
  PostMetric,
  PostVariant,
  PublishJob,
  ResearchRun,
  SocialConnection,
} from "./types";

export function emptyCsDb(): CsDb {
  return {
    version: 1,
    brandProfiles: [],
    connections: [],
    researchRuns: [],
    ideas: [],
    calendarItems: [],
    variants: [],
    media: [],
    jobs: [],
    metrics: [],
    audit: [],
    settings: [],
    alerts: [],
    flyers: [],
    flyerOffers: [],
    idempotency: {},
  };
}

// ─── Low-level file IO (env seam doubles as the test seam) ──────────────────

const io = docIO("content-studio", "CONTENT_STUDIO_STORE_PATH", "content-studio-store.json");

function sanitize(raw: unknown): CsDb {
  const base = emptyCsDb();
  if (!raw || typeof raw !== "object") return base;
  const src = raw as Partial<CsDb>;
  const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
  return {
    version: 1,
    brandProfiles: arr<BrandProfile>(src.brandProfiles),
    connections: arr<SocialConnection>(src.connections),
    researchRuns: arr<ResearchRun>(src.researchRuns),
    ideas: arr<ContentIdea>(src.ideas),
    calendarItems: arr<CalendarItem>(src.calendarItems),
    variants: arr<PostVariant>(src.variants),
    media: arr<MediaAsset>(src.media),
    jobs: arr<PublishJob>(src.jobs),
    metrics: arr<PostMetric>(src.metrics),
    audit: arr<CsAuditEntry>(src.audit),
    settings: arr<CsSettings>(src.settings),
    alerts: arr<CsAlert>(src.alerts),
    flyers: arr<FlyerProject>(src.flyers),
    flyerOffers: arr<SavedOffer>(src.flyerOffers),
    idempotency:
      src.idempotency && typeof src.idempotency === "object" ? (src.idempotency as Record<string, true>) : {},
  };
}

export function getCsDb(): CsDb {
  try {
    const raw = io.read();
    return raw == null ? emptyCsDb() : sanitize(raw);
  } catch {
    return emptyCsDb();
  }
}

export function writeCsDb(db: CsDb): void {
  io.write(db);
}

/** Single mutation gateway (row-lock analogue). */
export function mutateCsDb<T>(mutator: (db: CsDb) => T): T {
  const db = getCsDb();
  const result = mutator(db);
  writeCsDb(db);
  return result;
}

const ID_RANDOM = "abcdefghijklmnopqrstuvwxyz0123456789";

export function uid(prefix: string): string {
  let s = "";
  for (let i = 0; i < 12; i++) s += ID_RANDOM[Math.floor(Math.random() * ID_RANDOM.length)];
  return `${prefix}_${Date.now().toString(36)}${s}`;
}

// ─── Tenant-scoped accessors (every lookup filters by portalId) ────────────

export function findBrandProfile(db: CsDb, portalId: string): BrandProfile | null {
  return db.brandProfiles.find((b) => b.portalId === portalId) ?? null;
}

export function defaultBrandProfile(portalId: string, now = Date.now()): BrandProfile {
  return {
    portalId,
    industry: "",
    audience: "",
    voice: "",
    bannedTopics: [],
    bannedClaims: [],
    hashtags: [],
    ctaDefaults: [],
    languages: ["en"],
    learnings: [],
    updatedAt: now,
  };
}

export function findSettings(db: CsDb, portalId: string): CsSettings | null {
  return db.settings.find((s) => s.portalId === portalId) ?? null;
}

export function defaultSettings(portalId: string, timezone = "UTC", now = Date.now()): CsSettings {
  return {
    portalId,
    autonomyLevel: "approve_then_publish",
    perPlatformAutonomy: {},
    researchCadenceDays: 7,
    postsPerDay: 1,
    perPlatformCaps: {},
    postingWindowStartHour: 9,
    postingWindowEndHour: 20,
    postingDays: [0, 1, 2, 3, 4, 5, 6],
    timezone,
    ownerTimezone: timezone,
    killSwitch: false,
    pausedAll: false,
    alertChannel: "email",
    perplexityModel: "sonar",
    researchBudgetUsd: 20,
    researchSpendUsd: 0,
    researchSpendMonth: "",
    updatedAt: now,
  };
}

export function listConnections(db: CsDb, portalId: string): SocialConnection[] {
  return db.connections.filter((c) => c.portalId === portalId);
}

export function findConnection(db: CsDb, id: string, portalId: string): SocialConnection | null {
  return db.connections.find((c) => c.id === id && c.portalId === portalId) ?? null;
}

export function listIdeas(db: CsDb, portalId: string): ContentIdea[] {
  return db.ideas.filter((i) => i.portalId === portalId).sort((a, b) => b.score - a.score || b.createdAt - a.createdAt);
}

export function findIdea(db: CsDb, id: string, portalId: string): ContentIdea | null {
  return db.ideas.find((i) => i.id === id && i.portalId === portalId) ?? null;
}

export function listItems(db: CsDb, portalId: string): CalendarItem[] {
  return db.calendarItems.filter((i) => i.portalId === portalId).sort((a, b) => a.scheduledAt - b.scheduledAt);
}

export function findItem(db: CsDb, id: string, portalId: string): CalendarItem | null {
  return db.calendarItems.find((i) => i.id === id && i.portalId === portalId) ?? null;
}

export function listItemVariants(db: CsDb, calendarItemId: string, portalId: string): PostVariant[] {
  return db.variants.filter((v) => v.calendarItemId === calendarItemId && v.portalId === portalId);
}

export function findVariant(db: CsDb, id: string, portalId: string): PostVariant | null {
  return db.variants.find((v) => v.id === id && v.portalId === portalId) ?? null;
}

export function listVariants(db: CsDb, portalId: string): PostVariant[] {
  return db.variants.filter((v) => v.portalId === portalId);
}

export function listMedia(db: CsDb, portalId: string): MediaAsset[] {
  return db.media.filter((m) => m.portalId === portalId).sort((a, b) => b.createdAt - a.createdAt);
}

export function findMedia(db: CsDb, id: string, portalId: string): MediaAsset | null {
  return db.media.find((m) => m.id === id && m.portalId === portalId) ?? null;
}

export function listJobs(db: CsDb, portalId: string): PublishJob[] {
  return db.jobs.filter((j) => j.portalId === portalId).sort((a, b) => b.updatedAt - a.updatedAt);
}

export function findJob(db: CsDb, id: string, portalId: string): PublishJob | null {
  return db.jobs.find((j) => j.id === id && j.portalId === portalId) ?? null;
}

export function listMetrics(db: CsDb, portalId: string): PostMetric[] {
  return db.metrics.filter((m) => m.portalId === portalId).sort((a, b) => b.capturedAt - a.capturedAt);
}

export function listAlerts(db: CsDb, portalId: string, limit = 50): CsAlert[] {
  return db.alerts.filter((a) => a.portalId === portalId).sort((a, b) => b.createdAt - a.createdAt).slice(0, limit);
}

export function listAudit(db: CsDb, portalId: string, limit = 100): CsAuditEntry[] {
  return db.audit.filter((a) => a.portalId === portalId).sort((a, b) => b.createdAt - a.createdAt).slice(0, limit);
}

/** Idempotent mutation guard for route-level replays (plan §10 "idempotency prevents
 * double posts" also applies to duplicate button clicks). */
export function claimIdempotency(db: CsDb, key: string): boolean {
  if (db.idempotency[key]) return false;
  db.idempotency[key] = true;
  return true;
}

export function platformCap(settings: CsSettings, platform: Platform): number {
  return settings.perPlatformCaps[platform] ?? settings.postsPerDay;
}
