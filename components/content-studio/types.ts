// Content Studio — client-side view types (mirror of the server store projection
// returned by /api/content-studio/[portalId]).

export type Platform = "facebook" | "instagram" | "gbp" | "linkedin";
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
export type AutonomyLevel = "draft_only" | "approve_then_publish" | "autonomous";
export type PolicyStatus = "unchecked" | "pass" | "flagged" | "failed";

export interface Learning {
  createdAt: number;
  text: string;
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
  learnings: Learning[];
  updatedAt: number;
}

export interface ConnectionView {
  id: string;
  platform: Platform;
  externalId: string;
  name: string;
  status: "connected" | "reconnect_needed" | "revoked" | "disconnected";
  scopes: string;
  expiresAt: number | null;
  connectedAt: number;
  lastHealthAt: number | null;
  healthOk: boolean;
  healthReason: string;
  extra: Record<string, unknown>;
}

export interface ContentIdea {
  id: string;
  researchRunId: string | null;
  portalId: string;
  lens: string;
  topic: string;
  audienceQuestion: string;
  whyNow: string;
  angle: string;
  sourceUrls: string[];
  bestPlatforms: Platform[];
  formatSuggestion: string;
  score: number;
  status: "new" | "drafted" | "scheduled" | "dismissed";
  createdAt: number;
}

export interface ReelScript {
  hook: string;
  shots: string[];
  onScreenText: string;
  ctaLine: string;
}

export interface CalendarItem {
  id: string;
  portalId: string;
  ideaId: string | null;
  title: string;
  scheduledAt: number;
  status: ItemStatus;
  autonomyLevel: AutonomyLevel;
  campaign: string;
  notes: string;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
}

export interface PostVariant {
  id: string;
  calendarItemId: string;
  portalId: string;
  platform: Platform;
  connectionId: string | null;
  format: string;
  caption: string;
  hashtags: string[];
  cta: string;
  mediaIds: string[];
  policyStatus: PolicyStatus;
  policyReasons: string[];
  status: ItemStatus;
  externalPostId: string | null;
  permalink: string | null;
  error: string;
  publishedAt: number | null;
  extra: {
    altText?: string;
    reelScript?: ReelScript;
    gbpPostType?: "whats_new" | "event" | "offer";
    ctaButton?: string;
    linkUrl?: string;
    offerDetails?: string;
    eventDetails?: string;
    igFormat?: "single" | "carousel" | "reel";
    topicTag?: string;
    hookType?: string;
    /** Auto-made flyer image + viral reel for this draft. */
    creative?: { status: "working" | "ready" | "failed"; note?: string; at: number };
  };
  updatedAt: number;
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
  specValidation: Partial<Record<Platform, { ok: boolean; reasons: string[] }>>;
  source: "upload" | "generated";
  altText: string;
  createdAt: number;
}

export interface PublishJobView {
  id: string;
  portalId: string;
  postVariantId: string;
  calendarItemId: string;
  idempotencyKey: string;
  state: "scheduled" | "running" | "published" | "failed" | "cancelled";
  attempts: number;
  maxAttempts: number;
  nextAttemptAt: number;
  externalPostId: string | null;
  permalink: string | null;
  error: string;
  errorClass: "" | "retryable" | "needs_attention" | "fatal";
  createdAt: number;
  updatedAt: number;
  publishedAt: number | null;
  title: string;
  platform: Platform;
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
  postingDays: number[];
  timezone: string;
  ownerTimezone: string;
  killSwitch: boolean;
  pausedAll: boolean;
  alertChannel: "email" | "slack" | "whatsapp";
  perplexityModel: string;
  researchBudgetUsd: number;
  researchSpendUsd: number;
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

export interface ResearchRunView {
  id: string;
  portalId: string;
  promptVersion: string;
  model: string;
  source: "perplexity" | "builtin";
  raw: Record<string, unknown>;
  citations: string[];
  ideaIds: string[];
  costUsd: number;
  createdAt: number;
}

export interface Scorecard {
  totals: { reach: number; impressions: number; engagement: number; clicks: number; videoViews: number; shares: number };
  byPlatform: Record<string, { reach: number; engagement: number; posts: number }>;
  bestFormat: string | null;
  bestHour: number | null;
  topTopics: { topic: string; engagement: number }[];
  bottomTopics: { topic: string; engagement: number }[];
  posts: {
    variantId: string;
    title: string;
    platform: Platform;
    permalink: string | null;
    publishedAt: number | null;
    reach: number;
    engagement: number;
  }[];
}

export interface StudioSnapshot {
  ok: boolean;
  brandProfile: BrandProfile;
  settings: CsSettings;
  connections: ConnectionView[];
  ideas: ContentIdea[];
  items: CalendarItem[];
  variants: PostVariant[];
  media: MediaAsset[];
  jobs: PublishJobView[];
  metrics: unknown[];
  alerts: CsAlert[];
  researchRuns: ResearchRunView[];
  audit: {
    id: string;
    actor: string;
    actorType: string;
    action: string;
    entity: string;
    createdAt: number;
  }[];
  auditChain: { ok: boolean; checked: number; brokenAt: string | null };
  scorecard: Scorecard;
  llmProviders: string[];
  publishMode: string;
}
