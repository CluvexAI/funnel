// Cluvex AI Assistant: the daily message limit. A day runs on India time (the resellers' day), not the server's.

const IST_MS = 330 * 60_000; // UTC+05:30, no daylight saving

/** The India calendar day, "YYYY-MM-DD". */
export function indiaDay(now = Date.now()): string {
  return new Date(now + IST_MS).toISOString().slice(0, 10);
}

/** Messages one person may send a day. ASSISTANT_DAILY_LIMIT sets it (1 to 1000, default 10); the agency's own team gets at least 200. */
export function dailyLimit(ws: string | null, env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(env.ASSISTANT_DAILY_LIMIT);
  const base = Number.isInteger(n) && n >= 1 && n <= 1000 ? n : 10;
  return ws ? base : Math.max(base, 200);
}

/** Is the assistant switched on? ASSISTANT_ENABLED=0 turns it off for everyone (the admin's master switch is the agent's Pause). */
export function assistantEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.ASSISTANT_ENABLED?.trim() !== "0";
}

export const LANGUAGES = ["en", "hi", "hinglish"] as const;
export type Language = (typeof LANGUAGES)[number];
export const isLanguage = (v: unknown): v is Language => typeof v === "string" && (LANGUAGES as readonly string[]).includes(v);
