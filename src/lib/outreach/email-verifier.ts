// Client for the CluvexAI/email-verifier service (syntax, MX, disposable domains, role addresses, typo hints). It runs on this machine
// (EMAIL_VERIFIER_URL, default http://127.0.0.1:8095) behind a bearer token (EMAIL_VERIFIER_TOKEN), so addresses never leave it.
// It is optional: when it is not configured or does not answer, the caller falls back to its own checks. It never opens a mailbox
// connection, so it can say a domain is throwaway or a typo, never that a person exists.

export interface ServiceAnswer {
  syntax: boolean;
  mx: boolean;
  disposable: boolean;
  role: boolean;
  /** A corrected address the service suggests (for example jane@gmail.com for jane@gmial.com), when it has one. */
  suggestion?: string;
}

export type ServiceCheck = (email: string) => Promise<ServiceAnswer | null>;

const TIMEOUT_MS = 6000;
const PAUSE_MS = 60_000;
let failures = 0;
let pausedUntil = 0;

export function serviceConfig(env: NodeJS.ProcessEnv = process.env): { url: string; token: string } | null {
  const url = (env.EMAIL_VERIFIER_URL ?? "").trim().replace(/\/+$/, "");
  const token = (env.EMAIL_VERIFIER_TOKEN ?? "").trim();
  return url && token ? { url, token } : null;
}

/** Ask the service about one address. Null = not configured, paused after repeated failures, or no usable answer. Never throws. */
export const checkWithService: ServiceCheck = async (email) => {
  // Tests inject their own check; a real call from a test run would hit whatever happens to be on the machine.
  if (process.env.NODE_ENV === "test") return null;
  const cfg = serviceConfig();
  if (!cfg || Date.now() < pausedUntil) return null;
  try {
    const res = await fetch(`${cfg.url}/api/validate?email=${encodeURIComponent(email)}`, {
      headers: { Authorization: `Bearer ${cfg.token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const answer = parseAnswer(await res.json());
    if (!answer) throw new Error("unexpected reply");
    failures = 0;
    return answer;
  } catch {
    // A bulk run of thousands of addresses must not wait six seconds for each one while the service is down.
    if (++failures >= 3) { pausedUntil = Date.now() + PAUSE_MS; failures = 0; }
    return null;
  }
};

export function parseAnswer(raw: unknown): ServiceAnswer | null {
  if (!raw || typeof raw !== "object") return null;
  const v = (raw as { validations?: Record<string, unknown> }).validations;
  if (!v || typeof v !== "object") return null;
  const suggestion = (raw as { typoSuggestion?: unknown }).typoSuggestion;
  return {
    syntax: v.syntax === true,
    mx: v.mx_records === true,
    disposable: v.is_disposable === true,
    role: v.is_role_based === true,
    ...(typeof suggestion === "string" && suggestion.length <= 254 ? { suggestion } : {}),
  };
}
