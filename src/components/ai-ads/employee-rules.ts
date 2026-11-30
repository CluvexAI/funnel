// The AI Employee (Sales / ROAS) judging rules: today's constants, the shape, and a cleaner for what the server sends. Pure, with no
// imports, so server code (Create Ad's fallback, the rules route) can use it without pulling in the browser-side ads store.

/** Spend / clicks a campaign needs before the employee judges it. */
export const MIN_SPEND = 500;
export const MIN_CLICKS = 30;

/** The judging rules. The defaults are today's constants; the admin can publish different ones (Admin > AI agents). */
export interface EmployeeRules { minSpend: number; minClicks: number; scaleAt: number; pauseAt: number; maxStepPct: number }
export const DEFAULT_RULES: EmployeeRules = { minSpend: MIN_SPEND, minClicks: MIN_CLICKS, scaleAt: 1.2, pauseAt: 0.5, maxStepPct: 20 };

/** Accepts whatever the server sent and keeps only sane numbers; anything else falls back to the default. */
export function cleanRules(raw: unknown): EmployeeRules {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const num = (v: unknown, d: number, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : d);
  const pauseAt = num(o.pauseAt, DEFAULT_RULES.pauseAt, 0, 0.999);
  return {
    minSpend: num(o.minSpend, DEFAULT_RULES.minSpend, 0, 10_000_000),
    minClicks: num(o.minClicks, DEFAULT_RULES.minClicks, 0, 1_000_000),
    scaleAt: num(o.scaleAt, DEFAULT_RULES.scaleAt, 1, 10),
    pauseAt,
    maxStepPct: num(o.maxStepPct, DEFAULT_RULES.maxStepPct, 1, 100),
  };
}

