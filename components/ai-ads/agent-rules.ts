// What the admin set for the three Ads rule agents in the Agent Configuration Center (Admin > AI agents): the Sales / ROAS employee's
// judging rules, the ad image's look, and the niche rules behind the Instant Ad Builder's default offer and draft. The server serves
// them (GET /api/ai-ads/agent-rules); this module holds the current values for the browser and for the server-side fallback.
// Until the admin publishes a version every value is today's constant, so nothing changes. Pure state: safe to import anywhere.

import { PARAM_SCHEMAS, resolveParams, strParam, numParam, type ParamValue } from "@/lib/agents/params";
import { DEFAULT_RULES, cleanRules, type EmployeeRules } from "./employee-rules";

export interface ThemeColors { from: string; to: string; chip: string }
export type ThemeName = "sunrise" | "ocean" | "bold" | "fresh" | "night";
export interface AdImageRules { wrapChars: number; maxLines: number; themes: Record<ThemeName, ThemeColors> }
export interface NicheRules { discountPct: number; includes: string; cta: string; urgency: string; dailyBudget: number }
export interface AdAgentRules { employee: EmployeeRules; image: AdImageRules; niche: NicheRules }

const THEMES: ThemeName[] = ["sunrise", "ocean", "bold", "fresh", "night"];

/** Turns resolved parameters (already validated, or defaults) into the rule objects the code uses. */
export function imageRulesFrom(p: Record<string, ParamValue>): AdImageRules {
  const themes = Object.fromEntries(THEMES.map((t) => [t, { from: strParam(p, `theme_${t}_from`), to: strParam(p, `theme_${t}_to`), chip: strParam(p, `theme_${t}_chip`) }])) as Record<ThemeName, ThemeColors>;
  return { wrapChars: numParam(p, "headline_wrap_chars"), maxLines: numParam(p, "headline_max_lines"), themes };
}
export function nicheRulesFrom(p: Record<string, ParamValue>): NicheRules {
  return { discountPct: numParam(p, "offer_discount_pct"), includes: strParam(p, "offer_includes"), cta: strParam(p, "offer_cta"), urgency: strParam(p, "offer_urgency"), dailyBudget: numParam(p, "default_daily_budget") };
}

export const DEFAULT_IMAGE_RULES: AdImageRules = imageRulesFrom(resolveParams("ai-ads-image", null));
export const DEFAULT_NICHE_RULES: NicheRules = nicheRulesFrom(resolveParams("ads-niche-agent", null));

/** Anything the server sent is re-checked here; a missing or invalid value falls back to the default. */
export function cleanImageRules(raw: unknown): AdImageRules {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const stored: Record<string, string> = {};
  const themes = (o.themes && typeof o.themes === "object" ? o.themes : {}) as Record<string, Record<string, unknown>>;
  for (const t of THEMES) for (const part of ["from", "to", "chip"] as const) stored[`theme_${t}_${part}`] = String(themes[t]?.[part] ?? "");
  stored.headline_wrap_chars = String(o.wrapChars ?? "");
  stored.headline_max_lines = String(o.maxLines ?? "");
  return imageRulesFrom(resolveParams("ai-ads-image", stored));
}
export function cleanNicheRules(raw: unknown): NicheRules {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return nicheRulesFrom(resolveParams("ads-niche-agent", {
    offer_discount_pct: String(o.discountPct ?? ""), offer_includes: typeof o.includes === "string" ? o.includes : "", offer_cta: String(o.cta ?? ""), offer_urgency: typeof o.urgency === "string" ? o.urgency : "\u0000",
    default_daily_budget: String(o.dailyBudget ?? ""),
  }));
}

let employee: EmployeeRules = DEFAULT_RULES;
let image: AdImageRules = DEFAULT_IMAGE_RULES;
let niche: NicheRules = DEFAULT_NICHE_RULES;

export const getEmployeeRules = (): EmployeeRules => employee;
export const getImageRules = (): AdImageRules => image;
export const getNicheRules = (): NicheRules => niche;

export function applyAdAgentRules(raw: unknown): AdAgentRules {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  employee = cleanRules(o.employee);
  image = cleanImageRules(o.image);
  niche = cleanNicheRules(o.niche);
  return { employee, image, niche };
}

/** Browser: fetches the published rules once per page load (and again when asked). A failure keeps whatever is already set. */
let inflight: Promise<AdAgentRules | null> | null = null;
export function loadAdAgentRules(force = false): Promise<AdAgentRules | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  if (inflight && !force) return inflight;
  inflight = fetch("/api/ai-ads/agent-rules", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((j: { rules?: unknown } | null) => (j?.rules ? applyAdAgentRules(j.rules) : null))
    .catch(() => null);
  return inflight;
}

export { PARAM_SCHEMAS };
