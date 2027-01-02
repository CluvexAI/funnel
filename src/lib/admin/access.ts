// The access record of each reseller workspace: which tools are on, what the quotas are, and whether the workspace is held
// (paused or blocked). Started from a preset (Trial or Active) and editable per reseller. Enforced on the server only.

import { docIO } from "@/lib/insforge/doc-store";
import type { AccountState } from "@/lib/auth/store";
import { balanceOf, hasBalanceRecord } from "@/lib/credits/store";

export const TOOLS = [
  { key: "lead-magnets", label: "Lead Magnets" }, { key: "pipeline", label: "Pipeline CRM" }, { key: "inbox", label: "Inbox" },
  { key: "contacts", label: "Contacts" }, { key: "client-portals", label: "Client Portals" }, { key: "courses", label: "Courses" },
  { key: "webinars", label: "Webinars" }, { key: "link-in-bio", label: "Link in Bio" }, { key: "calendar", label: "Calendar" },
  { key: "digital-products", label: "Digital Products" }, { key: "online-store", label: "Online Store" }, { key: "social-media", label: "Social Media" }, { key: "ai-audit", label: "AI Audit" }, { key: "lead-finder", label: "Lead Finder" }, { key: "ideal-persona", label: "Ideal Customer Persona" }, { key: "assistant", label: "Cluvex AI Assistant" },
  { key: "ai-ads", label: "AI Ads" }, { key: "analytics", label: "Analytics" }, { key: "tasks", label: "Tasks" },
  { key: "automation", label: "Automation" }, { key: "sales", label: "Record Sale and Sales Pipeline" }, { key: "settings", label: "Settings, payments and phone keys" },
  { key: "tool-library", label: "Tool Library (white-label client accounts)" },
  { key: "website-builder", label: "Website Builder" },
  { key: "logo-maker", label: "Logo Maker" },
  { key: "thumbnail-generator", label: "Thumbnail Generator (YouTube thumbnails; AI copy and AI backgrounds use credits)" },
  { key: "seo-geo", label: "SEO, AEO & GEO Optimizer" },
  { key: "outreach", label: "Outreach (email and LinkedIn sequences)" },
  { key: "reactivation", label: "Reactivation (win back quiet leads by text and email)" },
  { key: "vsl", label: "Video Sales Letter (AI Audit turned into a long video)" },
  { key: "ai-video", label: "AI Video Creation (shared Open-Higgsfield studio, uses the Company's provider keys)" },
  { key: "ai-voice-assistant", label: "AI Voice Assistant (shared Dograh voice-agent platform)" },
  { key: "ai-meeting", label: "AI Meeting (AI persona joins video calls; uses the Company's Recall meeting-bot account)" },
  { key: "whatsapp-automation", label: "WhatsApp Automation (wacrm: inbox, broadcasts, automations; each account has its own empty workspace)" },
  { key: "short-video-reels", label: "Short Video Reels (long video to captioned vertical clips; uses server compute and credits)" },
  { key: "ai-coding-agent", label: "AI Coding Agent (an AI writes and edits project files; spends the Company's model key and credits)" },
] as const;
export type ToolKey = (typeof TOOLS)[number]["key"];
export const TOOL_KEYS: string[] = TOOLS.map((t) => t.key);

export type Period = "day" | "month" | "total";
export interface QuotaRule { tool: string; limit: number; period: Period }

export interface Preset { tools: Record<string, boolean>; quotas: QuotaRule[]; startingCredits: number; mayTopUp: boolean }
export interface Hold { kind: "paused" | "blocked"; reason: string; at: number; by: string; prevAccountState: AccountState | null; prevResellerStatus: string | null }
export interface AccessRecord {
  preset: "trial" | "active";
  /** Per-reseller overrides on top of the preset. */
  tools?: Record<string, boolean>;
  quotas?: QuotaRule[];
  hold?: Hold | null;
  updatedAt: number;
}
interface Db { version: 1; presets: { trial: Preset; active: Preset }; records: Record<string, AccessRecord> }

/** Every tool is on, except those that spend the Company's own provider accounts: the admin switches those on for a reseller. */
/** Not finished yet: off even for presets saved before the tool existed, until an admin switches it on. */
const NOT_LAUNCHED: Record<string, boolean> = { reactivation: false };
const OFF_BY_DEFAULT: readonly string[] = [...Object.keys(NOT_LAUNCHED), "ai-video", "ai-voice-assistant", "ai-meeting", "short-video-reels", "ai-coding-agent"];
const allOn = (): Record<string, boolean> => Object.fromEntries(TOOL_KEYS.map((k) => [k, !OFF_BY_DEFAULT.includes(k)]));
/** The daily limits that used to live in code are the Trial preset's default quotas, so nothing changes for anyone. */
export const DEFAULT_PRESETS = (): Db["presets"] => ({
  trial: { tools: allOn(), quotas: [{ tool: "lead-finder", limit: 100, period: "day" }, { tool: "ai-audit", limit: 10, period: "day" }, { tool: "ai-audit-deep", limit: 3, period: "day" }, { tool: "seo-geo-scan", limit: 10, period: "day" }, { tool: "seo-geo-scan-deep", limit: 3, period: "day" }, { tool: "seo-geo-fix", limit: 10, period: "day" }, { tool: "seo-geo-content", limit: 15, period: "day" }, { tool: "seo-geo-page", limit: 30, period: "day" }, { tool: "seo-geo-techcheck", limit: 30, period: "day" }, { tool: "seo-geo-keywords", limit: 20, period: "day" }, { tool: "client-portals", limit: 5, period: "total" }, { tool: "link-in-bio", limit: 3, period: "total" }, { tool: "online-store", limit: 1, period: "total" }], startingCredits: 100, mayTopUp: true },
  active: { tools: allOn(), quotas: [{ tool: "lead-finder", limit: 100, period: "day" }, { tool: "ai-audit", limit: 10, period: "day" }, { tool: "ai-audit-deep", limit: 3, period: "day" }, { tool: "seo-geo-scan", limit: 10, period: "day" }, { tool: "seo-geo-scan-deep", limit: 3, period: "day" }, { tool: "seo-geo-fix", limit: 10, period: "day" }, { tool: "seo-geo-content", limit: 15, period: "day" }, { tool: "seo-geo-page", limit: 30, period: "day" }, { tool: "seo-geo-techcheck", limit: 30, period: "day" }, { tool: "seo-geo-keywords", limit: 20, period: "day" }], startingCredits: 500, mayTopUp: true },
});

const io = docIO("admin-access", "ADMIN_ACCESS_PATH", "admin-access-store.json");

function load(): Db {
  const raw = io.read() as Partial<Db> | null;
  const d = DEFAULT_PRESETS();
  return {
    version: 1,
    presets: { trial: { ...d.trial, ...(raw?.presets?.trial ?? {}) }, active: { ...d.active, ...(raw?.presets?.active ?? {}) } },
    records: raw?.records && typeof raw.records === "object" ? (raw.records as Record<string, AccessRecord>) : {},
  };
}
const save = (db: Db) => io.write(db);

export const getPresets = (): Db["presets"] => load().presets;

const cleanTools = (t: Record<string, unknown>): Record<string, boolean> =>
  Object.fromEntries(Object.entries(t).filter(([k, v]) => TOOL_KEYS.includes(k) && typeof v === "boolean")) as Record<string, boolean>;

export function cleanQuotas(q: unknown): QuotaRule[] {
  if (!Array.isArray(q)) return [];
  return q.flatMap((r) => {
    const x = r as Partial<QuotaRule>;
    return x && TOOL_KEYS.includes(String(x.tool)) && ["day", "month", "total"].includes(String(x.period)) && typeof x.limit === "number" && x.limit >= 0
      ? [{ tool: String(x.tool), limit: Math.floor(x.limit), period: x.period as Period }] : [];
  }).slice(0, 100);
}

export function savePreset(name: "trial" | "active", p: Partial<Preset>): Preset {
  const db = load();
  const cur = db.presets[name];
  db.presets[name] = {
    tools: p.tools ? { ...cur.tools, ...cleanTools(p.tools) } : cur.tools,
    quotas: p.quotas ? cleanQuotas(p.quotas) : cur.quotas,
    startingCredits: typeof p.startingCredits === "number" && p.startingCredits >= 0 ? Math.floor(p.startingCredits) : cur.startingCredits,
    mayTopUp: typeof p.mayTopUp === "boolean" ? p.mayTopUp : cur.mayTopUp,
  };
  save(db);
  return db.presets[name];
}

export const presetForState = (s: AccountState | null | undefined): "trial" | "active" => (s === "paid" ? "active" : "trial");

export function getRecord(ws: string, state?: AccountState | null): AccessRecord {
  return load().records[ws] ?? { preset: presetForState(state), updatedAt: 0 };
}

export function updateRecord(ws: string, patch: Partial<AccessRecord>, state?: AccountState | null, now = Date.now()): AccessRecord {
  const db = load();
  const cur = db.records[ws] ?? { preset: presetForState(state), updatedAt: 0 };
  const next: AccessRecord = {
    ...cur,
    ...(patch.preset ? { preset: patch.preset } : {}),
    ...(patch.tools ? { tools: { ...(cur.tools ?? {}), ...cleanTools(patch.tools) } } : {}),
    ...(patch.quotas ? { quotas: cleanQuotas(patch.quotas) } : {}),
    ...("hold" in patch ? { hold: patch.hold ?? null } : {}),
    updatedAt: now,
  };
  db.records[ws] = next;
  save(db);
  return next;
}

/** Messages a day. Saved presets predate the tool, so the limit is added when they name none; a saved rule for it wins. */
const withReactivationLimit = (quotas: QuotaRule[], preset: "trial" | "active"): QuotaRule[] =>
  quotas.some((r) => r.tool === "reactivation") ? quotas : [...quotas, { tool: "reactivation", limit: preset === "trial" ? 100 : 500, period: "day" }];

export interface Resolved { tools: Record<string, boolean>; quotas: QuotaRule[]; hold: Hold | null; preset: "trial" | "active"; startingCredits: number; mayTopUp: boolean }

/** The record merged over its preset: what the server actually enforces. */
export function resolveAccess(ws: string, state?: AccountState | null): Resolved {
  const db = load();
  const rec = db.records[ws] ?? { preset: presetForState(state), updatedAt: 0 };
  const p = db.presets[rec.preset];
  return { tools: { ...NOT_LAUNCHED, ...p.tools, ...(rec.tools ?? {}) }, quotas: withReactivationLimit(rec.quotas ?? p.quotas, rec.preset), hold: rec.hold ?? null, preset: rec.preset, startingCredits: p.startingCredits, mayTopUp: p.mayTopUp };
}

export const heldKind = (ws: string | null): "paused" | "blocked" | null => (ws ? load().records[ws]?.hold?.kind ?? null : null);
export const listRecords = (): Record<string, AccessRecord> => load().records;

// ─── Which tool does a path belong to? ──────────────────────────────────────

const PAGE_TOOLS: [string, string][] = [
  ["/lead-magnets", "lead-magnets"], ["/pipeline", "pipeline"], ["/funnel-crm", "pipeline"], ["/inbox", "inbox"], ["/contacts", "contacts"], ["/client-portals", "client-portals"],
  ["/courses", "courses"], ["/webinars", "webinars"], ["/link-in-bio", "link-in-bio"], ["/calendar", "calendar"], ["/digital-products", "digital-products"], ["/online-store", "online-store"], ["/social-media", "social-media"],
  ["/ai-audit", "ai-audit"], ["/ideal-persona", "ideal-persona"], ["/assistant", "assistant"], ["/lead-finder", "lead-finder"], ["/ai-ads", "ai-ads"], ["/analytics", "analytics"], ["/tasks", "tasks"],
  ["/automation", "automation"], ["/record-sale", "sales"], ["/sales-pipeline", "sales"], ["/settings", "settings"], ["/website-builder", "website-builder"], ["/logo-maker", "logo-maker"], ["/thumbnail-generator", "thumbnail-generator"], ["/seo-geo", "seo-geo"], ["/outreach", "outreach"], ["/reactivation", "reactivation"], ["/vsl", "vsl"], ["/ai-video", "ai-video"], ["/ai-voice-assistant", "ai-voice-assistant"], ["/ai-meeting", "ai-meeting"], ["/whatsapp-automation", "whatsapp-automation"], ["/short-video-reels", "short-video-reels"], ["/ai-coding-agent", "ai-coding-agent"],
];
const API_TOOLS: [string, string][] = [
  ["/api/crm", "pipeline"], ["/api/funnel-crm", "pipeline"], ["/api/inbox", "inbox"], ["/api/client-portals", "client-portals"], ["/api/snapshots", "client-portals"], ["/api/courses", "courses"], ["/api/webinars", "webinars"],
  ["/api/booking", "calendar"], ["/api/online-store", "online-store"], ["/api/social", "social-media"], ["/api/link-in-bio", "link-in-bio"], ["/api/ai-audit", "ai-audit"], ["/api/ideal-persona", "ideal-persona"], ["/api/assistant", "assistant"], ["/api/lead-finder", "lead-finder"], ["/api/digital-products", "digital-products"],
  ["/api/facebook", "ai-ads"], ["/api/google", "ai-ads"], ["/api/voice-keys", "settings"], ["/api/twilio", "settings"], ["/api/settings", "settings"],
  ["/api/sync/funnels", "lead-magnets"], ["/api/sync/builder-docs", "lead-magnets"], ["/api/sync/builder-installs", "lead-magnets"], ["/api/sync/magnet-slugs", "lead-magnets"],
  ["/api/websites", "website-builder"], ["/api/logos", "logo-maker"], ["/api/thumbnails", "thumbnail-generator"], ["/api/seo-geo", "seo-geo"], ["/api/outreach", "outreach"], ["/api/reactivation", "reactivation"], ["/api/vsl", "vsl"], ["/api/ai-video", "ai-video"], ["/api/ai-voice", "ai-voice-assistant"], ["/api/ai-meeting", "ai-meeting"], ["/api/whatsapp-automation", "whatsapp-automation"], ["/api/short-reels", "short-video-reels"], ["/api/ai-coding", "ai-coding-agent"], ["/api/sync/ai-ads", "ai-ads"], ["/api/sync/agency-logo", "settings"], ["/api/sync/agency-brand", "settings"],
];
const hit = (path: string, base: string) => path === base || path.startsWith(`${base}/`);
/** The tool a console page or owner API path belongs to; null = always available (Apps, Account, Reselling, ...). */
export const toolForPath = (pathname: string): string | null => [...PAGE_TOOLS, ...API_TOOLS].find(([p]) => hit(pathname, p))?.[1] ?? null;

/** Outreach is open only to a reseller workspace that holds at least this many credits (the Company is never limited). */
export { OUTREACH_MIN_CREDITS } from "@/lib/credits/limits";
import { OUTREACH_MIN_CREDITS } from "@/lib/credits/limits";
export const OUTREACH_CREDITS_MESSAGE = `Outreach needs at least ${OUTREACH_MIN_CREDITS.toLocaleString("en-US")} credits. Top up your credits to use it.`;

/** Reason a reseller workspace may not use this path, or null. Only meaningful for resellers. */
export function accessRefusal(ws: string | null, state: AccountState | null | undefined, pathname: string): string | null {
  if (!ws) return null;
  const a = resolveAccess(ws, state);
  if (a.hold) return a.hold.kind === "blocked" ? "This account is blocked." : "This account is paused.";
  const tool = toolForPath(pathname);
  if (tool && a.tools[tool] === false) return "This tool is switched off for your account.";
  if (tool === "outreach" && (hasBalanceRecord(ws) ? balanceOf(ws) : a.startingCredits) < OUTREACH_MIN_CREDITS) return OUTREACH_CREDITS_MESSAGE;
  return null;
}
