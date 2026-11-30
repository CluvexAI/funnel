// Typed parameters for the agents that run on rules, not a prompt. Every parameter has a default equal to today's constant, a range,
// and is checked when an admin saves it, so a bad value (a negative budget, a pause line above the scale line, a colour that is not a
// colour) is refused before it can go live. With nothing published the defaults apply, so behaviour is unchanged. Pure: safe to import
// from browser code.

export type ParamKind = "number" | "color" | "text" | "time";

export interface ParamDef {
  key: string;
  label: string;
  hint: string;
  default: number | string;
  /** "number" (default), a "#RRGGBB" colour, free text (up to `max` characters, line breaks allowed) or a "HH:MM" time. */
  kind?: ParamKind;
  /** Numbers: smallest allowed value. Text: smallest length. */
  min?: number;
  /** Numbers: largest allowed value. Text: longest length. */
  max?: number;
  integer?: boolean;
  /** Shown above the first parameter of a group in the admin screen. */
  group?: string;
}

const THEME_NAMES = ["sunrise", "ocean", "bold", "fresh", "night"] as const;
const THEME_DEFAULTS: Record<(typeof THEME_NAMES)[number], [string, string, string]> = {
  sunrise: ["#F97316", "#DB2777", "#FDE68A"],
  ocean: ["#0EA5E9", "#4338CA", "#A5F3FC"],
  bold: ["#111827", "#7C3AED", "#FACC15"],
  fresh: ["#10B981", "#0F766E", "#FEF08A"],
  night: ["#0F172A", "#1E3A8A", "#38BDF8"],
};
const themeParams: ParamDef[] = THEME_NAMES.flatMap((t) =>
  (["from", "to", "chip"] as const).map((part, i): ParamDef => ({
    key: `theme_${t}_${part}`, kind: "color", default: THEME_DEFAULTS[t][i], group: part === "from" ? `Theme: ${t}` : undefined,
    label: `${t[0].toUpperCase()}${t.slice(1)} · ${part === "from" ? "gradient start" : part === "to" ? "gradient end" : "chip / button"}`,
    hint: part === "chip" ? "The badge and the call-to-action button." : "A colour like #F97316.",
  })),
);

export const PARAM_SCHEMAS: Record<string, ParamDef[]> = {
  // The LM Studio search agent (Outreach Search filters). The model name is the agent's own Model field; the server address is on the connector.
  "outreach-search-lmstudio": [
    { key: "temperature", label: "Temperature", hint: "Lower is steadier. 0.1 suits turning a sentence into filters.", default: 0.1, min: 0, max: 1, group: "LM Studio" },
    { key: "timeout_s", label: "Wait for an answer (seconds)", hint: "After this the built-in reader is used instead.", default: 30, min: 5, max: 120, integer: true },
  ],

  "ai-employee-roas": [
    { key: "min_spend", label: "Minimum spend before judging (₹)", hint: "A campaign that has spent less than this is still \"learning\".", default: 500, min: 0, max: 10_000_000, integer: true },
    { key: "min_clicks", label: "Minimum clicks before judging", hint: "A campaign with fewer clicks is still \"learning\".", default: 30, min: 0, max: 1_000_000, integer: true },
    { key: "scale_at", label: "Scale when ROAS is at least this × the goal", hint: "1.2 means 120% of the target ROAS.", default: 1.2, min: 1, max: 10 },
    { key: "pause_at", label: "Pause when ROAS is below this × the goal", hint: "0.5 means under half of the target ROAS. Must be lower than the goal itself (1).", default: 0.5, min: 0, max: 1 },
    { key: "max_scale_step_pct", label: "Largest budget raise per step (%)", hint: "Also limited by the owner's own guardrails.", default: 20, min: 1, max: 100, integer: true },
  ],

  // The ad image is drawn in the browser from the brief Create Ad writes; these are its look.
  "ai-ads-image": [
    { key: "headline_wrap_chars", label: "Headline: characters per line", hint: "Where the headline wraps onto the next line.", default: 20, min: 8, max: 40, integer: true, group: "Layout" },
    { key: "headline_max_lines", label: "Headline: most lines", hint: "Longer headlines are cut with an ellipsis.", default: 3, min: 1, max: 4, integer: true },
    ...themeParams,
  ],

  // The Instant Ad Builder's niche rules: the default offer and the campaign draft for any niche (also Create Ad's built-in fallback).
  "ads-niche-agent": [
    { key: "offer_discount_pct", label: "Default offer: discount (%)", hint: "Gives the title \"20% Off Your First <niche> Visit\". Use 0 to drop the discount wording.", default: 20, min: 0, max: 90, integer: true, group: "Default offer" },
    { key: "offer_includes", label: "Default offer: what is included", hint: "One item per line.", default: "Free consultation\nUpfront pricing\nSatisfaction guarantee", kind: "text", min: 0, max: 300 },
    { key: "offer_cta", label: "Default offer: call to action", hint: "Shown on the button and in the copy.", default: "Book Now", kind: "text", min: 1, max: 30 },
    { key: "offer_urgency", label: "Default offer: urgency line", hint: "Keep it honest: no fake countdowns or scarcity.", default: "This week only", kind: "text", min: 0, max: 60 },
    { key: "default_daily_budget", label: "Default daily budget (₹)", hint: "What a new campaign draft starts with.", default: 500, min: 50, max: 1_000_000, integer: true, group: "Campaign draft" },
  ],

  // The Sales Agent's rules. The daily Policy Gate, consent, DLT and voice checks stay in code and cannot be loosened from here.
  // These are the DEFAULTS a NEW pipeline's agent starts with, and the platform window every pipeline must also respect.
  "ai-sales-agent": [
    { key: "quiet_start", label: "New pipelines: quiet hours start", hint: "Messages are sent only between start and end (local time).", default: "09:00", kind: "time", group: "Defaults for a new pipeline" },
    { key: "quiet_end", label: "New pipelines: quiet hours end", hint: "", default: "20:00", kind: "time" },
    { key: "max_touches", label: "New pipelines: most touches per lead", hint: "", default: 8, min: 1, max: 50, integer: true },
    { key: "daily_cap_sms", label: "New pipelines: SMS per day", hint: "", default: 3, min: 0, max: 200, integer: true },
    { key: "daily_cap_call", label: "New pipelines: calls per day", hint: "", default: 2, min: 0, max: 200, integer: true },
    { key: "daily_cap_email", label: "New pipelines: emails per day", hint: "", default: 3, min: 0, max: 500, integer: true },
    { key: "max_discount_pct", label: "New pipelines: largest discount without approval (%)", hint: "", default: 10, min: 0, max: 100, integer: true },
    { key: "monthly_budget", label: "New pipelines: monthly messaging budget (₹)", hint: "", default: 2000, min: 0, max: 10_000_000, integer: true },
    { key: "handoff_above_amount", label: "New pipelines: hand a deal to a person above (₹)", hint: "", default: 50000, min: 0, max: 100_000_000, integer: true },
    { key: "approvals_required_until", label: "New pipelines: approvals before it may act alone", hint: "Draft-and-approve count.", default: 25, min: 0, max: 1000, integer: true },
    { key: "platform_window_start", label: "Platform window for EVERY pipeline: earliest send", hint: "A hard floor over each pipeline's own quiet hours. 00:00 and 23:59 mean no extra limit.", default: "00:00", kind: "time", group: "Platform window (all pipelines)" },
    { key: "platform_window_end", label: "Platform window for EVERY pipeline: latest send", hint: "", default: "23:59", kind: "time" },
  ],
};

export const hasParamSchema = (slug: string): boolean => (PARAM_SCHEMAS[slug] ?? []).length > 0;

export type ParamValue = number | string;
export type ParamCheck = { ok: true; params: Record<string, string> } | { ok: false; error: string };

const HEX = /^#[0-9a-fA-F]{6}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const kindOf = (d: ParamDef): ParamKind => d.kind ?? "number";

/** Checks one value; returns the cleaned text, or an error message. */
function checkOne(d: ParamDef, textIn: string): { ok: true; value: string } | { ok: false; error: string } {
  const kind = kindOf(d);
  if (kind === "color") {
    const t = textIn.trim();
    return HEX.test(t) ? { ok: true, value: t.toUpperCase() } : { ok: false, error: `${d.label}: use a colour like #F97316.` };
  }
  if (kind === "time") {
    const t = textIn.trim();
    return TIME.test(t) ? { ok: true, value: t } : { ok: false, error: `${d.label}: use a time like 09:00.` };
  }
  if (kind === "text") {
    const t = textIn.replace(/\r\n/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim();
    if (t.length < (d.min ?? 0)) return { ok: false, error: `${d.label}: enter at least ${d.min} character${d.min === 1 ? "" : "s"}.` };
    if (t.length > (d.max ?? 300)) return { ok: false, error: `${d.label}: at most ${d.max ?? 300} characters.` };
    return { ok: true, value: t };
  }
  const n = Number(textIn.trim());
  if (!Number.isFinite(n)) return { ok: false, error: `${d.label}: enter a number.` };
  if (d.integer && !Number.isInteger(n)) return { ok: false, error: `${d.label}: enter a whole number.` };
  if (n < (d.min ?? -Infinity) || n > (d.max ?? Infinity)) return { ok: false, error: `${d.label}: must be between ${d.min} and ${d.max}.` };
  return { ok: true, value: String(n) };
}

/** Checks a set of parameters against the agent's schema. Keys the schema does not know are kept as notes. */
export function validateParams(slug: string, raw: Record<string, unknown>): ParamCheck {
  const defs = PARAM_SCHEMAS[slug];
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) out[k] = typeof v === "string" ? v.slice(0, 600) : String(v ?? "").slice(0, 600);
  if (!defs) return { ok: true, params: out };
  for (const d of defs) {
    const text = out[d.key] ?? "";
    // A blank field takes its default. (A blank text field is allowed only where the minimum length is 0.)
    if (text.trim() === "" && !(kindOf(d) === "text" && (d.min ?? 0) === 0 && d.key in raw)) { out[d.key] = String(d.default); continue; }
    const c = checkOne(d, text);
    if (!c.ok) return c;
    out[d.key] = c.value;
  }
  if (slug === "ai-employee-roas" && Number(out.pause_at) >= 1) return { ok: false, error: "The pause line must be lower than the goal (below 1)." };
  if (slug === "ai-sales-agent") {
    if (out.quiet_start >= out.quiet_end) return { ok: false, error: "Quiet hours must start before they end." };
    if (out.platform_window_start >= out.platform_window_end) return { ok: false, error: "The platform window must start before it ends." };
  }
  return { ok: true, params: out };
}

/** The values an agent should use: stored values where valid, today's defaults otherwise. Never throws. */
export function resolveParams(slug: string, stored?: Record<string, string> | null): Record<string, ParamValue> {
  const out: Record<string, ParamValue> = {};
  for (const d of PARAM_SCHEMAS[slug] ?? []) {
    const text = stored?.[d.key];
    const c = text === undefined || (text === "" && kindOf(d) !== "text") ? null : checkOne(d, text);
    out[d.key] = c && c.ok ? (kindOf(d) === "number" ? Number(c.value) : c.value) : d.default;
  }
  return out;
}

export const numParam = (p: Record<string, ParamValue>, k: string): number => Number(p[k]);
export const strParam = (p: Record<string, ParamValue>, k: string): string => String(p[k] ?? "");
