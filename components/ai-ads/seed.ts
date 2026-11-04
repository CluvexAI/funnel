// AI Ads Portal — deterministic seed + simulated platform fixtures (plan §4.2/4.3 connect flows,
// §6.3 initial import, §11 insights). Pure data builders; no state, no side effects.

import { STAGE_EVENT_DEFAULTS } from "./catalog";
import { chainEntry, GENESIS_HASH } from "./audit";
import type {
  ActionLogEntry,
  Ad,
  AdAccount,
  AdAsset,
  AdConnection,
  AdGroup,
  AdsState,
  Campaign,
  InsightRow,
  Keyword,
  Recommendation,
} from "./types";

/** Small deterministic PRNG so seeded metrics are stable across reloads. */
export function prng(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  let s = h >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function dayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function daysAgoKey(n: number, from: number = Date.now()): string {
  return dayKey(new Date(from - n * 86_400_000));
}

export interface InsightSpec {
  campaignId: string;
  accountId: string;
  dailyBudget: number;
  cpm: number;
  ctr: number;
  cvr: number;
  avgDeal: number;
  activeRatio: number; // share of days delivering
}

/** Deterministic daily rows for a campaign window (plan §11 insights_daily). */
export function generateInsights(spec: InsightSpec, days: number, endOffset = 0): InsightRow[] {
  const rows: InsightRow[] = [];
  for (let d = endOffset + days - 1; d >= endOffset; d--) {
    const date = daysAgoKey(d);
    const rand = prng(`${spec.campaignId}:${date}`);
    const delivering = rand() < spec.activeRatio;
    const spend = delivering ? Math.round(spec.dailyBudget * (0.55 + rand() * 0.7) * 100) / 100 : 0;
    const impressions = delivering ? Math.round((spend / spec.cpm) * 1000 * (0.85 + rand() * 0.3)) : 0;
    const clicks = Math.round(impressions * spec.ctr * (0.8 + rand() * 0.45));
    const leads = Math.round(clicks * spec.cvr * (0.7 + rand() * 0.7));
    const qualified = Math.round(leads * (0.4 + rand() * 0.35));
    const won = Math.round(qualified * (0.12 + rand() * 0.22));
    rows.push({
      date,
      accountId: spec.accountId,
      campaignId: spec.campaignId,
      impressions,
      clicks,
      spend,
      leads,
      qualified,
      won,
      revenue: won * spec.avgDeal,
    });
  }
  return rows;
}

export function sumInsights(rows: InsightRow[]): InsightRow {
  return rows.reduce<InsightRow>(
    (acc, r) => ({
      date: r.date,
      accountId: r.accountId,
      campaignId: r.campaignId,
      impressions: acc.impressions + r.impressions,
      clicks: acc.clicks + r.clicks,
      spend: acc.spend + r.spend,
      leads: acc.leads + r.leads,
      qualified: acc.qualified + r.qualified,
      won: acc.won + r.won,
      revenue: acc.revenue + r.revenue,
    }),
    { date: "", accountId: "", campaignId: "", impressions: 0, clicks: 0, spend: 0, leads: 0, qualified: 0, won: 0, revenue: 0 },
  );
}

// ─── Seed: Meta connected, Google pending (plan §4.1 hub mock) ────────────────

const NOW = Date.now();

const seedConnections: AdConnection[] = [
  {
    id: "conn-meta-1",
    platform: "meta",
    authType: "user_oauth",
    displayName: "Cluvex Digital Solutions",
    externalUserId: "fb-user-1029384756",
    scopes: ["ads_management", "ads_read", "business_management", "pages_show_list"],
    readOnly: false,
    status: "connected",
    tokenExpiresAt: NOW + 47 * 86_400_000,
    lastHealthCheckAt: NOW - 12 * 60_000,
    createdAt: NOW - 26 * 86_400_000,
  },
];

const seedAccounts: AdAccount[] = [
  {
    id: "acc-meta-1",
    connectionId: "conn-meta-1",
    platform: "meta",
    externalId: "act_7712034567",
    name: "Cluvex Digital — Primary",
    currency: "INR",
    timezone: "Asia/Kolkata",
    status: "active",
    billingOk: true,
    spendCap: 50000,
    capabilities: ["instant_forms", "placements", "audiences", "lead_webhooks", "conversions_api"],
    lastSyncAt: NOW - 8 * 60_000,
  },
  {
    id: "acc-meta-2",
    connectionId: "conn-meta-1",
    platform: "meta",
    externalId: "act_7712099881",
    name: "Cluvex Reselling — Client ads",
    currency: "INR",
    timezone: "Asia/Kolkata",
    status: "active",
    billingOk: true,
    spendCap: 25000,
    capabilities: ["instant_forms", "placements", "audiences", "lead_webhooks", "conversions_api"],
    lastSyncAt: NOW - 8 * 60_000,
  },
];

const seedAssets: AdAsset[] = [
  { id: "asset-page-1", accountId: "acc-meta-1", type: "page", externalId: "pg_1122334455", name: "Cluvex Digital", status: "active" },
  { id: "asset-ig-1", accountId: "acc-meta-1", type: "instagram", externalId: "ig_@cluvexdigital", name: "@cluvexdigital", status: "active" },
  { id: "asset-pixel-1", accountId: "acc-meta-1", type: "pixel", externalId: "px_99887766", name: "Cluvex Web Pixel", status: "missing", metadata: { note: "No events received in 7 days" } },
  { id: "asset-form-1", accountId: "acc-meta-1", type: "lead_form", externalId: "lf_55443322", name: "Free strategy call form", status: "active" },
  { id: "asset-page-2", accountId: "acc-meta-2", type: "page", externalId: "pg_5566778899", name: "Cluvex Reselling", status: "active" },
  { id: "asset-pixel-2", accountId: "acc-meta-2", type: "pixel", externalId: "px_11229900", name: "Reselling Pixel", status: "active" },
];

function mkAdGroup(id: string, campaignId: string, name: string, kind: AdGroup["kind"], budget: number, optimization: string, targetingSummary: string): AdGroup {
  return { id, campaignId, name, kind, status: "active", dailyBudget: budget, optimization, targetingSummary };
}

function mkAd(id: string, adGroupId: string, name: string, headline: string, primaryText: string, url: string, review: Ad["reviewStatus"] = "approved"): Ad {
  return { id, adGroupId, name, status: "active", reviewStatus: review, headline, primaryText, destinationUrl: url };
}

const seedCampaigns: Campaign[] = [
  {
    id: "camp-1",
    accountId: "acc-meta-1",
    externalId: "cmp_1203344556677",
    platform: "meta",
    name: "Kolkata leads — free strategy call",
    objective: "leads",
    status: "active",
    deliveryStatus: "learning",
    healthIssues: ["learning"],
    dailyBudget: 800,
    startAt: NOW - 21 * 86_400_000,
    labels: ["core", "leadgen"],
    managedByAi: true,
    imported: false,
    updatedAt: NOW - 2 * 86_400_000,
  },
  {
    id: "camp-2",
    accountId: "acc-meta-1",
    externalId: "cmp_1203344556678",
    platform: "meta",
    name: "Retargeting — website visitors 30d",
    objective: "sales",
    status: "active",
    deliveryStatus: "ok",
    healthIssues: ["budget_limited"],
    dailyBudget: 400,
    startAt: NOW - 34 * 86_400_000,
    labels: ["retargeting"],
    managedByAi: true,
    imported: false,
    updatedAt: NOW - 5 * 86_400_000,
  },
  {
    id: "camp-3",
    accountId: "acc-meta-2",
    externalId: "cmp_1203344556679",
    platform: "meta",
    name: "Webinar registrations — October",
    objective: "leads",
    status: "paused",
    deliveryStatus: "paused",
    healthIssues: ["tracking_broken"],
    dailyBudget: 600,
    startAt: NOW - 12 * 86_400_000,
    labels: ["webinar"],
    managedByAi: false,
    imported: false,
    updatedAt: NOW - 1 * 86_400_000,
  },
];

const seedAdGroups: AdGroup[] = [
  mkAdGroup("ag-1", "camp-1", "Kolkata · 25–55 · small business", "ad_set", 800, "Leads (instant form)", "Kolkata · English · 25–55 · interests: small business"),
  mkAdGroup("ag-2", "camp-2", "Visitors 30d · broad placement", "ad_set", 400, "Conversions (purchase)", "Custom audience · website visitors 30d"),
  mkAdGroup("ag-3", "camp-3", "Webinar · lookalike 1%", "ad_set", 600, "Leads (registration)", "India · lookalike 1% · marketing interests"),
];

const seedAds: Ad[] = [
  mkAd("ad-1", "ag-1", "Strategy call · primary", "Grow your business with Cluvex", "Struggling to get consistent leads? Cluvex builds marketing systems that bring qualified enquiries every week.", "https://cluvex.com/strategy-call"),
  mkAd("ad-2", "ag-1", "Strategy call · variant B", "Book a free strategy call", "A 30-minute call to map your funnel, ads and follow-up. No lock-in contracts.", "https://cluvex.com/strategy-call"),
  mkAd("ad-3", "ag-2", "Retarget · testimonial", "Clients trust Cluvex", "See how businesses use Cluvex to turn clicks into booked calls.", "https://cluvex.com/case-studies"),
  mkAd("ad-4", "ag-3", "Webinar invite", "Free webinar: ads that convert", "Join the live session on building campaigns that generate qualified leads.", "https://cluvex.com/webinar", "pending"),
];

const seedKeywords: Keyword[] = [];

const seedRecommendations: Recommendation[] = [
  {
    id: "rec-1",
    accountId: "acc-meta-1",
    campaignId: "camp-2",
    type: "set_budget",
    summary: "Shift ₹70/day from “Retargeting — website visitors 30d” to “Kolkata leads — free strategy call”",
    evidence: [
      "Retargeting CPL is ₹1,240 vs ₹610 on the Kolkata leads campaign (last 14 days).",
      "Retargeting frequency reached 4.2 — audience saturation is raising costs.",
      "Kolkata leads is budget-limited on 6 of the last 7 days.",
    ],
    expectedImpact: "+3 to +5 qualified leads / week at the same total spend",
    riskTier: "R2",
    status: "pending",
    action: {
      kind: "set_budget",
      targetId: "camp-2",
      before: { dailyBudget: 400 },
      after: { dailyBudget: 330 },
      inverse: { dailyBudget: 400 },
    },
    createdAt: NOW - 3 * 3600_000,
  },
  {
    id: "rec-2",
    accountId: "acc-meta-1",
    campaignId: "camp-2",
    type: "creative_refresh",
    summary: "Refresh fatigued creative “Retarget · testimonial” (CTR decay)",
    evidence: [
      "CTR fell from 1.9% to 0.8% over 21 days while frequency rose to 4.2.",
      "Three fresh variants are ready in the creative library.",
    ],
    expectedImpact: "+25% CTR on the retargeting ad set",
    riskTier: "R2",
    status: "pending",
    action: null,
    createdAt: NOW - 7 * 3600_000,
  },
  {
    id: "rec-3",
    accountId: "acc-meta-2",
    campaignId: "camp-3",
    type: "pause_campaign",
    summary: "Pause “Webinar registrations — October” until tracking is fixed",
    evidence: [
      "Conversion tracking stopped reporting 3 days ago (pixel events = 0).",
      "₹1,800 spent since then with 0 attributed leads.",
    ],
    expectedImpact: "Stops ₹600/day of unattributable spend",
    riskTier: "R1",
    status: "pending",
    action: {
      kind: "pause_campaign",
      targetId: "camp-3",
      before: { status: "paused" },
      after: { status: "paused" },
      inverse: null,
    },
    createdAt: NOW - 26 * 3600_000,
  },
];

function seedActionLog(): ActionLogEntry[] {
  const base: Omit<ActionLogEntry, "hash" | "prevHash">[] = [
    {
      id: "log-1",
      accountId: null,
      actorType: "user",
      actorId: "u_admin",
      actionType: "connection.connect",
      entityRef: "conn-meta-1",
      before: null,
      after: { platform: "meta", status: "connected", scopes: 4 },
      inverse: { disconnect: true },
      riskTier: "R2",
      idempotencyKey: "seed-connect-meta",
      createdAt: NOW - 26 * 86_400_000,
      undone: false,
    },
    {
      id: "log-2",
      accountId: "acc-meta-1",
      actorType: "system",
      actorId: "sync_service",
      actionType: "sync.initial_import",
      entityRef: "acc-meta-1",
      before: null,
      after: { campaigns: 2, adGroups: 2, ads: 3 },
      inverse: null,
      riskTier: "R0",
      idempotencyKey: "seed-import-1",
      createdAt: NOW - 26 * 86_400_000 + 60_000,
      undone: false,
    },
    {
      id: "log-3",
      accountId: "acc-meta-1",
      actorType: "ai_agent",
      actorId: "optimizer",
      actionType: "budget.change",
      entityRef: "camp-1",
      before: { dailyBudget: 650 },
      after: { dailyBudget: 800 },
      inverse: { dailyBudget: 650 },
      riskTier: "R2",
      idempotencyKey: "seed-budget-1",
      createdAt: NOW - 2 * 86_400_000,
      undone: false,
    },
  ];
  const log: ActionLogEntry[] = [];
  let prev: ActionLogEntry | null = null;
  for (const entry of base) {
    const chained = chainEntry(prev, entry);
    log.push(chained);
    prev = chained;
  }
  return log;
}

export function makeSeedState(): AdsState {
  const insights: InsightRow[] = [
    ...generateInsights({ campaignId: "camp-1", accountId: "acc-meta-1", dailyBudget: 800, cpm: 118, ctr: 0.016, cvr: 0.12, avgDeal: 18000, activeRatio: 0.95 }, 30),
    ...generateInsights({ campaignId: "camp-2", accountId: "acc-meta-1", dailyBudget: 400, cpm: 86, ctr: 0.011, cvr: 0.05, avgDeal: 12000, activeRatio: 0.9 }, 30),
    ...generateInsights({ campaignId: "camp-3", accountId: "acc-meta-2", dailyBudget: 600, cpm: 132, ctr: 0.013, cvr: 0.09, avgDeal: 9000, activeRatio: 0.65 }, 30),
  ];
  return {
    version: 1,
    connections: seedConnections,
    accounts: seedAccounts,
    assets: seedAssets,
    drafts: [],
    campaigns: seedCampaigns,
    adGroups: seedAdGroups,
    ads: seedAds,
    keywords: seedKeywords,
    insights,
    recommendations: seedRecommendations,
    rules: [
      {
        id: "rule-1",
        name: "Pause ad set if CPL > ₹1,500 for 3 days (≥ 50 clicks)",
        scope: { platform: null, accountId: null },
        condition: { metric: "cpl", op: "gt", value: 1500, windowDays: 3, minClicks: 50 },
        action: { kind: "pause_campaign" },
        mode: "ask",
        riskTier: "R1",
        enabled: true,
      },
      {
        id: "rule-2",
        name: "Notify if daily spend > 120% of pacing",
        scope: { platform: null, accountId: null },
        condition: { metric: "spend", op: "gt", value: 120, windowDays: 1, minClicks: 0 },
        action: { kind: "notify" },
        mode: "notify",
        riskTier: "R0",
        enabled: true,
      },
      {
        id: "rule-3",
        name: "Add negative keywords from irrelevant search terms (≥ 20 clicks, 0 leads)",
        scope: { platform: "google", accountId: null },
        condition: { metric: "leads", op: "lt", value: 1, windowDays: 7, minClicks: 20 },
        action: { kind: "add_negative_keyword" },
        mode: "auto",
        riskTier: "R1",
        enabled: false,
      },
    ],
    guardrails: [
      {
        id: "guardrail-org",
        scope: "org",
        accountId: null,
        dailyCap: 5000,
        monthlyCap: 120000,
        maxBudgetChangePct: 20,
        autoApplyLowRisk: false,
      },
    ],
    actionLog: seedActionLog(),
    syncRuns: [
      {
        id: "sync-1",
        accountId: "acc-meta-1",
        kind: "insights",
        status: "ok",
        startedAt: NOW - 8 * 60_000,
        stats: { rows: 3, durationMs: 840 },
      },
    ],
    conversionMapping: { ...STAGE_EVENT_DEFAULTS },
    killSwitch: false,
    selectedAccountId: "acc-meta-1",
    templates: [],
    datasetGoals: {},
  };
}

// ─── Simulated Google connect fixtures (plan §4.3) ────────────────────────────

export const GOOGLE_CANDIDATES = [
  { externalId: "123-456-7890", name: "Cluvex Digital — Google Ads", currency: "INR", manager: "999-888-7777" },
  { externalId: "987-654-3210", name: "Cluvex Academy — Search", currency: "INR", manager: "999-888-7777" },
];

/** What the initial sync imports when a Google account is connected (plan §6.3). */
export function googleImportFixture(
  accountId: string,
  idx: number,
): { campaigns: Campaign[]; adGroups: AdGroup[]; ads: Ad[]; keywords: Keyword[]; assets: AdAsset[] } {
  const now = Date.now();
  const cId = `${accountId}-imported-${idx + 1}`;
  const campaigns: Campaign[] = [
    {
      id: cId,
      accountId,
      externalId: `gcmp_${idx}001122`,
      platform: "google",
      name: idx === 0 ? "Search — digital marketing agency" : "Search — webinar registrations",
      objective: idx === 0 ? "leads" : "traffic",
      status: "paused",
      deliveryStatus: "limited",
      healthIssues: ["imported"],
      dailyBudget: idx === 0 ? 700 : 500,
      startAt: now - 60 * 86_400_000,
      labels: ["imported"],
      managedByAi: false,
      imported: true,
      updatedAt: now - 2 * 86_400_000,
    },
  ];
  const adGroups: AdGroup[] = [
    mkAdGroup(`${cId}-ag1`, cId, idx === 0 ? "agency intent" : "webinar intent", "ad_group", campaigns[0].dailyBudget, "Maximize conversions", "India · English · Search network"),
  ];
  const ads: Ad[] = [
    mkAd(`${cId}-ad1`, `${cId}-ag1`, "Responsive search ad", idx === 0 ? "Digital marketing agency" : "Free webinar", "Headline and descriptions assembled by Google RSA.", "https://cluvex.com"),
  ];
  const keywords: Keyword[] = (idx === 0
    ? [["digital marketing agency", "phrase"], ["hire marketing agency", "exact"], ["facebook ads management", "phrase"]]
    : [["free webinar", "phrase"], ["marketing webinar", "exact"]]
  ).map(([text, matchType], i) => ({
    id: `${cId}-kw${i}`,
    adGroupId: `${cId}-ag1`,
    text,
    matchType: matchType as Keyword["matchType"],
    status: "active",
    bid: 40 + i * 15,
  }));
  const assets: AdAsset[] = [
    { id: `${cId}-conv`, accountId, type: "conversion_action", externalId: `gconv_${idx}555`, name: idx === 0 ? "Submit lead form" : "Webinar signup", status: "active" },
    { id: `${cId}-aud`, accountId, type: "audience", externalId: `gaud_${idx}777`, name: "Site visitors 30d", status: "active" },
  ];
  return { campaigns, adGroups, ads, keywords, assets };
}

export function googleInsightSpecs(accountId: string, idx: number): InsightSpec {
  return {
    campaignId: `${accountId}-imported-${idx + 1}`,
    accountId,
    dailyBudget: idx === 0 ? 700 : 500,
    cpm: idx === 0 ? 150 : 110,
    ctr: idx === 0 ? 0.045 : 0.032,
    cvr: idx === 0 ? 0.09 : 0.06,
    avgDeal: idx === 0 ? 21000 : 8000,
    activeRatio: 0.75,
  };
}

export const GENESIS = GENESIS_HASH;
