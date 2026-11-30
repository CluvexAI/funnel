// Social Media app, phase 2+: templates, recurring posts, bulk upload (CSV), audience profiles, statistics and invite links. Pure rules, no storage, no network.
import { LIMITS, POST_TYPES, cleanPost, cleanUrl, postDate, type PlatformKey, type PostType, type SocialAccount, type SocialPost } from "./shared";

export interface PostTemplate { id: string; brandId: string; name: string; caption: string; link: string; type: PostType; createdAt: number }
export interface AudienceProfile { id: string; brandId: string; name: string; industry: string; location: string; jobTitle: string; companySize: string; painPoints: string; source: "ai" | "manual" }
export type Frequency = "daily" | "weekly" | "monthly";
export interface RecurringRule {
  id: string; brandId: string; caption: string; link: string; mediaUrls: string[]; type: PostType; accountIds: string[];
  frequency: Frequency;
  /** The first time it goes out (ms). Later ones follow every day, week or month at the same UTC time. */
  startsAt: number;
  endsAt: number | null;
  status: "active" | "paused";
  /** Posts made so far. */
  postsCount: number;
  /** Occurrences up to this time are already made. */
  madeUntil: number;
  createdAt: number;
}
export interface InviteLink { id: string; brandId: string; tokenHash: string; expiresAt: number; usedAt: number | null; revokedAt: number | null; createdAt: number }

export const LIMITS2 = { templates: 100, recurring: 50, icps: 20, invites: 100, importRows: 500, importBytes: 2_000_000, horizonDays: 14, inviteDays: 7 } as const;

const text = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

export function cleanTemplate(input: unknown): { ok: true; value: Pick<PostTemplate, "name" | "caption" | "link" | "type"> } | { ok: false; error: string } {
  const t = (input ?? {}) as Record<string, unknown>;
  const name = text(t.name, LIMITS.name);
  const caption = text(t.caption, LIMITS.caption);
  if (!name) return { ok: false, error: "Give the template a name." };
  if (!caption) return { ok: false, error: "A template needs a caption." };
  const link = cleanUrl(t.link);
  if (t.link && !link) return { ok: false, error: "The link must be a web address starting with http:// or https://." };
  return { ok: true, value: { name, caption, link, type: (POST_TYPES as readonly unknown[]).includes(t.type) ? (t.type as PostType) : "native" } };
}

/** An audience profile (ICP), with the field limits of the plan. */
export function cleanIcp(input: unknown, source: "ai" | "manual" = "manual"): { ok: true; value: Omit<AudienceProfile, "id" | "brandId"> } | { ok: false; error: string } {
  const t = (input ?? {}) as Record<string, unknown>;
  const name = text(t.name, 100);
  if (!name) return { ok: false, error: "Give the profile a name." };
  return { ok: true, value: { name, industry: text(t.industry, 200), location: text(t.location, 200), jobTitle: text(t.jobTitle, 200), companySize: text(t.companySize, 200), painPoints: text(t.painPoints, 500), source } };
}

type RuleInput = Omit<RecurringRule, "id" | "brandId" | "postsCount" | "madeUntil" | "createdAt" | "status">;
export function cleanRecurring(input: unknown, accounts: readonly SocialAccount[]): { ok: true; value: RuleInput } | { ok: false; error: string } {
  const r = (input ?? {}) as Record<string, unknown>;
  const startsAt = typeof r.startsAt === "number" ? r.startsAt : Date.parse(String(r.startsAt ?? ""));
  if (!Number.isFinite(startsAt)) return { ok: false, error: "Choose when the first post goes out." };
  const frequency = (["daily", "weekly", "monthly"] as const).find((f) => f === r.frequency);
  if (!frequency) return { ok: false, error: "Choose how often it repeats." };
  const p = cleanPost({ caption: r.caption, link: r.link, mediaUrls: r.mediaUrls, type: r.type, accountIds: r.accountIds }, accounts);
  if (!p.ok) return p;
  if (!p.value.accountIds.length) return { ok: false, error: "Choose at least one account." };
  let endsAt: number | null = null;
  if (r.endsAt !== undefined && r.endsAt !== null && r.endsAt !== "") {
    endsAt = typeof r.endsAt === "number" ? r.endsAt : Date.parse(String(r.endsAt));
    if (!Number.isFinite(endsAt)) return { ok: false, error: "That end date is not valid." };
    if (endsAt < startsAt) return { ok: false, error: "The end date must be after the first post." };
  }
  return { ok: true, value: { caption: p.value.caption, link: p.value.link, mediaUrls: p.value.mediaUrls, type: p.value.type, accountIds: p.value.accountIds, frequency, startsAt: Math.round(startsAt), endsAt: endsAt === null ? null : Math.round(endsAt) } };
}

const DAYMS = 86_400_000;

/** The times a rule goes out in [from, to]: every day, every 7 days, or the same UTC day of each month (a shorter month uses its last day). */
export function expandRecurrence(rule: Pick<RecurringRule, "frequency" | "startsAt" | "endsAt">, from: number, to: number, cap = 400): number[] {
  const out: number[] = [];
  const end = rule.endsAt === null ? to : Math.min(to, rule.endsAt);
  if (rule.frequency === "monthly") {
    const s = new Date(rule.startsAt);
    for (let m = 0; out.length < cap; m++) {
      const first = Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + m, 1, s.getUTCHours(), s.getUTCMinutes(), s.getUTCSeconds());
      const days = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + m + 1, 0)).getUTCDate();
      const t = first + (Math.min(s.getUTCDate(), days) - 1) * DAYMS;
      if (t > end) break;
      if (t >= from && t >= rule.startsAt) out.push(t);
    }
    return out;
  }
  const step = rule.frequency === "daily" ? DAYMS : 7 * DAYMS;
  let t = rule.startsAt;
  if (t < from) t += Math.ceil((from - t) / step) * step;
  for (; t <= end && out.length < cap; t += step) out.push(t);
  return out;
}

// ─── Bulk upload (CSV): the basic format is date, text, link, media ─────────────────────────────────────

/** One record per row. Quotes, doubled quotes, and commas or line breaks inside quotes are handled. */
export function parseCsv(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const s = input.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

export interface ImportRow { line: number; ok: boolean; error: string; value?: { caption: string; link: string; mediaUrls: string[]; scheduledAt: number } }

/** Checks every row of a basic-format file against the accounts it will go to. A header row is skipped. A date in the past is an error. */
export function checkImport(csv: string, accounts: readonly SocialAccount[], accountIds: readonly string[], now: number): { rows: ImportRow[]; error: string } {
  if (csv.length > LIMITS2.importBytes) return { rows: [], error: "The file is too large." };
  const records = parseCsv(csv);
  if (!records.length) return { rows: [], error: "The file has no rows." };
  const header = records[0].map((c) => c.trim().toLowerCase());
  const hasHeader = header[0] === "date" || header.includes("text");
  const body = hasHeader ? records.slice(1) : records;
  if (body.length > LIMITS2.importRows) return { rows: [], error: `A file can have up to ${LIMITS2.importRows} rows.` };
  const rows = body.map((r, i): ImportRow => {
    const line = i + 1 + (hasHeader ? 1 : 0);
    const [date, caption, link, media] = [r[0] ?? "", r[1] ?? "", r[2] ?? "", r[3] ?? ""].map((c) => c.trim());
    const when = Date.parse(date);
    if (!Number.isFinite(when)) return { line, ok: false, error: "The date is not valid (use for example 2026-12-01 10:00)." };
    if (when <= now) return { line, ok: false, error: "The date is in the past." };
    const c = cleanPost({ caption, link, mediaUrls: media ? media.split(/[\s|;]+/) : [], accountIds: [...accountIds], scheduledAt: when }, accounts);
    return c.ok
      ? { line, ok: true, error: "", value: { caption: c.value.caption, link: c.value.link, mediaUrls: c.value.mediaUrls, scheduledAt: when } }
      : { line, ok: false, error: c.error };
  });
  return { rows, error: "" };
}

export const SAMPLE_CSV = "date,text,link,media\n2026-12-01 10:00,Our new menu is here!,https://example.com/menu,https://example.com/menu.jpg\n2026-12-02 18:30,Thank you for 1000 followers,,\n";

// ─── Statistics ─────────────────────────────────────────────────────────────

export interface PeriodStats { posts: number; published: number; scheduled: number; failed: number; byPlatform: Record<string, number> }

function periodStats(posts: readonly SocialPost[], accounts: readonly SocialAccount[], from: number, to: number, accountIds: readonly string[]): PeriodStats {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const s: PeriodStats = { posts: 0, published: 0, scheduled: 0, failed: 0, byPlatform: {} };
  for (const p of posts) {
    const d = p.publishedAt ?? postDate(p);
    if (d < from || d > to) continue;
    if (accountIds.length && !p.accountIds.some((id) => accountIds.includes(id))) continue;
    s.posts++;
    if (p.status === "published") s.published++;
    if (p.status === "scheduled") s.scheduled++;
    if (p.status === "failed") s.failed++;
    for (const plat of new Set(p.accountIds.map((id) => byId.get(id)?.platform).filter((x): x is PlatformKey => !!x))) s.byPlatform[plat] = (s.byPlatform[plat] ?? 0) + 1;
  }
  return s;
}

/** The period [from, to] against the period of the same length just before it. Likes, followers, impressions and comments come from the platforms, which test accounts do not have. */
export function computeStats(posts: readonly SocialPost[], accounts: readonly SocialAccount[], from: number, to: number, accountIds: readonly string[] = []) {
  const len = Math.max(1, to - from);
  return { current: periodStats(posts, accounts, from, to, accountIds), previous: periodStats(posts, accounts, from - len - 1, from - 1, accountIds), fromPlatforms: false as const };
}
export type StatsResult = ReturnType<typeof computeStats>;
