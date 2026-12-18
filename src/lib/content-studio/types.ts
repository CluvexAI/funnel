// Content Studio — record shapes. These mirror migrations/006_content_studio.sql so a
// Postgres repository can replace the JSON file store without touching routes (same
// contract style as lib/client-portals/types.ts).

export type Platform = "facebook" | "instagram" | "gbp" | "linkedin";

export const PLATFORMS: Platform[] = ["facebook", "instagram", "gbp", "linkedin"];

export type PostFormat = "text" | "image" | "video" | "reel" | "carousel" | "offer" | "event";

/** Plan §6 status flow: idea → drafted → pending_approval → approved → scheduled →
 * publishing → published, with side states failed / paused / rejected. */
export type ItemStatus =
  | "idea"
  | "drafted"
  | "pending_approval"
  | "approved"
  | "scheduled"
  | "publishing"
  | "published"
  | "failed"
  | "paused"
  | "rejected"
  | "rolled_back";

export const STATUS_FLOW: ItemStatus[] = [
  "idea",
  "drafted",
  "pending_approval",
  "approved",
  "scheduled",
  "publishing",
  "published",
];

/** Side states — plus `rolled_back` for a published post deleted via rollback (plan §10). */
export const SIDE_STATES: ItemStatus[] = ["failed", "paused", "rejected", "rolled_back"];

export type AutonomyLevel = "draft_only" | "approve_then_publish" | "autonomous";

export type PolicyStatus = "unchecked" | "pass" | "flagged" | "failed";

export type ConnectionStatus = "connected" | "reconnect_needed" | "revoked" | "disconnected";

export type JobState = "scheduled" | "running" | "published" | "failed" | "cancelled";

export type ErrorClass = "" | "retryable" | "needs_attention" | "fatal";

export type MetricWindow = "24h" | "72h" | "7d";

export interface Learning {
  createdAt: number;
  text: string;
  /** What the loop learned from: e.g. "weekly" or "manual". */
  source: string;
}

export interface BrandProfile {
  portalId: string;
  industry: string;
  audience: string;
  voice: string;
  bannedTopics: string[];
  bannedClaims: string[];
  hashtags: string[];
  ctaDefaults: string[];
  languages: string[];
  /** Written back by the weekly analytics loop (plan §11) and fed into prompts. */
  learnings: Learning[];
  updatedAt: number;
}

export interface SocialConnection {
  id: string;
  portalId: string;
  platform: Platform;
  /** FB Page id / IG user id / GBP location id. */
  externalId: string;
  name: string;
  /** AES-256-GCM envelope (lib/client-portals/crypto.ts). Never returned to the browser. */
  encryptedToken: string;
  scopes: string;
  status: ConnectionStatus;
  expiresAt: number | null;
  connectedAt: number;
  lastHealthAt: number | null;
  healthReason: string;
  /** Platform extras: GBP account id, IG fbid, target location ids, etc. */
  extra: Record<string, unknown>;
}

export interface ResearchRun {
  id: string;
  portalId: string;
  promptVersion: string;
  model: string;
  source: "perplexity" | "builtin";
  /** Raw model output + citations kept so the owner can verify facts (plan §7). */
  raw: Record<string, unknown>;
  citations: string[];
  ideaIds: string[];
  costUsd: number;
  createdAt: number;
}

export type IdeaStatus = "new" | "drafted" | "scheduled" | "dismissed";

export interface ContentIdea {
  id: string;
  researchRunId: string | null;
  portalId: string;
  /** Which research lens produced it (plan §7). */
  lens: string;
  topic: string;
  audienceQuestion: string;
  whyNow: string;
  angle: string;
  sourceUrls: string[];
  bestPlatforms: Platform[];
  formatSuggestion: string;
  score: number;
  status: IdeaStatus;
  createdAt: number;
}

export interface CalendarItem {
  id: string;
  portalId: string;
  ideaId: string | null;
  title: string;
  /** UTC ms. Displayed in the client (or owner) timezone in the UI (plan §9). */
  scheduledAt: number;
  status: ItemStatus;
  autonomyLevel: AutonomyLevel;
  campaign: string;
  notes: string;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
}

export interface ReelScript {
  hook: string;
  shots: string[];
  onScreenText: string;
  ctaLine: string;
}

export interface PostVariant {
  id: string;
  calendarItemId: string;
  portalId: string;
  platform: Platform;
  connectionId: string | null;
  format: PostFormat;
  caption: string;
  hashtags: string[];
  cta: string;
  mediaIds: string[];
  policyStatus: PolicyStatus;
  policyReasons: string[];
  status: ItemStatus;
  /** Saved after a successful publish (plan §10). */
  externalPostId: string | null;
  permalink: string | null;
  error: string;
  publishedAt: number | null;
  extra: {
    altText?: string;
    reelScript?: ReelScript;
    /** GBP post type + CTA button. */
    gbpPostType?: "whats_new" | "event" | "offer";
    ctaButton?: string;
    linkUrl?: string;
    offerDetails?: string;
    eventDetails?: string;
    /** Instagram format recommendation (reel / carousel / single image). */
    igFormat?: "single" | "carousel" | "reel";
    topicTag?: string;
    hookType?: string;
    /** How many times "Regenerate" was pressed — changes the built-in writer's seed so each press gives a new post. */
    regenCount?: number;
    /** Auto-made flyer image + viral reel for this draft (see creative-gen.ts). */
    creative?: { status: "working" | "ready" | "failed"; note?: string; at: number };
  };
  updatedAt: number;
}

export interface MediaSpecCheck {
  ok: boolean;
  reasons: string[];
}

export interface MediaAsset {
  id: string;
  portalId: string;
  type: "image" | "video";
  storageUrl: string;
  fileName: string;
  bytes: number;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  /** Per-platform validation results (plan §8 Media Service). */
  specValidation: Partial<Record<Platform, MediaSpecCheck>>;
  source: "upload" | "generated";
  altText: string;
  createdAt: number;
}

export interface PublishJob {
  id: string;
  portalId: string;
  postVariantId: string;
  calendarItemId: string;
  /** variant id + scheduled time (plan §10) — unique, prevents double posts. */
  idempotencyKey: string;
  state: JobState;
  attempts: number;
  maxAttempts: number;
  nextAttemptAt: number;
  externalPostId: string | null;
  permalink: string | null;
  error: string;
  errorClass: ErrorClass;
  createdAt: number;
  updatedAt: number;
  publishedAt: number | null;
}

export interface PostMetric {
  id: string;
  postVariantId: string;
  portalId: string;
  capturedAt: number;
  window: MetricWindow;
  reach: number;
  impressions: number;
  engagement: number;
  clicks: number;
  videoViews: number;
  shares: number;
  saves: number;
  calls: number;
  directionRequests: number;
}

export type AuditActorType = "user" | "ai_agent" | "rule" | "system";

export interface CsAuditEntry {
  id: string;
  portalId: string;
  actor: string;
  actorType: AuditActorType;
  action: string;
  entity: string;
  before: unknown;
  after: unknown;
  prevHash: string;
  hash: string;
  createdAt: number;
}

export interface CsSettings {
  portalId: string;
  autonomyLevel: AutonomyLevel;
  perPlatformAutonomy: Partial<Record<Platform, AutonomyLevel>>;
  researchCadenceDays: number;
  postsPerDay: number;
  perPlatformCaps: Partial<Record<Platform, number>>;
  postingWindowStartHour: number;
  postingWindowEndHour: number;
  /** 0 = Sunday … 6 = Saturday. */
  postingDays: number[];
  /** Client timezone for display + slot math (plan §9). */
  timezone: string;
  /** Owner's timezone for the display toggle. */
  ownerTimezone: string;
  /** Global kill switch (plan §10). */
  killSwitch: boolean;
  /** "Pause all scheduled" (plan §10). */
  pausedAll: boolean;
  alertChannel: "email" | "slack" | "whatsapp";
  perplexityModel: string;
  researchBudgetUsd: number;
  researchSpendUsd: number;
  /** "YYYY-MM" the spend counter applies to. */
  researchSpendMonth: string;
  updatedAt: number;
}

export interface CsAlert {
  id: string;
  portalId: string;
  kind: string;
  message: string;
  entity: string;
  createdAt: number;
  readAt: number | null;
}

import type { FlyerProject, SavedOffer } from "./flyer/types";

export interface CsDb {
  version: number;
  brandProfiles: BrandProfile[];
  connections: SocialConnection[];
  researchRuns: ResearchRun[];
  ideas: ContentIdea[];
  calendarItems: CalendarItem[];
  variants: PostVariant[];
  media: MediaAsset[];
  jobs: PublishJob[];
  metrics: PostMetric[];
  audit: CsAuditEntry[];
  settings: CsSettings[];
  alerts: CsAlert[];
  /** Flyer Studio: flyers and saved offers, per portal (see flyer/). */
  flyers: FlyerProject[];
  flyerOffers: SavedOffer[];
  /** Idempotency replay guard for mutation endpoints. */
  idempotency: Record<string, true>;
}
