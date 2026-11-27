// Social Media AI: persistence, one document per workspace (.data/social-ai-store.json for the agency, a separate file for each reseller). Holds the company and product details, the ideal customer
// profiles, the voice card, the trend signals and opportunities, the drafted candidates and the per-brand settings. Everything runs inside the signed-in account's workspace (ownerRoute).

import { ambientDoc } from "@/lib/workspace-context";
import { newId } from "@/lib/webinars/shared";
import { getBrand } from "@/lib/social/store";
import type { PlatformKey } from "@/lib/social/shared";
import {
  DEFAULT_WEIGHTS, LIMITS_AI, cleanCompany, cleanIcp, cleanProduct, cleanVoice, sameIcp,
  type CompanyProfile, type Critique, type Freshness, type HardFail, type HookType, type Icp, type ProductDetails, type Signals, type VoiceProfile, type Weights,
} from "./rules";

export interface TrendSignal { id: string; brandId: string; icpId: string; lens: string; topic: string; whyNow: string; sourceUrls: string[]; publishedAt: number | null; freshness: Freshness; capturedAt: number; live: boolean }
export interface Opportunity {
  id: string; brandId: string; icpId: string; signalId: string; title: string; why: string; signals: Signals; potential: number; confidence: "low" | "medium" | "high";
  sourceUrls: string[]; freshness: Freshness; live: boolean; status: "new" | "drafted" | "dismissed"; createdAt: number;
}
export interface Candidate {
  id: string; brandId: string; opportunityId: string; icpId: string; platform: PlatformKey; hookType: HookType; hooks: { type: HookType; text: string }[]; text: string; hashtags: string[]; cta: string;
  visualBrief: string; altText: string; critique: Critique | null; total: number; loops: number; toneScore: number; blocked: HardFail[]; potential: number;
  status: "draft" | "sent" | "rejected"; postId: string | null; rejectReason: string; createdAt: number;
}
export interface AiSettings { brandId: string; weeklyAuto: boolean; weights: Weights; threshold: number; toneThreshold: number; scanCacheHours: number; lastScanAt: number | null; lastAutoAt: number | null; bannedClaims: string[] }

interface Db {
  version: 1; companies: CompanyProfile[]; products: ProductDetails[]; icps: Icp[]; voices: VoiceProfile[]; signals: TrendSignal[]; opportunities: Opportunity[]; candidates: Candidate[]; settings: AiSettings[];
}
const empty = (): Db => ({ version: 1, companies: [], products: [], icps: [], voices: [], signals: [], opportunities: [], candidates: [], settings: [] });
const io = ambientDoc("social-ai", "SOCIAL_AI_STORE_PATH", "social-ai-store.json");

export function readAi(): Db {
  try {
    const raw = io.read() as Partial<Db> | null | undefined;
    if (!raw || typeof raw !== "object") return empty();
    const a = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
    return { version: 1, companies: a(raw.companies), products: a(raw.products), icps: a(raw.icps), voices: a(raw.voices), signals: a(raw.signals), opportunities: a(raw.opportunities), candidates: a(raw.candidates), settings: a(raw.settings) };
  } catch { return empty(); }
}
export function mutateAi<T>(fn: (db: Db) => T): T {
  const db = readAi();
  const before = JSON.stringify(db);
  const r = fn(db);
  if (JSON.stringify(db) !== before) io.write(db);
  return r;
}

const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
export type Result<T> = { ok: true; value: T } | { ok: false; error: string; status: 400 | 404 | 409 };
const fail = (error: string, status: 400 | 404 | 409 = 400): { ok: false; error: string; status: 400 | 404 | 409 } => ({ ok: false, error, status });
const known = (brandId: string) => getBrand(brandId) !== null;

// ─── Company and product ────────────────────────────────────────────────────

export const getCompany = (brandId: string): CompanyProfile | null => copy(readAi().companies.find((c) => c.brandId === brandId) ?? null);
export const getProduct = (brandId: string): ProductDetails | null => copy(readAi().products.find((p) => p.brandId === brandId) ?? null);

export function saveCompany(brandId: string, input: unknown, now = Date.now()): Result<CompanyProfile> {
  const c = cleanCompany(input);
  if (!c.ok) return fail(c.error);
  if (!known(brandId)) return fail("Brand not found.", 404);
  return mutateAi((db) => {
    const row: CompanyProfile = { brandId, ...c.value, updatedAt: now };
    const i = db.companies.findIndex((x) => x.brandId === brandId);
    if (i >= 0) db.companies[i] = row; else db.companies.push(row);
    return { ok: true as const, value: copy(row) };
  });
}

export function saveProduct(brandId: string, input: unknown, now = Date.now()): Result<ProductDetails> {
  const c = cleanProduct(input);
  if (!c.ok) return fail(c.error);
  if (!known(brandId)) return fail("Brand not found.", 404);
  return mutateAi((db) => {
    const row: ProductDetails = { brandId, ...c.value, updatedAt: now };
    const i = db.products.findIndex((x) => x.brandId === brandId);
    if (i >= 0) db.products[i] = row; else db.products.push(row);
    return { ok: true as const, value: copy(row) };
  });
}

// ─── ICPs ───────────────────────────────────────────────────────────────────

export const listIcps = (brandId: string, includeArchived = false): Icp[] => copy(readAi().icps.filter((i) => i.brandId === brandId && (includeArchived || i.status === "active")));

/** Adds profiles (a person's or the AI's). A profile that is the same audience as one already saved is skipped, not duplicated. The first active profile becomes primary. */
export function addIcps(brandId: string, inputs: unknown[], source: "ai" | "manual", now = Date.now()): Result<{ added: Icp[]; skipped: number }> {
  if (!known(brandId)) return fail("Brand not found.", 404);
  const cleaned: Extract<ReturnType<typeof cleanIcp>, { ok: true }>["value"][] = [];
  for (const input of inputs) {
    const c = cleanIcp(input, source);
    if (!c.ok) return fail(c.error);
    cleaned.push(c.value);
  }
  return mutateAi((db) => {
    const mine = db.icps.filter((i) => i.brandId === brandId && i.status === "active");
    const added: Icp[] = [];
    let skipped = 0;
    for (const v of cleaned) {
      if ([...mine, ...added].some((x) => sameIcp(x, v))) { skipped++; continue; }
      if (mine.length + added.length >= LIMITS_AI.icps) return fail(`You can have up to ${LIMITS_AI.icps} audience profiles. Archive one first.`, 409);
      added.push({ id: newId("ic"), brandId, ...v, primary: mine.length + added.length === 0, status: "active", createdAt: now });
    }
    db.icps.push(...added);
    return { ok: true as const, value: { added: copy(added), skipped } };
  });
}

export function updateIcp(brandId: string, id: string, input: unknown): Result<Icp> {
  const c = cleanIcp(input, "manual");
  if (!c.ok) return fail(c.error);
  return mutateAi((db) => {
    const i = db.icps.find((x) => x.id === id && x.brandId === brandId);
    if (!i) return fail("Profile not found.", 404);
    Object.assign(i, c.value, { source: i.source });
    return { ok: true as const, value: copy(i) };
  });
}

export function setPrimaryIcp(brandId: string, id: string): Result<true> {
  return mutateAi((db) => {
    const t = db.icps.find((x) => x.id === id && x.brandId === brandId && x.status === "active");
    if (!t) return fail("Profile not found.", 404);
    for (const i of db.icps) if (i.brandId === brandId) i.primary = i.id === id;
    return { ok: true as const, value: true as const };
  });
}

export function archiveIcp(brandId: string, id: string): Result<true> {
  return mutateAi((db) => {
    const t = db.icps.find((x) => x.id === id && x.brandId === brandId);
    if (!t) return fail("Profile not found.", 404);
    t.status = "archived"; t.primary = false;
    const next = db.icps.find((x) => x.brandId === brandId && x.status === "active");
    if (next && !db.icps.some((x) => x.brandId === brandId && x.primary)) next.primary = true;
    return { ok: true as const, value: true as const };
  });
}

export function duplicateIcp(brandId: string, id: string, now = Date.now()): Result<Icp> {
  return mutateAi((db) => {
    const t = db.icps.find((x) => x.id === id && x.brandId === brandId);
    if (!t) return fail("Profile not found.", 404);
    if (db.icps.filter((x) => x.brandId === brandId && x.status === "active").length >= LIMITS_AI.icps) return fail(`You can have up to ${LIMITS_AI.icps} audience profiles.`, 409);
    const c: Icp = { ...copy(t), id: newId("ic"), name: `${t.name} (copy)`.slice(0, 100), primary: false, status: "active", createdAt: now };
    db.icps.push(c);
    return { ok: true as const, value: copy(c) };
  });
}

export function deleteIcp(brandId: string, id: string): Result<true> {
  return mutateAi((db) => {
    if (!db.icps.some((x) => x.id === id && x.brandId === brandId)) return fail("Profile not found.", 404);
    db.icps = db.icps.filter((x) => x.id !== id);
    return { ok: true as const, value: true as const };
  });
}

// ─── Voice ──────────────────────────────────────────────────────────────────

export const getVoice = (brandId: string): VoiceProfile | null => copy(readAi().voices.find((v) => v.brandId === brandId) ?? null);

/** Saves the voice card. A change by a person is an approval of the card. `measured` fields (from posts) are only a suggestion until saved here. */
export function saveVoice(brandId: string, input: unknown, now = Date.now()): Result<VoiceProfile> {
  const c = cleanVoice(input);
  if (!c.ok) return fail(c.error);
  if (!known(brandId)) return fail("Brand not found.", 404);
  return mutateAi((db) => {
    const old = db.voices.find((v) => v.brandId === brandId);
    const row: VoiceProfile = { brandId, ...c.value, approvedAt: now, drift: old?.drift ?? null, updatedAt: now };
    const i = db.voices.findIndex((v) => v.brandId === brandId);
    if (i >= 0) db.voices[i] = row; else db.voices.push(row);
    return { ok: true as const, value: copy(row) };
  });
}

export function recordDrift(brandId: string, score: number, now = Date.now()): void {
  mutateAi((db) => { const v = db.voices.find((x) => x.brandId === brandId); if (v) v.drift = { score, updatedAt: now }; });
}

// ─── Settings ───────────────────────────────────────────────────────────────

export const defaultSettings = (brandId: string): AiSettings => ({ brandId, weeklyAuto: false, weights: { ...DEFAULT_WEIGHTS }, threshold: 70, toneThreshold: 65, scanCacheHours: 12, lastScanAt: null, lastAutoAt: null, bannedClaims: [] });
export const getSettings = (brandId: string): AiSettings => copy(readAi().settings.find((s) => s.brandId === brandId) ?? defaultSettings(brandId));

export function patchSettings(brandId: string, patch: Record<string, unknown>): Result<AiSettings> {
  if (!known(brandId)) return fail("Brand not found.", 404);
  return mutateAi((db) => {
    let s = db.settings.find((x) => x.brandId === brandId);
    if (!s) { s = defaultSettings(brandId); db.settings.push(s); }
    if (typeof patch.weeklyAuto === "boolean") s.weeklyAuto = patch.weeklyAuto;
    if (patch.threshold !== undefined) { const n = Number(patch.threshold); if (!Number.isFinite(n) || n < 40 || n > 95) return fail("The quality threshold is 40 to 95."); s.threshold = Math.round(n); }
    if (patch.toneThreshold !== undefined) { const n = Number(patch.toneThreshold); if (!Number.isFinite(n) || n < 30 || n > 95) return fail("The tone threshold is 30 to 95."); s.toneThreshold = Math.round(n); }
    if (patch.scanCacheHours !== undefined) { const n = Number(patch.scanCacheHours); if (!Number.isFinite(n) || n < 1 || n > 168) return fail("The scan cache is 1 to 168 hours."); s.scanCacheHours = Math.round(n); }
    if (Array.isArray(patch.bannedClaims)) s.bannedClaims = patch.bannedClaims.filter((x): x is string => typeof x === "string").map((x) => x.trim().slice(0, 100)).filter(Boolean).slice(0, 50);
    if (patch.weights && typeof patch.weights === "object") {
      const w = { ...s.weights };
      for (const k of Object.keys(DEFAULT_WEIGHTS) as (keyof Weights)[]) {
        const n = Number((patch.weights as Record<string, unknown>)[k]);
        if ((patch.weights as Record<string, unknown>)[k] !== undefined) { if (!Number.isFinite(n) || n < 0 || n > 100) return fail("A weight is 0 to 100."); w[k] = Math.round(n); }
      }
      if (w.painFit + w.momentum + w.hook + w.share + w.brandFit <= 0) return fail("At least one weight must be above zero.");
      s.weights = w;
    }
    return { ok: true as const, value: copy(s) };
  });
}

export function touchScan(brandId: string, now: number): void {
  mutateAi((db) => { let s = db.settings.find((x) => x.brandId === brandId); if (!s) { s = defaultSettings(brandId); db.settings.push(s); } s.lastScanAt = now; });
}
export function touchAuto(brandId: string, now: number): void {
  mutateAi((db) => { let s = db.settings.find((x) => x.brandId === brandId); if (!s) { s = defaultSettings(brandId); db.settings.push(s); } s.lastAutoAt = now; });
}

// ─── Signals and opportunities ──────────────────────────────────────────────

export const listOpportunities = (brandId: string, status?: Opportunity["status"]): Opportunity[] =>
  copy(readAi().opportunities.filter((o) => o.brandId === brandId && (!status || o.status === status))).sort((a, b) => b.potential - a.potential);
export const getOpportunity = (brandId: string, id: string): Opportunity | null => copy(readAi().opportunities.find((o) => o.id === id && o.brandId === brandId) ?? null);
export const listSignals = (brandId: string): TrendSignal[] => copy(readAi().signals.filter((s) => s.brandId === brandId)).sort((a, b) => b.capturedAt - a.capturedAt);

/** A new scan replaces the brand's signals and the opportunities nobody acted on; drafted and dismissed ones are kept (at most 100 opportunities). */
export function saveScan(brandId: string, signals: Omit<TrendSignal, "id" | "brandId">[], opportunities: Omit<Opportunity, "id" | "brandId" | "status" | "createdAt" | "signalId">[] & { signalIndex?: number }[], now = Date.now()): { signals: TrendSignal[]; opportunities: Opportunity[] } {
  return mutateAi((db) => {
    const sigs: TrendSignal[] = signals.map((s) => ({ id: newId("ts"), brandId, ...s }));
    db.signals = [...db.signals.filter((s) => s.brandId !== brandId), ...sigs].slice(-400);
    db.opportunities = db.opportunities.filter((o) => o.brandId !== brandId || o.status !== "new");
    const made: Opportunity[] = (opportunities as unknown as (Omit<Opportunity, "id" | "brandId" | "status" | "createdAt" | "signalId"> & { signalIndex: number })[]).map((o) => {
      const { signalIndex, ...rest } = o;
      return { id: newId("op"), brandId, status: "new" as const, createdAt: now, signalId: sigs[signalIndex]?.id ?? "", ...rest };
    });
    db.opportunities.push(...made);
    const mine = db.opportunities.filter((o) => o.brandId === brandId).sort((a, b) => b.createdAt - a.createdAt);
    if (mine.length > 100) { const drop = new Set(mine.slice(100).map((o) => o.id)); db.opportunities = db.opportunities.filter((o) => !drop.has(o.id)); }
    return { signals: copy(sigs), opportunities: copy(made) };
  });
}

export function setOpportunityStatus(brandId: string, id: string, status: Opportunity["status"]): Result<Opportunity> {
  return mutateAi((db) => {
    const o = db.opportunities.find((x) => x.id === id && x.brandId === brandId);
    if (!o) return fail("Opportunity not found.", 404);
    o.status = status;
    return { ok: true as const, value: copy(o) };
  });
}

// ─── Candidates ─────────────────────────────────────────────────────────────

export const listCandidates = (brandId: string): Candidate[] => copy(readAi().candidates.filter((c) => c.brandId === brandId)).sort((a, b) => b.createdAt - a.createdAt);
export const getCandidate = (brandId: string, id: string): Candidate | null => copy(readAi().candidates.find((c) => c.id === id && c.brandId === brandId) ?? null);

export function addCandidates(brandId: string, rows: Omit<Candidate, "id" | "brandId" | "createdAt" | "status" | "postId" | "rejectReason">[], now = Date.now()): Candidate[] {
  return mutateAi((db) => {
    const made = rows.map((r): Candidate => ({ id: newId("cd"), brandId, createdAt: now, status: "draft", postId: null, rejectReason: "", ...r }));
    db.candidates.push(...made);
    const mine = db.candidates.filter((c) => c.brandId === brandId).sort((a, b) => b.createdAt - a.createdAt);
    if (mine.length > 200) { const drop = new Set(mine.slice(200).map((c) => c.id)); db.candidates = db.candidates.filter((c) => !drop.has(c.id)); }
    return copy(made);
  });
}

export function updateCandidate(brandId: string, id: string, patch: Partial<Pick<Candidate, "text" | "hashtags" | "cta" | "visualBrief" | "altText" | "critique" | "total" | "loops" | "toneScore" | "blocked" | "status" | "postId" | "rejectReason" | "hookType">>): Result<Candidate> {
  return mutateAi((db) => {
    const c = db.candidates.find((x) => x.id === id && x.brandId === brandId);
    if (!c) return fail("Draft not found.", 404);
    if (c.status === "sent" && patch.text !== undefined) return fail("This draft was already sent to approval.", 409);
    Object.assign(c, patch);
    return { ok: true as const, value: copy(c) };
  });
}

/** The brand's tone scores of recent drafts, for the drift guard. */
export const recentToneScores = (brandId: string): number[] => readAi().candidates.filter((c) => c.brandId === brandId).sort((a, b) => a.createdAt - b.createdAt).map((c) => c.toneScore).slice(-10);

/** Removes everything the AI keeps for a brand (when the brand is deleted). */
export function purgeBrandAi(brandId: string): void {
  mutateAi((db) => {
    for (const k of ["companies", "products", "icps", "voices", "signals", "opportunities", "candidates", "settings"] as const) (db[k] as { brandId: string }[]) = (db[k] as { brandId: string }[]).filter((x) => x.brandId !== brandId);
  });
}
