// AI Ads Portal — domain contract (plan §11 data model, §5.2 platform structures).
// Pure types only: nothing here imports runtime code.

export type Platform = "meta" | "google";

export type ConnectionStatus = "connected" | "limited" | "needs_reauth" | "error" | "disconnected";

export type RiskTier = "R0" | "R1" | "R2" | "R3" | "R4";

export type AuthType = "user_oauth" | "system_user" | "mcc_link";

export interface AdConnection {
  id: string;
  platform: Platform;
  authType: AuthType;
  displayName: string;
  externalUserId: string;
  scopes: string[];
  readOnly: boolean;
  status: ConnectionStatus;
  statusDetail?: string;
  tokenExpiresAt: number | null;
  lastHealthCheckAt: number;
  createdAt: number;
}

export interface AdAccount {
  id: string;
  connectionId: string;
  platform: Platform;
  externalId: string;
  name: string;
  currency: string;
  timezone: string;
  status: "active" | "disabled";
  billingOk: boolean;
  spendCap: number;
  managerExternalId?: string; // Google MCC for login-customer-id
  capabilities: string[];
  lastSyncAt: number | null;
}

export type AssetType = "page" | "instagram" | "pixel" | "lead_form" | "conversion_action" | "audience";

export interface AdAsset {
  id: string;
  accountId: string;
  type: AssetType;
  externalId: string;
  name: string;
  status: "active" | "missing" | "warning";
  metadata?: Record<string, string>;
}

export type Goal = "leads" | "traffic" | "calls" | "sales";

export type LaunchMode = "draft" | "paused" | "active";

export interface KeywordSpec {
  text: string;
  matchType: "phrase" | "exact" | "broad";
}

export interface CampaignPlan {
  goal: Goal;
  platforms: Platform[];
  accountIds: string[];
  destination: {
    kind: "lead_magnet" | "instant_form" | "url";
    ref: string;
    url?: string;
    consentText?: string;
    privacyUrl?: string;
  };
  assets: {
    pageId?: string;
    instagramId?: string;
    pixelId?: string;
    conversionActionId?: string;
  };
  targeting: {
    locations: string[];
    languages: string[];
    interests: string[];
    keywords: KeywordSpec[];
    ageRange: [number, number];
  };
  budget: {
    daily: number;
    lifetime?: number;
    startAt: number;
    endAt?: number;
    schedule: "always" | "business_hours";
  };
  creative: {
    headlines: string[];
    primaryText: string;
    descriptions: string[];
    cta: string;
    language: string;
    aiGenerated: boolean;
  };
  tracking: {
    utmTemplate: string;
    autoTagging: boolean;
  };
  launchMode: LaunchMode;
}

export type DraftStatus = "draft" | "awaiting_approval" | "approved" | "launched" | "rejected";

export interface CampaignDraft {
  id: string;
  name: string;
  plan: CampaignPlan;
  status: DraftStatus;
  presetId?: string;
  createdBy: string;
  approvedBy?: string;
  approvedAt?: number;
  launchedAt?: number;
  error?: string;
  createdAt: number;
  updatedAt: number;
}

export type CampaignStatus = "active" | "paused" | "archived";

/** Goal type for a Datasets & Pixel entry — chosen when the dataset is created. */
export type DatasetGoal = "lead" | "funnel" | "instagram_dm";

export interface Campaign {
  id: string;
  accountId: string;
  externalId: string;
  platform: Platform;
  name: string;
  objective: Goal;
  status: CampaignStatus;
  deliveryStatus: string; // learning, ok, limited, disapproved…
  healthIssues: string[]; // health badge ids (plan §6.1)
  dailyBudget: number;
  startAt: number;
  endAt?: number;
  labels: string[];
  managedByAi: boolean;
  imported: boolean;
  draftId?: string;
  /** Creation time (Meta created_time for synced campaigns) — optional for old saves. */
  createdAt?: number;
  updatedAt: number;
}

/** A campaign saved to the template library ("Upload to template library"). */
export interface CampaignTemplate {
  id: string;
  name: string;
  platform: Platform;
  objective: Goal;
  dailyBudget: number;
  /** External id of the campaign it was created from. */
  sourceExternalId: string;
  createdAt: number;
}

export interface AdGroup {
  id: string;
  campaignId: string;
  name: string;
  kind: "ad_set" | "ad_group";
  status: CampaignStatus;
  dailyBudget: number;
  optimization: string;
  targetingSummary: string;
}

export interface Ad {
  id: string;
  adGroupId: string;
  name: string;
  status: CampaignStatus;
  reviewStatus: "pending" | "approved" | "disapproved";
  headline: string;
  primaryText: string;
  destinationUrl: string;
}

export interface Keyword {
  id: string;
  adGroupId: string;
  text: string;
  matchType: KeywordSpec["matchType"];
  status: "active" | "paused" | "excluded";
  bid: number;
}

/** Daily performance row — warehouse grain (plan §11 insights_daily). */
export interface InsightRow {
  date: string; // YYYY-MM-DD (account time zone)
  accountId: string;
  campaignId: string;
  impressions: number;
  clicks: number;
  spend: number;
  leads: number;
  qualified: number;
  won: number;
  revenue: number;
}

export type RecommendationType =
  | "pause_campaign"
  | "set_budget"
  | "add_negative_keyword"
  | "creative_refresh"
  | "anomaly";

export interface RecommendationAction {
  kind: RecommendationType;
  targetId: string;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  inverse: Record<string, unknown> | null;
}

export interface Recommendation {
  id: string;
  accountId: string | null;
  campaignId: string | null;
  type: RecommendationType;
  summary: string;
  evidence: string[];
  expectedImpact: string;
  riskTier: RiskTier;
  status: "pending" | "applied" | "dismissed" | "blocked";
  action: RecommendationAction | null;
  createdAt: number;
  decidedBy?: string;
  decidedAt?: number;
}

export type RuleMode = "notify" | "ask" | "auto";

export interface AdRule {
  id: string;
  name: string;
  scope: { platform: Platform | null; accountId: string | null };
  condition: {
    metric: "cpl" | "spend" | "ctr" | "leads";
    op: "gt" | "lt";
    value: number;
    windowDays: number;
    minClicks: number;
  };
  action: { kind: "pause_campaign" | "notify" | "add_negative_keyword" };
  mode: RuleMode;
  riskTier: RiskTier;
  enabled: boolean;
}

export interface Guardrail {
  id: string;
  scope: "org" | "account";
  accountId: string | null;
  dailyCap: number;
  monthlyCap: number;
  maxBudgetChangePct: number;
  autoApplyLowRisk: boolean;
}

export type ActorType = "user" | "ai_agent" | "rule" | "system";

export interface ActionLogEntry {
  id: string;
  accountId: string | null;
  actorType: ActorType;
  actorId: string;
  actionType: string;
  entityRef: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  inverse: Record<string, unknown> | null;
  riskTier: RiskTier;
  idempotencyKey: string;
  prevHash: string;
  hash: string;
  createdAt: number;
  undone: boolean;
}

export interface SyncRun {
  id: string;
  accountId: string;
  kind: "initial" | "incremental" | "insights";
  status: "ok" | "error";
  startedAt: number;
  stats: Record<string, number>;
}

/** The AI Employee's goal (set on the AI Employee tab). Today the only goal is Sales / ROAS. */
export interface EmployeeGoal {
  goal: "sales";
  /** Return on ad spend the employee works towards, e.g. 3 = ₹3 revenue per ₹1 spent. */
  targetRoas: number;
  /** Monthly ad budget the employee must stay within when it proposes scaling. */
  monthlyBudget: number;
}

export interface AdsState {
  version: 1;
  connections: AdConnection[];
  accounts: AdAccount[];
  assets: AdAsset[];
  drafts: CampaignDraft[];
  campaigns: Campaign[];
  adGroups: AdGroup[];
  ads: Ad[];
  keywords: Keyword[];
  insights: InsightRow[];
  recommendations: Recommendation[];
  rules: AdRule[];
  guardrails: Guardrail[];
  actionLog: ActionLogEntry[];
  syncRuns: SyncRun[];
  conversionMapping: Record<string, string>; // CRM stage → conversion event
  killSwitch: boolean;
  selectedAccountId: string | null;
  /** Template library — campaigns saved via "Upload to template library". */
  templates: CampaignTemplate[];
  /** Goal type chosen per dataset id in the Datasets & Pixel section (portal metadata —
   *  Meta's dataset has no goal field; it is shown as the "Goal type" badge column). */
  datasetGoals?: Record<string, DatasetGoal>;
  /** AI Employee goal (optional on old saves — defaults apply). */
  employee?: EmployeeGoal;
}
